// Proper scoring rules, binomial intervals and significance tests (backlog A2).
// See docs/research/ALGORITHMS_RESEARCH.md, "Score probabilities, not hit rates".
//
// Why: a hit rate says nothing without prices, and a rate without an interval says
// nothing about skill (30 of 50 is consistent with a coin flip). Log loss is the primary
// score; RPS (ordered outcomes) and Brier are reported beside it; differences between
// forecasters are judged with Diebold–Mariano, never from a single match.
//
// Conventions: a forecast is an array of probabilities over mutually exclusive outcomes,
// ordered where order matters (football: [home, draw, away]); the outcome is the index
// of what happened. Lower scores are better for every rule here.
//
// Everything is plain JS with no dependencies. Special functions follow the standard
// algorithms: Lanczos log-gamma, the continued fraction for the regularised incomplete
// beta (modified Lentz), the series / continued fraction for the incomplete gamma, and
// Acklam's normal quantile refined by one Halley step.

/** Rates from fewer graded picks than this are flagged as a small sample everywhere. */
export const SMALL_SAMPLE = 20

/**
 * The longest run without a win, and the run now, over results in order (iteration 193). A quarter line's
 * half win ends a run and its half loss adds to it, as the hit rate counts them; anything else is skipped.
 * @param {string[]} results
 */
export function losingRuns(results) {
  let longest = 0
  let current = 0
  for (const r of results) {
    if (r === 'won' || r === 'half-won') current = 0
    else if (r === 'lost' || r === 'half-lost') longest = Math.max(longest, ++current)
  }
  return { longest, current }
}

// ---------------------------------------------------------------------------
// Validation

// Accepts probabilities rounded to 4–5 dp (published vectors); renormalise coarser ones first.
const TOL = 1e-4

/** @param {unknown} probs @param {number} outcome @returns {asserts probs is number[]} */
function checkForecast(probs, outcome) {
  if (!Array.isArray(probs) || probs.length < 2) throw new RangeError('a forecast needs at least two outcomes')
  let s = 0
  for (const p of probs) {
    if (typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 1) throw new RangeError(`not a probability: ${p}`)
    s += p
  }
  if (Math.abs(s - 1) > TOL) throw new RangeError(`forecast sums to ${s}, not 1`)
  if (!Number.isInteger(outcome) || outcome < 0 || outcome >= probs.length) throw new RangeError(`bad outcome index: ${outcome}`)
}

/** @param {number} k @param {number} n */
function checkCounts(k, n) {
  if (!Number.isInteger(k) || !Number.isInteger(n) || k < 0 || n < 0 || k > n) throw new RangeError(`impossible count ${k} of ${n}`)
}

// ---------------------------------------------------------------------------
// Scoring rules

/** Ranked probability score for ordered outcomes: mean squared gap of the cumulative distributions. @param {number[]} probs @param {number} outcome */
export function rps(probs, outcome) {
  checkForecast(probs, outcome)
  let cp = 0
  let s = 0
  for (let i = 0; i < probs.length - 1; i++) {
    cp += probs[i]
    const co = i >= outcome ? 1 : 0
    s += (cp - co) ** 2
  }
  return s / (probs.length - 1)
}

/** Brier score, sum form (range 0–2 for any number of outcomes). @param {number[]} probs @param {number} outcome */
export function brier(probs, outcome) {
  checkForecast(probs, outcome)
  return probs.reduce((s, p, i) => s + (p - (i === outcome ? 1 : 0)) ** 2, 0)
}

/** Log loss in nats: −ln p(outcome). Infinite when an outcome given probability 0 happens. @param {number[]} probs @param {number} outcome */
export function logLoss(probs, outcome) {
  checkForecast(probs, outcome)
  const p = probs[outcome]
  return p === 1 ? 0 : -Math.log(p)
}

/** Ignorance score: log loss in bits. @param {number[]} probs @param {number} outcome */
export function ignorance(probs, outcome) {
  checkForecast(probs, outcome)
  const p = probs[outcome]
  return p === 1 ? 0 : -Math.log2(p)
}

