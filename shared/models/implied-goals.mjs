// Goal rates implied by market probabilities (backlog A4).
//
// Given margin-free market probabilities for the match result (home, draw, away) and,
// when available, Over 2.5 goals, find the Dixon–Coles parameters (λ home goals,
// μ away goals, ρ low-score dependence) whose score matrix reproduces them. That matrix
// then prices every other football market consistently (shared/models/score-matrix.mjs).
// See docs/research/ALGORITHMS_RESEARCH.md, "Closing odds are the benchmark, and they
// also define the goal rates".
//
// Identification: 1X2 gives two independent equations (the three sum to 1) and Over 2.5
// a third, so (λ, μ, ρ) is exactly identified with totals. Without totals, ρ is fixed
// at 0 (independent Poisson; no unverified prior is assumed) and the result is flagged
// `totalsAssumed`: its goal level comes from the 1X2 prices alone.
//
// Method: Levenberg–Marquardt on the squared error of [H, D, A, Over], with λ and μ in
// log space (always positive) and ρ projected into its admissible range each step. The
// Jacobian is taken by central differences. Converges in a few dozen iterations; the
// research's grid search needs minutes for 0.01 resolution.
import { scoreMatrix, marketProb, rhoBounds } from './score-matrix.mjs'

export const IMPLIED_MODELS = ['dc', 'poisson']

/** @type {(p: unknown) => p is number} */
const isProb = (p) => typeof p === 'number' && Number.isFinite(p) && p > 0 && p < 1

/** @typedef {{ home: number, draw: number, away: number, over25: number }} Implied */
/** @param {number} lambda @param {number} mu @param {number} rho @returns {Implied} */
function predict(lambda, mu, rho) {
  const m = scoreMatrix(lambda, mu, rho)
  const pr = (/** @type {import('./score-matrix.mjs').MarketSpec} */ spec) => marketProb(m, spec)
  return {
    home: pr({ market: '1x2', pick: 'home' }),
    draw: pr({ market: '1x2', pick: 'draw' }),
    away: pr({ market: '1x2', pick: 'away' }),
    over25: pr({ market: 'totals', pick: 'over', line: 2.5 }),
  }
}

/** Solve the small dense system A x = b (Gaussian elimination with partial pivoting). */
/** @param {number[][]} A @param {number[]} b @returns {number[] | null} */
function solve(A, b) {
  const n = b.length
  const M = A.map((row, i) => [...row, b[i]])
  for (let c = 0; c < n; c++) {
    let piv = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r
    ;[M[c], M[piv]] = [M[piv], M[c]]
    if (Math.abs(M[c][c]) < 1e-300) return null
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c]
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]
    }
  }
  const x = new Array(n).fill(0)
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n]
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]
    x[r] = s / M[r][r]
  }
  return x
}

/**
 * Fit goal rates to market probabilities.
 * `targets`: { home, draw, away, over25? } (margin-free, home + draw + away = 1 ± 1e-3).
 * `model`: 'dc' (λ, μ, ρ) or 'poisson' (ρ = 0).
 * Returns { model, lambda, mu, rho, sse, fitted, totalsAssumed, converged, iterations }.
 */
/**
 * @param {{ home: number, draw: number, away: number, over25?: number | null }} targets
 * @param {{ model?: string, maxIter?: number }} [options]
 */
export function impliedGoals(targets, { model = 'dc', maxIter = 200 } = {}) {
  if (!IMPLIED_MODELS.includes(model)) throw new RangeError(`unknown model ${model}`)
  const { home, draw, away, over25 } = targets || {}
  if (![home, draw, away].every(isProb)) throw new RangeError('home, draw and away must be probabilities in (0, 1)')
  if (Math.abs(home + draw + away - 1) > 1e-3) throw new RangeError(`1X2 probabilities sum to ${home + draw + away}, not 1`)
  const hasTotals = over25 != null
  if (hasTotals && !isProb(over25)) throw new RangeError('over25 must be a probability in (0, 1)')

  const fitRho = model === 'dc' && hasTotals
  /** @type {Array<keyof Implied>} */
  const keys = hasTotals ? ['home', 'draw', 'away', 'over25'] : ['home', 'draw', 'away']
  const target = keys.map((k) => /** @type {number} */ (targets[k]))

  // θ = [ln λ, ln μ, ρ]; ρ only when it is identified.
  const unpack = (/** @type {number[]} */ t) => {
    const lambda = Math.exp(t[0])
    const mu = Math.exp(t[1])
    let rho = fitRho ? t[2] : 0
    const [lo, hi] = rhoBounds(lambda, mu)
    rho = Math.min(hi, Math.max(lo, rho))
    return { lambda, mu, rho }
  }
  const residuals = (/** @type {number[]} */ t) => {
    const { lambda, mu, rho } = unpack(t)
    const f = predict(lambda, mu, rho)
    return keys.map((k, i) => f[k] - target[i])
  }
  const sseOf = (/** @type {number[]} */ r) => r.reduce((s, x) => s + x * x, 0)

  // Start: favourite gets more goals, total level about 2.6 goals.
  let theta = [Math.log(1.3 + home - away), Math.log(1.3 + away - home), 0].slice(0, fitRho ? 3 : 2)
  let r = residuals(theta)
  let sse = sseOf(r)
  let damping = 1e-3
  let iterations = 0
  let converged = false
  const h = 1e-6

  for (; iterations < maxIter; iterations++) {
    if (sse < 1e-24) { converged = true; break }
    const J = theta.map((_, j) => {
      const up = theta.slice(); up[j] += h
      const dn = theta.slice(); dn[j] -= h
      const ru = residuals(up)
      const rd = residuals(dn)
      return ru.map((x, i) => (x - rd[i]) / (2 * h))
    }) // J[j][i] = ∂r_i/∂θ_j
    const n = theta.length
    const JtJ = Array.from({ length: n }, (_, a) => Array.from({ length: n }, (_, b) => J[a].reduce((s, x, i) => s + x * J[b][i], 0)))
    const Jtr = Array.from({ length: n }, (_, a) => J[a].reduce((s, x, i) => s + x * r[i], 0))
    let improved = false
    for (let tries = 0; tries < 20; tries++) {
      const A = JtJ.map((row, a) => row.map((x, b) => (a === b ? x * (1 + damping) + 1e-15 : x)))
      const step = solve(A, Jtr.map((x) => -x))
      if (!step) { damping *= 10; continue }
      const cand = theta.map((x, j) => x + step[j])
      if (fitRho) { const u = unpack(cand); cand[2] = u.rho }
      const rc = residuals(cand)
      const sc = sseOf(rc)
      if (sc < sse) {
        const small = step.every((s) => Math.abs(s) < 1e-12)
        theta = cand; r = rc; sse = sc
        damping = Math.max(damping / 10, 1e-12)
        improved = true
        if (small) converged = true
        break
      }
      damping *= 10
    }
    if (!improved) { converged = true; break } // at a (local) minimum of the squared error
    if (converged) break
  }

  const { lambda, mu, rho } = unpack(theta)
  const fitted = predict(lambda, mu, rho)
  return { model, lambda, mu, rho, sse, fitted, totalsAssumed: !hasTotals, converged, iterations }
}
