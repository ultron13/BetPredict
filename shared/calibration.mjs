// Probability calibration (backlog A9; docs/research/ALGORITHMS_RESEARCH.md, "Calibration" and
// build step 9). Pure functions, hand-written (no maintained npm isotonic package exists).
//
// Binary forecasts are pairs (p, y) with y ∈ {0, 1}; a 1X2 forecast becomes three one-vs-rest
// pairs. Recalibration is fitted walk-forward only: a forecast is mapped with parameters fitted
// on forecasts whose result was known strictly before it (no leakage).
import { wilson } from './metrics.mjs'

const EPS = 1e-6
const clip = (p) => Math.min(1 - EPS, Math.max(EPS, p))
const sigmoid = (z) => 1 / (1 + Math.exp(-z))
const logit = (p) => Math.log(clip(p) / (1 - clip(p)))

/** Isotonic regression is used only from this many points (Niculescu-Mizil & Caruana 2005). */
export const MIN_ISOTONIC = 1000
/** Below this many settled points no recalibration is fitted (our rule: the fit's noise would dominate). */
export const MIN_CALIBRATION = 100

function solve(A, b) {
  // Gaussian elimination with partial pivoting (2×2 or 3×3 here).
  const n = b.length
  const M = A.map((row, i) => [...row, b[i]])
  for (let c = 0; c < n; c++) {
    let piv = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r
    ;[M[c], M[piv]] = [M[piv], M[c]]
    if (Math.abs(M[c][c]) < 1e-300) throw new RangeError('singular system: the data cannot identify the calibration')
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c]
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]
    }
  }
  const x = new Array(n).fill(0)
  for (let r = n - 1; r >= 0; r--) x[r] = (M[r][n] - M[r].slice(r + 1, n).reduce((s, v, j) => s + v * x[r + 1 + j], 0)) / M[r][r]
  return x
}

/** Weighted logistic regression by Newton's method (IRLS). rows: [{ x: [features], y, w }]. */
export function logisticFit(rows, { iterations = 50, ridge = 1e-9, tol = 1e-12 } = {}) {
  if (!rows.length) throw new RangeError('logistic fit needs data')
  const k = rows[0].x.length
  let beta = new Array(k).fill(0)
  for (let it = 0; it < iterations; it++) {
    const H = Array.from({ length: k }, () => new Array(k).fill(0))
    const g = new Array(k).fill(0)
    for (const { x, y, w = 1 } of rows) {
      const mu = sigmoid(x.reduce((s, v, i) => s + v * beta[i], 0))
      const v = w * mu * (1 - mu)
      for (let i = 0; i < k; i++) {
        g[i] += w * (y - mu) * x[i]
        for (let j = 0; j < k; j++) H[i][j] += v * x[i] * x[j]
      }
    }
    for (let i = 0; i < k; i++) { H[i][i] += ridge; g[i] -= ridge * beta[i] }
    const step = solve(H, g)
    beta = beta.map((b, i) => b + step[i])
    if (Math.max(...step.map(Math.abs)) < tol) break
  }
  return beta
}

const rowsOf = (ps, ys, ws, feat) => ps.map((p, i) => ({ x: feat(p), y: ys[i], w: ws?.[i] ?? 1 }))

/** Platt scaling: p′ = σ(a · logit p + b). Perfectly calibrated data gives a = 1, b = 0. */
export function fitPlatt(ps, ys, ws) {
  const [a, b] = logisticFit(rowsOf(ps, ys, ws, (p) => [logit(p), 1]))
  return { method: 'platt', a, b, map: (p) => sigmoid(a * logit(p) + b) }
}

/**
 * Beta calibration (Kull et al. 2017): p′ = σ(a · ln p − b · ln(1 − p) + c). Calibrated data gives
 * a = b = 1, c = 0; it can fix over- and under-confidence differently at each end.
 */
export function fitBeta(ps, ys, ws) {
  const [a, b, c] = logisticFit(rowsOf(ps, ys, ws, (p) => [Math.log(clip(p)), -Math.log(1 - clip(p)), 1]))
  return { method: 'beta', a, b, c, map: (p) => sigmoid(a * Math.log(clip(p)) - b * Math.log(1 - clip(p)) + c) }
}

/**
 * Pool-adjacent-violators: the least-squares non-decreasing fit to ys (in the given order),
 * weighted. Returns one fitted value per input.
 */
export function pav(ys, ws) {
  const blocks = [] // { sum, w, n }
  ys.forEach((y, i) => {
    const w = ws?.[i] ?? 1
    blocks.push({ sum: y * w, w, n: 1 })
    while (blocks.length > 1 && blocks.at(-2).sum / blocks.at(-2).w > blocks.at(-1).sum / blocks.at(-1).w) {
      const b = blocks.pop()
      const a = blocks.at(-1)
      a.sum += b.sum; a.w += b.w; a.n += b.n
    }
  })
  return blocks.flatMap((b) => new Array(b.n).fill(b.sum / b.w))
}

/** Isotonic calibration from ≥ MIN_ISOTONIC points (else null): a step function of p. */
export function fitIsotonic(ps, ys) {
  if (ps.length < MIN_ISOTONIC) return null
  const order = ps.map((p, i) => i).sort((i, j) => ps[i] - ps[j])
  const xs = order.map((i) => ps[i])
  const fit = pav(order.map((i) => ys[i]))
  const map = (p) => {
    let lo = 0
    let hi = xs.length - 1
    if (p <= xs[0]) return fit[0]
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (xs[mid] <= p) lo = mid; else hi = mid - 1 }
    return fit[lo]
  }
  return { method: 'isotonic', map }
}