/**
 * Average of `rule` over [probs, outcome] pairs; null with no pairs.
 * @param {(probs: number[], outcome: number) => number} rule
 * @param {Array<[number[], number]>} pairs
 * @returns {number | null}
 */
export function meanScore(rule, pairs) {
  if (!pairs.length) return null
  return pairs.reduce((s, [p, o]) => s + rule(p, o), 0) / pairs.length
}

/** Skill against a reference forecaster (the market): 1 − S_model / S_ref. Positive is better. @param {number | null | undefined} model @param {number | null | undefined} ref */
export function skillScore(model, ref) {
  if (model == null || ref == null || !Number.isFinite(model) || !Number.isFinite(ref) || ref === 0) return null
  return 1 - model / ref
}

// ---------------------------------------------------------------------------
// Special functions

const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
  1.5056327351493116e-7,
]

/** ln Γ(x) for x > 0 (Lanczos, g = 7; ~15 significant digits). @param {number} x @returns {number} */
export function lnGamma(x) {
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x)
  x -= 1
  let a = LANCZOS[0]
  const t = x + 7.5
  for (let i = 1; i < 9; i++) a += LANCZOS[i] / (x + i)
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a)
}

const EPS = 1e-16
const FPMIN = 1e-300

/** @param {number} x @param {number} a @param {number} b */
function betaCf(x, a, b) {
  const qab = a + b
  const qap = a + 1
  const qam = a - 1
  let c = 1
  let d = 1 - (qab * x) / qap
  if (Math.abs(d) < FPMIN) d = FPMIN
  d = 1 / d
  let h = d
  for (let m = 1; m <= 1000; m++) {
    const m2 = 2 * m
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2))
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN
    d = 1 / d
    h *= d * c
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2))
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN
    d = 1 / d
    const del = d * c
    h *= del
    if (Math.abs(del - 1) < EPS) break
  }
  return h
}

/** Regularised incomplete beta I_x(a, b). @param {number} x @param {number} a @param {number} b */
export function betaInc(x, a, b) {
  if (x <= 0) return 0
  if (x >= 1) return 1
  const lbt = lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x)
  const bt = Math.exp(lbt)
  return x < (a + 1) / (a + b + 2) ? (bt * betaCf(x, a, b)) / a : 1 - (bt * betaCf(1 - x, b, a)) / b
}

/** Inverse of I_x(a, b) in x, by bisection (I is increasing in x). @param {number} p @param {number} a @param {number} b */
export function betaInv(p, a, b) {
  if (p <= 0) return 0
  if (p >= 1) return 1
  let lo = 0
  let hi = 1
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2
    if (betaInc(mid, a, b) < p) lo = mid
    else hi = mid
    if (hi - lo < 1e-15) break
  }
  return (lo + hi) / 2
}

/** Upper regularised incomplete gamma Q(a, x). @param {number} a @param {number} x */
function gammaQ(a, x) {
  if (x <= 0) return 1
  const gln = lnGamma(a)
  if (x < a + 1) {
    let ap = a
    let sum = 1 / a
    let del = sum
    for (let n = 0; n < 1000; n++) {
      ap += 1; del *= x / ap; sum += del
      if (Math.abs(del) < Math.abs(sum) * EPS) break
    }
    return 1 - sum * Math.exp(-x + a * Math.log(x) - gln)
  }
  let b = x + 1 - a
  let c = 1 / FPMIN
  let d = 1 / b
  let h = d
  for (let i = 1; i < 1000; i++) {
    const an = -i * (i - a)
    b += 2
    d = an * d + b; if (Math.abs(d) < FPMIN) d = FPMIN
    c = b + an / c; if (Math.abs(c) < FPMIN) c = FPMIN
    d = 1 / d
    const del = d * c
    h *= del
    if (Math.abs(del - 1) < EPS) break
  }
  return Math.exp(-x + a * Math.log(x) - gln) * h
}

/** Standard normal CDF Φ(x), via erfc(z) = Q(½, z²). @param {number} x */
export function normCdf(x) {
  const q = 0.5 * gammaQ(0.5, (x * x) / 2)
  return x >= 0 ? 1 - q : q
}

