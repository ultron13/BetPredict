// Frozen probability forecasts per match, for honest scoring later (backlog A2).
//
// When a slate is first built, each forecaster's probability vector for the match
// result is frozen on the match as `forecasts` with the time it was made, plus the
// odds snapshot for the market. Later refetches never replace a frozen forecast
// (mergeForecasts), so prices seen after kickoff cannot leak into the record.
//
// Vectors are ordered [home, draw, away] for sports with draws and [home, away]
// otherwise, the order RPS needs. Forecasters: `market` (de-margined bookmaker
// consensus) and `model` (BetPredict Model).

/** @type {Array<'market' | 'model'>} */
export const FORECASTERS = ['market', 'model']

/**
 * @typedef {{ home?: unknown, draw?: unknown, away?: unknown }} OutcomeProbs
 * @typedef {{ probs: number[], createdAt?: string, method?: unknown, booksum?: unknown, bookmakers?: unknown, snapshotAt?: string, commenceAt?: string }} FrozenForecast
 * @typedef {Partial<Record<'market' | 'model', FrozenForecast>>} Forecasts
 */

/** @param {unknown} p @returns {p is number} */
const isProb = (p) => typeof p === 'number' && Number.isFinite(p) && p >= 0

/**
 * A match-result probability vector from `{home, draw, away}`, renormalised; null if unusable.
 * @param {OutcomeProbs | null | undefined} probs
 * @param {boolean} draws
 * @returns {number[] | null}
 */
export function forecastVector(probs, draws) {
  if (!probs) return null
  const raw = draws ? [probs.home, probs.draw, probs.away] : [probs.home, probs.away]
  if (!raw.every(isProb)) return null
  const vec = /** @type {number[]} */ (raw)
  const s = vec.reduce((a, b) => a + b, 0)
  if (!(s > 0)) return null
  // Legacy slates rounded to 2 dp sum to 0.99–1.01; rescale so the vector is a distribution.
  return Math.abs(s - 1) < 1e-12 ? vec : vec.map((p) => p / s)
}

/**
 * Index of the result in the forecast vector, or null when the vector cannot score it.
 * @param {number} hg @param {number} ag @param {boolean} draws
 * @returns {number | null}
 */
export function outcomeIndex(hg, ag, draws) {
  if (!Number.isFinite(hg) || !Number.isFinite(ag)) return null
  if (hg > ag) return 0
  if (hg === ag) return draws ? 1 : null
  return draws ? 2 : 1
}

/**
 * The forecasts to freeze for one match. `market` is the odds record from
 * eventToEntry ({ method, booksum, bookmakers, snapshotAt, commenceAt }).
 * @param {{ draws: boolean, createdAt?: string, marketProbs?: OutcomeProbs | null, market?: Record<string, unknown> | null, modelProbs?: OutcomeProbs | null }} input
 * @returns {Forecasts}
 */
export function makeForecasts({ draws, createdAt, marketProbs, market, modelProbs }) {
  /** @type {Forecasts} */
  const out = {}
  const mv = forecastVector(marketProbs, draws)
  if (mv) {
    /** @type {Record<string, unknown>} */
    const frozen = { probs: mv, createdAt }
    if (market) {
      for (const k of ['method', 'booksum', 'bookmakers', 'snapshotAt', 'commenceAt']) if (market[k] != null) frozen[k] = market[k]
    }
    out.market = /** @type {FrozenForecast} */ (frozen)
  }
  const dv = forecastVector(modelProbs, draws)
  if (dv) out.model = { probs: dv, createdAt }
  return out
}

/**
 * Combine a stored match's forecasts with a refetch's: a forecaster frozen earlier always wins.
 * @param {Forecasts | null | undefined} prev
 * @param {Forecasts | null | undefined} next
 * @returns {Forecasts | null | undefined}
 */
export function mergeForecasts(prev, next) {
  if (!prev) return next
  if (!next) return prev
  return { ...next, ...prev }
}

/**
 * Leakage guard: true when the forecast (or its odds snapshot) predates the event's
 * start, false when it does not, null when the start time is unknown.
 * @param {{ commenceAt?: string | null, snapshotAt?: string | null, createdAt?: string | null } | null | undefined} f
 * @returns {boolean | null}
 */
export function isPreKickoff(f) {
  if (!f) return false
  const start = Date.parse(f.commenceAt ?? '')
  if (!Number.isFinite(start)) return null
  const made = Date.parse(f.snapshotAt ?? f.createdAt ?? '')
  return Number.isFinite(made) && made < start
}
