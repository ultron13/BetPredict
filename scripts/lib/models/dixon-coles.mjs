// Fitted Dixon–Coles team strengths (backlog A7, docs/research/ALGORITHMS_RESEARCH.md
// "One Dixon–Coles score matrix should price every football market").
//
//   home goals ~ Pois(λ), log λ = c + γ + α_home + β_away
//   away goals ~ Pois(μ), log μ = c + α_away + β_home
//
// α attack, β defence (higher concedes more), γ home advantage, c the league's goal level.
// Weights exp(−ξ · age in days) for time decay (ξ per day; goalmodel's range 0.001–0.003, to be
// tuned per league by out-of-sample log loss: not hard-coded here). A ridge prior pulls α and β
// toward a prior mean (0, or a team's own, e.g. below average for a promoted team). Reported
// α and β are centred (Σα = 0, Σβ = 0), the shift going into c; `shift` says by how much.
//
// Fitting is plain JS, as the research asks: Gauss–Seidel Newton steps on each parameter of
// the (concave) Poisson part, then ρ by golden-section search on the τ correction with the
// Poisson rates held: a two-stage fit. τ leaves both marginals Poisson, so the rates barely
// depend on ρ. Not wired into the app: A6 (historical data) waits on the user's decision about
// football-data.co.uk, so the fit is exercised on a seeded synthetic league (ALG-FIT-*).
import { scoreMatrix, dcTau, rhoBounds } from '../../../shared/models/score-matrix.mjs'

/**
 * @typedef {{ date: string, home: string, away: string, hg: number, ag: number }} DcMatch a finished match
 * @typedef {{ attack?: number, defence?: number }} DcPrior
 * @typedef {{ xi?: number, asOf?: string | null, ridge?: number, prior?: Record<string, DcPrior>,
 *   teams?: string[], maxIter?: number, tol?: number }} DcFitOptions
 * @typedef {ReturnType<typeof fitDC>} DcFit
 * @typedef {{ intercept: number, home: number, rho: number, attack: Record<string, number>,
 *   defence: Record<string, number> }} DcParams the parts of a fit `dcRates` reads (a stored model has them too)
 * @typedef {() => number} Rng
 */

const DAY = 86_400_000
const ISO_DATE = /^\d{4}-\d{2}-\d{2}/
/** @type {[number, number]} */
const RHO_RANGE = [-0.2, 0.2] // the search interval the research gives
const MAX_STEP = 1 // a log-rate never moves by more than this in one Newton step

const dayOf = (/** @type {unknown} */ d) => Date.parse(String(d).slice(0, 10))

/**
 * Fit the model to finished matches [{ date: 'YYYY-MM-DD…', home, away, hg, ag }].
 * Options: xi (per day, default 0), asOf (the fit date; default the last match; a match after
 * it is an error), ridge (κ, default 0), prior { team: { attack, defence } }, teams (extra team
 * names with no match, e.g. promoted), maxIter, tol.
 * @param {DcMatch[]} matches
 * @param {DcFitOptions} [opts]
 */