/** Power map for a probability vector: p_i^k / Σ p_j^k (k > 1 sharpens, k < 1 flattens). */
export function powerMap(probs, k) {
  if (!(k > 0)) throw new RangeError('k must be > 0')
  const raised = probs.map((p) => p ** k)
  const t = raised.reduce((a, b) => a + b, 0)
  return raised.map((x) => x / t)
}

/** The k minimising the mean log loss of powerMap over [lo, hi] (golden-section search). */
export function fitPowerMap(vectors, outcomes, { lo = 0.5, hi = 2, tol = 1e-6 } = {}) {
  const loss = (k) => -vectors.reduce((s, v, i) => s + Math.log(clip(powerMap(v, k)[outcomes[i]])), 0) / vectors.length
  const g = (Math.sqrt(5) - 1) / 2
  let a = lo
  let b = hi
  let c = b - g * (b - a)
  let d = a + g * (b - a)
  while (b - a > tol) {
    if (loss(c) < loss(d)) b = d; else a = c
    c = b - g * (b - a)
    d = a + g * (b - a)
  }
  const k = (a + b) / 2
  return { method: 'power', k, logLoss: loss(k) }
}

/**
 * Reliability bins: forecasts sorted by p and cut into `bins` groups of (about) equal count
 * (equal mass, the research's choice; ties stay together) or equal width. Each bin: n, mean forecast, observed rate and
 * its 95 % Wilson interval.
 */
export function reliabilityBins(ps, ys, { bins = 10, mode = 'mass' } = {}) {
  const order = ps.map((p, i) => i).sort((i, j) => ps[i] - ps[j])
  const groups = Array.from({ length: bins }, () => [])
  let b = 0
  order.forEach((i, r) => {
    if (mode === 'width') b = Math.min(bins - 1, Math.floor(ps[i] * bins))
    // Equal mass, but a run of equal forecasts is never split: which of them land in which bin
    // would otherwise depend on input order (and so would the observed rates).
    else if (r > 0 && ps[i] !== ps[order[r - 1]]) b = Math.max(b, Math.floor((r * bins) / order.length))
    groups[b].push(i)
  })
  return groups.filter((g) => g.length).map((g) => {
    const k = g.reduce((s, i) => s + ys[i], 0)
    const [lo, hi] = wilson(k, g.length)
    return { n: g.length, meanP: g.reduce((s, i) => s + ps[i], 0) / g.length, rate: k / g.length, lo, hi }
  })
}

/** Expected calibration error: Σ (n_b / N) · |rate_b − meanP_b|. */
export function ece(bins) {
  const N = bins.reduce((s, b) => s + b.n, 0)
  return N ? bins.reduce((s, b) => s + (b.n / N) * Math.abs(b.rate - b.meanP), 0) : null
}

/**
 * Murphy decomposition of the binary Brier score, grouping by distinct forecast value:
 * Brier = reliability − resolution + uncertainty (exact for this grouping).
 */
export function murphy(ps, ys) {
  const N = ps.length
  if (!N) return null
  const groups = new Map()
  ps.forEach((p, i) => { const g = groups.get(p) ?? { n: 0, k: 0 }; g.n++; g.k += ys[i]; groups.set(p, g) })
  const base = ys.reduce((a, b) => a + b, 0) / N
  let reliability = 0
  let resolution = 0
  for (const [p, g] of groups) {
    reliability += (g.n * (p - g.k / g.n) ** 2) / N
    resolution += (g.n * (g.k / g.n - base) ** 2) / N
  }
  const uncertainty = base * (1 - base)
  return { reliability, resolution, uncertainty, brier: reliability - resolution + uncertainty }
}

/** The recalibration the data can support: none below MIN_CALIBRATION, Platt below MIN_ISOTONIC, else isotonic. */
export const calibrationMethodFor = (n) => (n < MIN_CALIBRATION ? 'none' : n < MIN_ISOTONIC ? 'platt' : 'isotonic')

/**
 * Walk-forward recalibration. items: [{ t, p, y }] with t the time the result became known
 * for training and the forecast time for prediction (ISO strings or numbers). Each item is
 * mapped with a calibration fitted only on items whose t is strictly earlier; until
 * MIN_CALIBRATION such items exist it is left as it is. Returns [{ ...item, calibrated, method }].
 */
export function walkForward(items, { minTrain = MIN_CALIBRATION } = {}) {
  const sorted = [...items].sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0))
  return sorted.map((it) => {
    const train = sorted.filter((x) => x.t < it.t)
    const method = train.length < minTrain ? 'none' : calibrationMethodFor(train.length)
    if (method === 'none') return { ...it, calibrated: it.p, method }
    const ps = train.map((x) => x.p)
    const ys = train.map((x) => x.y)
    const cal = method === 'isotonic' ? fitIsotonic(ps, ys) : fitPlatt(ps, ys)
    return { ...it, calibrated: cal.map(it.p), method }
  })
}

/** One-vs-rest (p, y) pairs from probability vectors and outcome indices. */
export function oneVsRest(vectors, outcomes) {
  const ps = []
  const ys = []
  vectors.forEach((v, i) => v.forEach((p, k) => { ps.push(p); ys.push(k === outcomes[i] ? 1 : 0) }))
  return { ps, ys }
}
