// Dynamic team strengths as a challenger to time-decayed Dixon–Coles (M-32;
// docs/research/BOOKS_RESEARCH.md: Koopman & Lit found time-varying strengths beat static ones
// out of sample; the Kalman filter lecture gives the predict–update idea).
//
// A score-driven filter: the base rate, home advantage and ρ come from a static fit on the
// window (ξ = 0); every team's attack and defence start at 0 (the league average) on their
// first match in the window and, after each match, move by κ times the goal surprise:
//   home attack, away defence  += κ (hg − λ)
//   away attack, home defence  += κ (ag − μ)
// (the gradient of the Poisson log-likelihood in each strength). κ plays ξ's role: larger κ
// forgets faster. The filter only ever sees matches before the forecast's day.
//
// It is a challenger: `compareDynamic` tunes κ on the tuning seasons like ξ, scores both on the
// test season, and adopts the dynamic model only when it beats the tuned static model with a
// Diebold–Mariano p < 0.05.
import { fitDC, outcomeProbs } from './dixon-coles.mjs'
import { scoreMatrix, clampRho } from '../../../shared/models/score-matrix.mjs'
import { walkForwardBacktest } from '../backtest.mjs'
import { WINDOW_DAYS, seasonOf, dcForecaster } from './dc-walkforward.mjs'

/** κ to try: slow to quick adaptation. */
export const KAPPA_GRID = [0.01, 0.02, 0.04, 0.07]
const DAY = 86_400_000
/**
 * @typedef {import('./dc-walkforward.mjs').WfGame} WfGame
 * @typedef {import('./dc-walkforward.mjs').Forecaster} Forecaster
 * @typedef {{ intercept: number, home: number, rho: number }} DynGlobals
 * @typedef {{ kappa?: number, minMatches?: number, refitDays?: number, windowDays?: number, minTeamMatches?: number }} DynOptions
 */

const addDays = (/** @type {string} */ day, /** @type {number} */ n) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10)

/**
 * Filtered strengths after running `games` (sorted) through the filter with fixed globals.
 * @param {Array<{ home: string, away: string, hg: number, ag: number }>} games
 * @param {{ intercept: number, home: number }} globals
 * @param {number} kappa
 */
export function filterStrengths(games, { intercept, home }, kappa) {
  /** @type {Record<string, number>} */
  const attack = {}
  /** @type {Record<string, number>} */
  const defence = {}
  for (const g of games) {
    for (const t of [g.home, g.away]) { attack[t] ??= 0; defence[t] ??= 0 }
    const lambda = Math.exp(intercept + home + attack[g.home] + defence[g.away])
    const mu = Math.exp(intercept + attack[g.away] + defence[g.home])
    const eh = g.hg - lambda
    const ea = g.ag - mu
    attack[g.home] += kappa * eh
    defence[g.away] += kappa * eh
    attack[g.away] += kappa * ea
    defence[g.home] += kappa * ea
  }
  return { attack, defence }
}

/**
 * A Poisson draw (Knuth's method; fine for football's small means).
 * @param {number} mean @param {() => number} rng
 */
export function poissonDraw(mean, rng) {
  const limit = Math.exp(-mean)
  let k = 0
  let p = rng()
  while (p > limit) { k++; p *= rng() }
  return k
}

/**
 * The dynamic challenger's parametric bootstrap sample (Phase 3 debt, iteration 66): every
 * fixture of `games` once, in kickoff order, with its score drawn from the filter's own forecast
 * at that point (independent Poisson goals from the fitted globals and the strengths filtered on
 * the scores drawn so far). Case resampling repeats some matches and drops others, which a
 * filter that reads matches one by one turns into repeated or missing updates; this keeps the
 * schedule and the order. Dixon–Coles' low-score correction (ρ) is left out of the draw.
 * @template {{ kickoff: string, home: string, away: string, hg: number, ag: number }} G
 * @param {G[]} games @param {{ intercept: number, home: number }} globals @param {number} kappa
 * @param {() => number} rng
 * @returns {G[]}
 */
export function simulateScores(games, { intercept, home }, kappa, rng) {
  /** @type {Record<string, number>} */
  const attack = {}
  /** @type {Record<string, number>} */
  const defence = {}
  return [...games].sort((a, b) => a.kickoff.localeCompare(b.kickoff)).map((g) => {
    for (const t of [g.home, g.away]) { attack[t] ??= 0; defence[t] ??= 0 }
    const lambda = Math.exp(intercept + home + attack[g.home] + defence[g.away])
    const mu = Math.exp(intercept + attack[g.away] + defence[g.home])
    const hg = poissonDraw(lambda, rng), ag = poissonDraw(mu, rng)
    attack[g.home] += kappa * (hg - lambda)
    defence[g.away] += kappa * (hg - lambda)
    attack[g.away] += kappa * (ag - mu)
    defence[g.home] += kappa * (ag - mu)
    return { ...g, hg, ag }
  })
}
export const PARAMETRIC_METHOD = 'parametric: every fitted fixture in kickoff order, scores drawn from the dynamic fit'

/**
 * A walk-forward dynamic forecaster, (game, history) => { probs, asOf } | null. Globals refit
 * every `refitDays`; strengths are filtered up to the day before the game's.
 * @param {DynOptions} [opts]
 * @returns {Forecaster}
 */