export function fitDC(matches, { xi = 0, asOf = null, ridge = 0, prior = {}, teams: extra = [], maxIter = 1000, tol = 1e-10 } = {}) {
  const t0 = performance.now()
  if (!Array.isArray(matches) || !matches.length) throw new RangeError('fitDC: no matches to fit')
  for (const m of matches) {
    if (!ISO_DATE.test(String(m.date)) || Number.isNaN(dayOf(m.date))) throw new RangeError(`fitDC: bad date ${JSON.stringify(m.date)}`)
    if (!Number.isInteger(m.hg) || !Number.isInteger(m.ag) || m.hg < 0 || m.ag < 0) throw new RangeError(`fitDC: bad goals in ${m.home} v ${m.away}`)
    if (m.home === m.away) throw new RangeError(`fitDC: ${m.home} cannot play itself`)
  }
  const fitDay = asOf ? dayOf(asOf) : Math.max(...matches.map((m) => dayOf(m.date)))
  const late = matches.find((m) => dayOf(m.date) > fitDay)
  if (late) throw new RangeError(`fitDC: ${late.home} v ${late.away} (${late.date}) is after the fit date ${asOf}`)

  const names = [...new Set([...matches.flatMap((m) => [m.home, m.away]), ...extra])].sort()
  const idx = new Map(names.map((n, i) => [n, i]))
  const T = names.length
  const n = matches.length
  const H = new Int32Array(n)
  const A = new Int32Array(n)
  const x = new Float64Array(n)
  const y = new Float64Array(n)
  const w = new Float64Array(n)
  /** @type {number[][]} */
  const homeOf = Array.from({ length: T }, () => [])
  /** @type {number[][]} */
  const awayOf = Array.from({ length: T }, () => [])
  matches.forEach((m, k) => {
    // Every match's teams are in `names`, so the lookups always hit.
    H[k] = /** @type {number} */ (idx.get(m.home))
    A[k] = /** @type {number} */ (idx.get(m.away))
    x[k] = m.hg
    y[k] = m.ag
    w[k] = Math.exp(-xi * Math.round((fitDay - dayOf(m.date)) / DAY))
    homeOf[H[k]].push(k)
    awayOf[A[k]].push(k)
  })
  const priorA = Float64Array.from(names, (t) => prior[t]?.attack ?? 0)
  const priorB = Float64Array.from(names, (t) => prior[t]?.defence ?? 0)

  // Start: c at the log of the mean goals per side, everything else at its prior.
  const goals = matches.reduce((s, m) => s + m.hg + m.ag, 0) / (2 * n)
  let c = Math.log(Math.max(goals, 0.05))
  let g = 0
  const a = Float64Array.from(priorA)
  const b = Float64Array.from(priorB)
  const logL = new Float64Array(n) // log λ
  const logM = new Float64Array(n) // log μ
  const lam = new Float64Array(n)
  const mu = new Float64Array(n)
  const refresh = (/** @type {number} */ k) => {
    logL[k] = c + g + a[H[k]] + b[A[k]]
    logM[k] = c + a[A[k]] + b[H[k]]
    lam[k] = Math.exp(Math.min(logL[k], 20))
    mu[k] = Math.exp(Math.min(logM[k], 20))
  }
  for (let k = 0; k < n; k++) refresh(k)
  const clamp = (/** @type {number} */ s) => Math.max(-MAX_STEP, Math.min(MAX_STEP, s))

  let iterations = 0
  let converged = false
  for (; iterations < maxIter && !converged; iterations++) {
    let biggest = 0
    // c: every match, both sides
    {
      let gr = 0
      let h = 0
      for (let k = 0; k < n; k++) { gr += w[k] * (x[k] - lam[k] + y[k] - mu[k]); h += w[k] * (lam[k] + mu[k]) }
      const s = h > 0 ? clamp(gr / h) : 0
      c += s
      biggest = Math.max(biggest, Math.abs(s))
      for (let k = 0; k < n; k++) refresh(k)
    }
    // γ: the home side's rate
    {
      let gr = 0
      let h = 0
      for (let k = 0; k < n; k++) { gr += w[k] * (x[k] - lam[k]); h += w[k] * lam[k] }
      const s = h > 0 ? clamp(gr / h) : 0
      g += s
      biggest = Math.max(biggest, Math.abs(s))
      for (let k = 0; k < n; k++) refresh(k)
    }
    for (let t = 0; t < T; t++) {
      // α_t: its goals at home (λ) and away (μ)
      let gr = -ridge * (a[t] - priorA[t])
      let h = ridge
      for (const k of homeOf[t]) { gr += w[k] * (x[k] - lam[k]); h += w[k] * lam[k] }
      for (const k of awayOf[t]) { gr += w[k] * (y[k] - mu[k]); h += w[k] * mu[k] }
      let s = h > 0 ? clamp(gr / h) : 0
      a[t] += s
      biggest = Math.max(biggest, Math.abs(s))
      for (const k of homeOf[t]) refresh(k)
      for (const k of awayOf[t]) refresh(k)
      // β_t: goals against it, away (λ of the home side) and at home (μ)
      gr = -ridge * (b[t] - priorB[t])
      h = ridge
      for (const k of awayOf[t]) { gr += w[k] * (x[k] - lam[k]); h += w[k] * lam[k] }
      for (const k of homeOf[t]) { gr += w[k] * (y[k] - mu[k]); h += w[k] * mu[k] }
      s = h > 0 ? clamp(gr / h) : 0
      b[t] += s
      biggest = Math.max(biggest, Math.abs(s))
      for (const k of homeOf[t]) refresh(k)
      for (const k of awayOf[t]) refresh(k)
    }
    // With a ridge, shifting every α by δ and c by −δ leaves every rate unchanged and only moves
    // the penalty, a direction coordinate steps crawl along (hundreds of sweeps). Its exact
    // optimum is mean(α − prior) = 0, so move there directly (likewise β); rates stay as they are.
    if (ridge > 0) {
      let da = 0
      let db = 0
      for (let t = 0; t < T; t++) { da += a[t] - priorA[t]; db += b[t] - priorB[t] }
      da /= T
      db /= T
      for (let t = 0; t < T; t++) { a[t] -= da; b[t] -= db }
      c += da + db
    }
    if (biggest < tol) converged = true
  }

  // ρ: maximise Σ w log τ with the rates held, inside the range where every τ is positive.
  let [lo, hi] = RHO_RANGE
  for (let k = 0; k < n; k++) {
    if (x[k] > 1 || y[k] > 1) continue
    const [l, u] = rhoBounds(lam[k], mu[k])
    lo = Math.max(lo, l + 1e-9)
    hi = Math.min(hi, u - 1e-9)
  }
  const tauLL = (/** @type {number} */ rho) => {
    let s = 0
    for (let k = 0; k < n; k++) if (x[k] <= 1 && y[k] <= 1) s += w[k] * Math.log(dcTau(x[k], y[k], lam[k], mu[k], rho))
    return s
  }
  const rho = lo < hi ? goldenMax(tauLL, lo, hi) : 0

  let logLik = tauLL(rho)
  for (let k = 0; k < n; k++) logLik += w[k] * (x[k] * logL[k] - lam[k] - lnFact(x[k]) + y[k] * logM[k] - mu[k] - lnFact(y[k]))

  const meanA = a.reduce((s, v) => s + v, 0) / T
  const meanB = b.reduce((s, v) => s + v, 0) / T
  /** @type {Record<string, number>} */
  const attack = {}
  /** @type {Record<string, number>} */
  const defence = {}
  names.forEach((t, i) => { attack[t] = a[i] - meanA; defence[t] = b[i] - meanB })
  return {
    intercept: c + meanA + meanB, home: g, attack, defence, rho,
    shift: { attack: -meanA, defence: -meanB },
    teams: names, n, xi, asOf: new Date(fitDay).toISOString().slice(0, 10), ridge,
    iterations, converged, logLik, ms: performance.now() - t0,
  }
}

