// The gate between the published football model and the slate (M-12; docs/research/
// MODEL_WIRING.md §3). config/models/football-dc.json (written by `npm run model:fit`, M-11)
// gives a match probabilities only when all of these hold:
//   1. the file exists and passes validateModelFile;
//   2. the match's league resolves to a fitted division, and both teams to its teams (M-10);
//   3. that division's backtest verdict is 'model' (it beat the closing market), or (M-31) the
//      verdict of its 50/50 blend with the market is, and the match has a market price: the
//      published forecast is then that blend;
//   4. its fit is at most MAX_FIT_AGE_DAYS old on the slate date (and not after it);
//   5. the live monitor (M-30, `model.monitor`, set by the fetch from settled matches) has not
//      shown the market beating it since that fit.
// Otherwise the model stays unavailable with the specific reason, and the slate is unchanged.
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { validateModelFile, fitOf } from '../../../shared/models/dc-file.mjs'
import { resolveFixture } from '../../../shared/models/fduk-names.mjs'
import { scoreMatrix, clampRho } from '../../../shared/models/score-matrix.mjs'
import { dcRates, outcomeProbs } from './dixon-coles.mjs'
import { poolProbs, POOL_WEIGHT } from './dc-walkforward.mjs'
import { outcomeIntervals } from './dc-bootstrap.mjs'
import { logger } from '../../../shared/logger.mjs'

/**
 * The published model file, once `validateModelFile` (shared/models/dc-file.mjs) has passed it.
 * `monitor` is added at run time from the live monitor (model-monitor.mjs).
 * @typedef {{ kind: string, text?: string, testSeason?: number, skill?: unknown, n?: number,
 *   pool?: { kind: string, skill?: unknown, n?: number } }} ModelVerdict
 * @typedef {{ fitDate: string, xi: number, matches: number, intercept: number, home: number, rho: number,
 *   attack: Record<string, number>, defence: Record<string, number>, teams: string[], verdict: ModelVerdict,
 *   dynamic?: { adopted: boolean, kappa: number }, bootstrap?: import('./dc-bootstrap.mjs').Bootstrap }} ModelDivision
 * @typedef {{ n?: number, max?: number, tripped?: boolean, unavailable?: boolean }} MonitorEntry
 * @typedef {{ version: number, model: string, createdAt: string, source?: unknown,
 *   divisions: Record<string, ModelDivision>, monitor?: Record<string, MonitorEntry> }} FootballModel
 */

const message = (/** @type {unknown} */ e) => (e instanceof Error ? e.message : String(e))

export const MODEL_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'config', 'models', 'football-dc.json')
export const MAX_FIT_AGE_DAYS = 14

/**
 * The published model, or null when there is none. An unreadable or invalid file is reported
 * through `warn` and also gives null: a bad file must never put numbers on the site.
 * @returns {Promise<FootballModel | null>}
 */
export async function loadFootballModel(file = MODEL_FILE, { warn = (/** @type {string} */ detail) => logger('warn', 'model_unavailable', { detail }) } = {}) {
  let raw
  try {
    raw = await readFile(file, 'utf8')
  } catch (e) {
    if (/** @type {NodeJS.ErrnoException} */ (e).code !== 'ENOENT') warn(`[model] could not read ${file}: ${message(e)}; the model stays off`)
    return null
  }
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch (e) {
    warn(`[model] ${file} is not JSON (${message(e)}); the model stays off`)
    return null
  }
  const check = validateModelFile(parsed)
  if (!check.ok) {
    warn(`[model] ${file} is invalid; the model stays off: ${check.errors.join('; ')}`)
    return null
  }
  return parsed
}

const DAY_MS = 86_400_000

/**
 * The football model's forecast for a fixture: { probs: { home, draw, away }, meta } when the
 * gate is open, else { probs: null, reason }.
 * @param {{ league?: unknown, home?: unknown, away?: unknown }} fix
 * @param {FootballModel | null | undefined} model
 * @param {string} dateISO
 * @param {{ maxAgeDays?: number, marketProbs?: { home: number, draw: number, away: number } | null }} [opts]
 */
export function footballModelForecast(fix, model, dateISO, { maxAgeDays = MAX_FIT_AGE_DAYS, marketProbs = null } = {}) {
  if (!model) return { probs: null, reason: 'No published football model (config/models/football-dc.json).' }
  const where = resolveFixture(fix, model.divisions)
  if (where.ok === false) return { probs: null, reason: `Model not used: ${where.reason}.` }
  const d = model.divisions[where.div]
  const blend = d.verdict.kind !== 'model' && d.verdict.pool?.kind === 'model'
  if (d.verdict.kind !== 'model' && !blend) return { probs: null, reason: `Model not used for ${where.div}: ${d.verdict.text ?? `verdict ${d.verdict.kind}`}.` }
  const age = (Date.parse(dateISO) - Date.parse(d.fitDate)) / DAY_MS
  if (!(age >= 0)) return { probs: null, reason: `Model not used for ${where.div}: its fit (${d.fitDate}) is after the slate date.` }
  if (age > maxAgeDays) return { probs: null, reason: `Model not used for ${where.div}: its fit is ${Math.round(age)} days old (at most ${maxAgeDays}); run npm run model:fit.` }
  const live = model.monitor?.[where.div]
  if (live?.unavailable) return { probs: null, reason: `Model not used for ${where.div}: its live monitor could not be read this run.` }
  if (live?.tripped) return { probs: null, reason: `Model not used for ${where.div}: on ${live.n} settled matches since its fit the closing market beat it (live e-value ${Number(live.max).toFixed(1)} ≥ 20, α = 5 %); it returns with the next fit.` }
  const mk = marketProbs ? [marketProbs.home, marketProbs.draw, marketProbs.away] : null
  if (blend && !(mk && mk.every((p) => Number.isFinite(p) && p >= 0))) return { probs: null, reason: `Model not used for ${where.div}: only its 50/50 blend with the market beat the market, and this match has no market price.` }
  const { lambda, mu, rho } = dcRates(fitOf(d), where.home, where.away)
  const dc = outcomeProbs(scoreMatrix(lambda, mu, clampRho(rho, lambda, mu)))
  // `blend` is only reached with a usable market vector (checked above).
  const [home, draw, away] = blend && mk ? poolProbs(dc, mk) : dc
  const v = (blend ? d.verdict.pool : d.verdict) ?? d.verdict
  // 95 % ranges from the stored bootstrap refits, blended like the forecast; none without them.
  const intervals = outcomeIntervals(d.bootstrap, d.teams, where.home, where.away, { market: blend ? mk : null })
  return {
    probs: { home, draw, away },
    meta: {
      model: 'dixon-coles', div: where.div, fitDate: d.fitDate, xi: d.xi,
      lambda, mu, skill: v.skill, testSeason: d.verdict.testSeason, n: v.n,
      ...(blend ? { blend: POOL_WEIGHT } : {}),
      ...(intervals ? { intervals, draws: d.bootstrap?.params.length } : {}),
      source: model.source,
    },
  }
}