export function dynamicForecaster({ kappa = 0.04, minMatches = 150, refitDays = 7, windowDays = WINDOW_DAYS, minTeamMatches = 6 } = {}) {
  /** @type {{ day: string, nextDay: string, start: string, fit: DynGlobals } | null} */
  let globals = null
  /** @type {{ day: string, counts: Record<string, number>, s: ReturnType<typeof filterStrengths>, asOf: string | undefined } | null} */
  let state = null
  return (game, history) => {
    const day = game.kickoff.slice(0, 10)
    const end = `${day}T00:00:00Z`
    if (!globals || day >= globals.nextDay || day < globals.day) {
      const start = `${addDays(day, -windowDays)}T00:00:00Z`
      const past = history.filter((g) => g.kickoff < end && g.kickoff >= start)
      if (past.length < minMatches) { globals = null; state = null; return null }
      const fit = fitDC(past.map((g) => ({ date: g.kickoff, home: g.home, away: g.away, hg: g.hg, ag: g.ag })), { xi: 0 })
      globals = { day, nextDay: addDays(day, refitDays), start, fit: { intercept: fit.intercept, home: fit.home, rho: fit.rho } }
      state = null
    }
    const g0 = globals
    if (!state || state.day !== day) {
      const past = history.filter((g) => g.kickoff < end && g.kickoff >= g0.start).sort((a, b) => a.kickoff.localeCompare(b.kickoff))
      /** @type {Record<string, number>} */
      const counts = {}
      for (const g of past) for (const t of [g.home, g.away]) counts[t] = (counts[t] ?? 0) + 1
      state = { day, counts, s: filterStrengths(past, g0.fit, kappa), asOf: past.at(-1)?.kickoff }
    }
    if ((state.counts[game.home] ?? 0) < minTeamMatches || (state.counts[game.away] ?? 0) < minTeamMatches) return null
    const { attack, defence } = state.s
    const lambda = Math.exp(g0.fit.intercept + g0.fit.home + attack[game.home] + defence[game.away])
    const mu = Math.exp(g0.fit.intercept + attack[game.away] + defence[game.home])
    return { probs: outcomeProbs(scoreMatrix(lambda, mu, clampRho(g0.fit.rho, lambda, mu))), asOf: state.asOf }
  }
}

/** Every game forecast as a uniform 1X2, so tuning can score games without odds. */
const uniform = () => ({ probs: [1 / 3, 1 / 3, 1 / 3], asOf: '1970-01-01T00:00:00Z' })

/** Adopt the dynamic model only when it beats the static one significantly (DM p < 0.05). */
export const adoptDynamic = (/** @type {import('./dc-walkforward.mjs').BacktestResult | null | undefined} */ test) => Boolean(test?.dm && test.dm.p < 0.05 && (test.skill.logLoss ?? 0) > 0)

/**
 * Dynamic parameters fitted on `games` (the publishable form): globals from ξ = 0, filtered strengths.
 * @param {WfGame[]} games @param {number} kappa
 */
export function dynamicFit(games, kappa) {
  const sorted = [...games].sort((a, b) => a.kickoff.localeCompare(b.kickoff))
  const fit = fitDC(sorted.map((g) => ({ date: g.kickoff, home: g.home, away: g.away, hg: g.hg, ag: g.ag })), { xi: 0 })
  const s = filterStrengths(sorted, fit, kappa)
  return { asOf: fit.asOf, teams: Object.keys(s.attack).sort(), intercept: fit.intercept, home: fit.home, rho: fit.rho, attack: s.attack, defence: s.defence }
}

/**
 * Dynamic vs static on one division: κ tuned on all seasons but the last, then the dynamic
 * model scored against the static model with ξ `xi` (tuned by the caller) on the last season.
 * Returns { kappa, tuning, test, adopt } with `test` as walkForwardBacktest gives it (`model` =
 * dynamic, `market` = static; a positive skill means the dynamic model did better).
 */
/** @param {WfGame[]} games @param {DynOptions & import('./dc-walkforward.mjs').DcForecasterOptions & { xi: number, grid?: number[] }} options */
export function compareDynamic(games, { xi, grid = KAPPA_GRID, ...opts }) {
  const seasons = [...new Set(games.map((g) => seasonOf(g.kickoff)))].sort((a, b) => a - b)
  if (seasons.length < 2) throw new RangeError('a comparison needs at least two seasons')
  const testFrom = games.filter((g) => seasonOf(g.kickoff) === seasons.at(-1)).map((g) => g.kickoff).sort()[0]
  const early = games.filter((g) => g.kickoff < testFrom)
  const tuning = grid.map((kappa) => {
    const r = walkForwardBacktest(early, { model: dynamicForecaster({ ...opts, kappa }), market: uniform })
    return { kappa, logLoss: r.n ? r.model.logLoss ?? Infinity : Infinity, n: r.n }
  })
  const best = tuning.reduce((a, b) => (b.logLoss < a.logLoss ? b : a))
  const test = walkForwardBacktest(games, { model: dynamicForecaster({ ...opts, kappa: best.kappa }), market: dcForecaster({ ...opts, xi }), from: testFrom })
  return { kappa: best.kappa, tuning, test, testFrom, adopt: adoptDynamic(test) }
}