/**
 * λ, μ and ρ for a fixture from a fit; a team the fit does not know is an error.
 * @param {DcParams} fit @param {string} home @param {string} away
 */
export function dcRates(fit, home, away) {
  for (const t of [home, away]) if (!(t in fit.attack)) throw new RangeError(`dcRates: ${t} is not in the fit`)
  const lambda = Math.exp(fit.intercept + fit.home + fit.attack[home] + fit.defence[away])
  const mu = Math.exp(fit.intercept + fit.attack[away] + fit.defence[home])
  const [lo, hi] = rhoBounds(lambda, mu)
  return { lambda, mu, rho: Math.min(hi, Math.max(lo, fit.rho)) }
}

/**
 * [P(home), P(draw), P(away)] from a scoreMatrix.
 * @param {{ p: number[][] }} m
 * @returns {[number, number, number]}
 */
export function outcomeProbs(m) {
  let h = 0
  let d = 0
  let aw = 0
  m.p.forEach((row, i) => row.forEach((p, j) => { if (i > j) h += p; else if (i === j) d += p; else aw += p }))
  return [h, d, aw]
}

/** @param {(x: number) => number} f @param {number} lo @param {number} hi */
function goldenMax(f, lo, hi, tol = 1e-8) {
  const r = (Math.sqrt(5) - 1) / 2
  let a = lo
  let b = hi
  let c = b - r * (b - a)
  let d = a + r * (b - a)
  let fc = f(c)
  let fd = f(d)
  while (b - a > tol) {
    if (fc > fd) { b = d; d = c; fd = fc; c = b - r * (b - a); fc = f(c) } else { a = c; c = d; fc = fd; d = a + r * (b - a); fd = f(d) }
  }
  return (a + b) / 2
}