const ACK_A = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239]
const ACK_B = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1]
const ACK_C = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783]
const ACK_D = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416]

/** Standard normal quantile Φ⁻¹(p) (Acklam's rational approximation plus one Halley step). @param {number} p */
export function normInv(p) {
  if (!(p > 0 && p < 1)) throw new RangeError(`normInv needs 0 < p < 1, got ${p}`)
  const lowP = 0.02425
  let x
  if (p < lowP) {
    const q = Math.sqrt(-2 * Math.log(p))
    x = (((((ACK_C[0] * q + ACK_C[1]) * q + ACK_C[2]) * q + ACK_C[3]) * q + ACK_C[4]) * q + ACK_C[5]) / ((((ACK_D[0] * q + ACK_D[1]) * q + ACK_D[2]) * q + ACK_D[3]) * q + 1)
  } else if (p <= 1 - lowP) {
    const q = p - 0.5
    const r = q * q
    x = ((((((ACK_A[0] * r + ACK_A[1]) * r + ACK_A[2]) * r + ACK_A[3]) * r + ACK_A[4]) * r + ACK_A[5]) * q) / (((((ACK_B[0] * r + ACK_B[1]) * r + ACK_B[2]) * r + ACK_B[3]) * r + ACK_B[4]) * r + 1)
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p))
    x = -(((((ACK_C[0] * q + ACK_C[1]) * q + ACK_C[2]) * q + ACK_C[3]) * q + ACK_C[4]) * q + ACK_C[5]) / ((((ACK_D[0] * q + ACK_D[1]) * q + ACK_D[2]) * q + ACK_D[3]) * q + 1)
  }
  const e = normCdf(x) - p
  const u = e * Math.sqrt(2 * Math.PI) * Math.exp((x * x) / 2)
  return x - u / (1 + (x * u) / 2)
}

/** Student's t CDF with `df` degrees of freedom. @param {number} t @param {number} df */
export function tCdf(t, df) {
  const tail = 0.5 * betaInc(df / (df + t * t), df / 2, 0.5)
  return t >= 0 ? 1 - tail : tail
}

// ---------------------------------------------------------------------------
// Binomial intervals and tests

/** @param {number} level */
const zFor = (level) => normInv(1 - (1 - level) / 2)

/**
 * Wilson score interval for k successes in n trials (Brown, Cai & DasGupta 2001). Null when n = 0.
 * @param {number} k @param {number} n @param {{ level?: number }} [opts]
 * @returns {[number, number] | null}
 */
export function wilson(k, n, { level = 0.95 } = {}) {
  checkCounts(k, n)
  if (n === 0) return null
  const z = zFor(level)
  const p = k / n
  const z2 = z * z
  const den = 1 + z2 / n
  const centre = (p + z2 / (2 * n)) / den
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / den
  return [Math.max(0, centre - half), Math.min(1, centre + half)]
}

/**
 * Jeffreys interval: equal-tailed Beta(k + ½, n − k + ½), with the usual 0 / 1 ends at k = 0 / n.
 * @param {number} k @param {number} n @param {{ level?: number }} [opts]
 * @returns {[number, number] | null}
 */
export function jeffreys(k, n, { level = 0.95 } = {}) {
  checkCounts(k, n)
  if (n === 0) return null
  const a = (1 - level) / 2
  return [k === 0 ? 0 : betaInv(a, k + 0.5, n - k + 0.5), k === n ? 1 : betaInv(1 - a, k + 0.5, n - k + 0.5)]
}

/**
 * Clopper–Pearson exact interval.
 * @param {number} k @param {number} n @param {{ level?: number }} [opts]
 * @returns {[number, number] | null}
 */
export function clopperPearson(k, n, { level = 0.95 } = {}) {
  checkCounts(k, n)
  if (n === 0) return null
  const a = (1 - level) / 2
  return [k === 0 ? 0 : betaInv(a, k, n - k + 1), k === n ? 1 : betaInv(1 - a, k + 1, n - k)]
}

