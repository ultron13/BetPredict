// Parameter uncertainty of the fitted football model (Phase 3: confidence intervals on model
// probabilities). `npm run model:fit` refits each division on bootstrap resamples of the
// matches its final fit used (case resampling: the same number of matches, drawn with
// replacement, seeded so a refit gives the same file) and stores each refit's parameters in
// the model file. A forecast then runs every stored refit for the fixture and takes the 2.5th
// and 97.5th percentiles of each outcome's probability: a 95 % range for the model's own
// estimate, from the data it was fitted on. It says how far the fit could move with other
// matches of the same kind; it does not cover a change in the teams since the fit.
import { scoreMatrix, clampRho } from '../../../shared/models/score-matrix.mjs'
import { dcRates, outcomeProbs, mulberry32 } from './dixon-coles.mjs'
import { poolProbs } from './dc-walkforward.mjs'

/** Refits per division: enough for the 2.5th and 97.5th percentiles, small enough to ship. */
export const BOOTSTRAP_DRAWS = 100
export const BOOTSTRAP_SEED = 1
/** Fewer usable refits than this and no interval is given. */
export const MIN_DRAWS = 20

/**
 * One refit, compact: intercept, home advantage, ρ, then attack and defence in the order of the
 * division's `teams` (the point fit's list).
 * @typedef {{ i: number, h: number, r: number, a: number[], d: number[] }} BootParams
 * @typedef {{ method: string, draws: number, seed: number, params: BootParams[] }} Bootstrap
 * @typedef {{ intercept: number, home: number, rho: number, attack: Record<string, number>, defence: Record<string, number> }} Fit
 */

const r4 = (/** @type {number} */ x) => Math.round(x * 1e4) / 1e4

/**
 * Case resampling: as many matches as there are, drawn with replacement.
 * @template M @param {M[]} matches @param {() => number} rng @returns {M[]}
 */
export const caseResample = (matches, rng) => Array.from({ length: matches.length }, () => matches[Math.floor(rng() * matches.length)])
export const CASE_METHOD = 'case resampling of the fitted matches'

/**
 * Refit on `draws` resamples of `matches` with `refit`. A team a resample leaves out keeps the
 * point fit's value for that refit; a resample the fit rejects is skipped. `resample` makes one
 * sample from the matches and the seeded random source (case resampling by default), and
 * `method` names it in the file.
 * @template M
 * @param {M[]} matches
 * @param {(sample: M[]) => Fit} refit
 * @param {Fit & { teams: string[] }} point the point fit (its team order is kept)
 * @param {{ draws?: number, seed?: number, resample?: (matches: M[], rng: () => number) => M[], method?: string }} [opts]
 * @returns {Bootstrap}
 */
export function bootstrapFits(matches, refit, point, { draws = BOOTSTRAP_DRAWS, seed = BOOTSTRAP_SEED, resample = caseResample, method = CASE_METHOD } = {}) {
  const rng = mulberry32(seed)
  /** @type {BootParams[]} */
  const params = []
  for (let b = 0; b < draws; b++) {
    const sample = resample(matches, rng)
    let f
    try { f = refit(sample) } catch { continue }
    const val = (/** @type {Record<string, number>} */ o, /** @type {Record<string, number>} */ fallback, /** @type {string} */ t) => r4(Number.isFinite(o[t]) ? o[t] : fallback[t])
    params.push({
      i: r4(f.intercept), h: r4(f.home), r: r4(f.rho),
      a: point.teams.map((t) => val(f.attack, point.attack, t)),
      d: point.teams.map((t) => val(f.defence, point.defence, t)),
    })
  }
  return { method, draws, seed, params }
}

/**
 * The p-th quantile of sorted numbers, linear between neighbours.
 * @param {number[]} xs sorted ascending @param {number} p
 */
function quantile(xs, p) {
  const at = (xs.length - 1) * p
  const lo = Math.floor(at), hi = Math.ceil(at)
  return xs[lo] + (xs[hi] - xs[lo]) * (at - lo)
}

/**
 * 95 % ranges of the home / draw / away probabilities for a fixture, from the stored refits;
 * null with fewer than MIN_DRAWS refits or a team the division does not list. With `market`
 * the published forecast is the model–market blend (M-31), so each refit is blended the same way.
 * @param {Bootstrap | null | undefined} boot
 * @param {string[]} teams the division's teams, in the order the refits use
 * @param {string} home @param {string} away
 * @param {{ market?: number[] | null }} [opts]
 * @returns {{ home: [number, number], draw: [number, number], away: [number, number] } | null}
 */
export function outcomeIntervals(boot, teams, home, away, { market = null } = {}) {
  if (!boot || boot.params.length < MIN_DRAWS) return null
  const ih = teams.indexOf(home), ia = teams.indexOf(away)
  if (ih < 0 || ia < 0) return null
  /** @type {[number[], number[], number[]]} */
  const cols = [[], [], []]
  for (const p of boot.params) {
    const fit = { intercept: p.i, home: p.h, rho: p.r, attack: { [home]: p.a[ih], [away]: p.a[ia] }, defence: { [home]: p.d[ih], [away]: p.d[ia] } }
    const { lambda, mu, rho } = dcRates(fit, home, away)
    const dc = outcomeProbs(scoreMatrix(lambda, mu, clampRho(rho, lambda, mu)))
    const v = market ? poolProbs(dc, market) : dc
    v.forEach((x, k) => cols[k].push(x))
  }
  const range = (/** @type {number[]} */ xs) => {
    const s = [...xs].sort((a, b) => a - b)
    return /** @type {[number, number]} */ ([r4(quantile(s, 0.025)), r4(quantile(s, 0.975))])
  }
  return { home: range(cols[0]), draw: range(cols[1]), away: range(cols[2]) }
}