const LN_FACT = [0]
/** @param {number} k */
function lnFact(k) {
  for (let i = LN_FACT.length; i <= k; i++) LN_FACT[i] = LN_FACT[i - 1] + Math.log(i)
  return LN_FACT[k]
}

// ---------------------------------------------------------------------------
// A seeded synthetic league for tests (no historical data is downloaded; see A6).

/**
 * Mulberry32: a small seeded generator returning numbers in [0, 1).
 * @param {number} seed
 * @returns {Rng}
 */
export function mulberry32(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * A Poisson draw (Knuth's product method; fine for the small means of football).
 * @param {number} lambda @param {Rng} rng
 */
export function poissonSample(lambda, rng) {
  const L = Math.exp(-lambda)
  let k = 0
  let p = rng()
  while (p > L) { k++; p *= rng() }
  return k
}

const normal = (/** @type {Rng} */ rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng())

/**
 * Double round-robins (circle method), one matchday a week from 2023-08-12, a season a year.
 * Scores are drawn from the Dixon–Coles matrix of the true parameters. `change` moves one
 * team's attack from a season on (for the time-decay test); `truth` holds the base values.
 * @param {{ seed?: number, teams?: number, seasons?: number, home?: number, rho?: number, intercept?: number,
 *   spread?: number, change?: { team: string, from: number, attack: number } | null }} [opts]
 */
export function syntheticLeague({ seed = 1, teams = 20, seasons = 3, home = 0.25, rho = -0.08, intercept = Math.log(1.2), spread = 0.25, change = null } = {}) {
  const rng = mulberry32(seed)
  const names = Array.from({ length: teams }, (_, i) => `T${String(i).padStart(2, '0')}`)
  const centred = (/** @type {number[]} */ xs) => { const m = xs.reduce((s, v) => s + v, 0) / xs.length; return xs.map((v) => v - m) }
  const att = centred(names.map(() => spread * normal(rng)))
  const def = centred(names.map(() => spread * 0.8 * normal(rng)))
  const truth = { home, rho, intercept, attack: Object.fromEntries(names.map((t, i) => [t, att[i]])), defence: Object.fromEntries(names.map((t, i) => [t, def[i]])) }

  /** @type {Array<Array<[string, string]>>} */
  const rounds = []
  const ring = names.slice()
  for (let r = 0; r < teams - 1; r++) {
    /** @type {Array<[string, string]>} */
    const pairs = []
    for (let i = 0; i < teams / 2; i++) pairs.push(r % 2 ? [ring[teams - 1 - i], ring[i]] : [ring[i], ring[teams - 1 - i]])
    rounds.push(pairs)
    ring.splice(1, 0, /** @type {string} */ (ring.pop()))
  }
  const all = [...rounds, ...rounds.map((ps) => ps.map(([h, a]) => /** @type {[string, string]} */ ([a, h])))]

  /** @type {DcMatch[]} */
  const matches = []
  const start = Date.parse('2023-08-12')
  for (let s = 0; s < seasons; s++) {
    const attackOf = (/** @type {string} */ t) => (change && t === change.team && s >= change.from ? change.attack : truth.attack[t])
    all.forEach((pairs, md) => {
      const date = new Date(start + (s * 365 + md * 7) * DAY).toISOString().slice(0, 10)
      for (const [h, a] of pairs) {
        const lambda = Math.exp(intercept + home + attackOf(h) + truth.defence[a])
        const mu = Math.exp(intercept + attackOf(a) + truth.defence[h])
        const m = scoreMatrix(lambda, mu, rho)
        let u = rng()
        let hg = 0
        let ag = 0
        outer: for (let i = 0; i < m.p.length; i++) {
          for (let j = 0; j < m.p[i].length; j++) {
            u -= m.p[i][j]
            if (u <= 0) { hg = i; ag = j; break outer }
          }
        }
        matches.push({ date, home: h, away: a, hg, ag })
      }
    })
  }
  return { matches, truth, teams: names }
}