/** Exact one-sided binomial test: P(X ≥ k | n, p0), using P(X ≥ k) = I_{p0}(k, n − k + 1). @param {number} k @param {number} n */
export function binomTestOneSided(k, n, p0 = 0.5) {
  checkCounts(k, n)
  return k === 0 ? 1 : betaInc(p0, k, n - k + 1)
}

/** Beta-Binomial shrinkage of k/n toward `mu` with prior strength `kappa`: (k + κμ) / (n + κ). */
/**
 * @param {number} k
 * @param {number} n
 * @param {{ mu?: number, kappa?: number }} [opts]
 */
export function betaShrink(k, n, { mu = 0.5, kappa } = {}) {
  checkCounts(k, n)
  if (kappa === undefined || !(kappa >= 0)) throw new RangeError('kappa must be ≥ 0')
  return (k + kappa * mu) / (n + kappa)
}

/**
 * Benjamini–Hochberg step-up procedure at FDR `q`. Returns a rejection flag per p-value, in input order.
 * @param {number[]} pvals
 * @returns {boolean[]}
 */
export function benjaminiHochberg(pvals, q = 0.05) {
  const m = pvals.length
  const order = pvals.map((p, i) => /** @type {[number, number]} */ ([p, i])).sort((x, y) => x[0] - y[0])
  let cut = -1
  order.forEach(([p], r) => { if (p <= ((r + 1) * q) / m) cut = r })
  const out = new Array(m).fill(false)
  for (let r = 0; r <= cut; r++) out[order[r][1]] = true
  return out
}

/**
 * Trials needed for a one-sample test of a proportion to tell p1 from p0 with the given
 * power (normal approximation). Rounded up to a whole trial unless `round` is false.
 * @param {number} p0 @param {number} p1
 * @param {{ alpha?: number, power?: number, sides?: number, round?: boolean }} [opts]
 */
export function sampleSizeOneProportion(p0, p1, { alpha = 0.05, power = 0.8, sides = 1, round = true } = {}) {
  const za = normInv(1 - alpha / sides)
  const zb = normInv(power)
  const n = ((za * Math.sqrt(p0 * (1 - p0)) + zb * Math.sqrt(p1 * (1 - p1))) / (p1 - p0)) ** 2
  return round ? Math.ceil(n) : n
}

/**
 * Diebold–Mariano test of equal predictive accuracy on paired per-match scores
 * (losses: lower is better), with the Harvey–Leybourne–Newbold small-sample correction
 * and a t(n − 1) reference. `h` is the forecast horizon (1 for one-step forecasts; lags
 * up to h − 1 enter the long-run variance). A positive `stat` means `a` scored worse.
 * Clustering by matchday is not applied here; pass matchday means to approximate it.
 * @param {number[]} a @param {number[]} b @param {{ h?: number }} [opts]
 * @returns {{ stat: number, p: number, n: number, meanDiff: number }}
 */
export function dieboldMariano(a, b, { h = 1 } = {}) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length < 2) {
    throw new RangeError('Diebold–Mariano needs two equal-length score series of at least 2')
  }
  const n = a.length
  const d = a.map((x, i) => x - b[i])
  const mean = d.reduce((s, x) => s + x, 0) / n
  /** @param {number} k */
  const gamma = (k) => {
    let s = 0
    for (let i = k; i < n; i++) s += (d[i] - mean) * (d[i - k] - mean)
    return s / n
  }
  let lrv = gamma(0)
  for (let k = 1; k < h; k++) lrv += 2 * gamma(k)
  const meanDiff = mean
  if (!(lrv > 1e-300)) {
    if (Math.abs(mean) < 1e-15) return { stat: 0, p: 1, n, meanDiff: 0 }
    return { stat: mean > 0 ? Infinity : -Infinity, p: 0, n, meanDiff }
  }
  const dm = mean / Math.sqrt(lrv / n)
  const hln = Math.sqrt((n + 1 - 2 * h + (h * (h - 1)) / n) / n)
  const stat = dm * hln
  const p = 2 * (1 - tCdf(Math.abs(stat), n - 1))
  return { stat, p: Math.min(1, p), n, meanDiff }
}
