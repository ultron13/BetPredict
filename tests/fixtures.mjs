// Shared test builders. Small, explicit data so every expectation is traceable.

// Model tips stand in for a fitted model (`modelVersion: 'test'`); pass
// `{ modelVersion: undefined }` for a tip of the retired seeded placeholder.
export const tip = (source, market, pick, extra = {}) => ({
  source, market, pick, odds: null, oddsKind: null, confidence: null,
  ...(source === 'model' ? { modelVersion: 'test' } : {}),
  ...extra,
})

/**
 * Fields the code under test adds to a match or a slate after it is built, so a test can set them
 * and read them back with the app's own types.
 * @typedef {{ result?: import('../scripts/lib/settlement.mjs').MatchResult | null,
 *   closing?: import('../shared/closing.mjs').Closing | null, formerIds?: string[] }} MatchLater
 * @typedef {{ accumulators?: import('../scripts/lib/slate.mjs').SlTicket[], accumulatorsMeta?: { [k: string]: unknown },
 *   mixed?: import('../scripts/lib/slate.mjs').SlSlate['mixed'], ingest?: { tipsBySource?: Record<string, number>, providers?: Record<string, { status?: string, error?: string, [k: string]: unknown }>, [k: string]: unknown } }} SlateLater
 */

/** @param {object} [overrides] @returns {ReturnType<typeof matchShape> & MatchLater} */
export function match(overrides = {}) {
  return /** @type {ReturnType<typeof matchShape> & MatchLater} */ ({ ...matchShape(), ...overrides })
}

function matchShape() {
  return {
    id: 'arsenal-vs-chelsea',
    sport: 'football',
    league: null,
    home: 'Arsenal',
    away: 'Chelsea',
    kickoff: '15:00',
    link: 'https://www.bettingexpert.com/football/arsenal-vs-chelsea',
    probs: { home: 0.5, draw: 0.25, away: 0.25 },
    probsSource: 'model',
    // Stands in for a fitted model (A4/A7). Tips without `modelVersion` are the retired
    // seeded placeholder (see shared/predictions.mjs); tests of that use their own data.
    modelVersion: 'test',
    hasExpert: false,
    tips: [
      tip('model', 'Match Result', 'Arsenal to win', { odds: 1.9, oddsKind: 'model-fair', confidence: 4, modelVersion: 'test' }),
      tip('model', 'Total Goals', 'Over 2.5', { odds: 1.8, oddsKind: 'model-fair', confidence: 3, modelVersion: 'test' }),
    ],
  }
}

/**
 * A slate holding `sports` (by default one football match). Tests pass their own sports and extra
 * fields; the type is the default shape plus the fields added later (SlateLater).
 * @param {string} [date] @param {Array<object> | null} [sports] @param {object} [extra]
 * @returns {ReturnType<typeof slateShape> & SlateLater}
 */
export function slate(date = '2026-12-01', sports = null, extra = {}) {
  return /** @type {ReturnType<typeof slateShape> & SlateLater} */ ({ ...slateShape(date), ...(sports ? { sports } : {}), ...extra })
}

/** @param {string} date */
function slateShape(date) {
  return {
    schemaVersion: 2,
    generatedAt: `${date}T06:00:00.000Z`,
    slateDate: date,
    totals: { sports: 1, matches: 1, tips: 2 },
    sources: {
      model: { name: 'BetPredict Model', short: 'AI', color: '#7c5cff', url: '' },
      sm: { name: 'SportsMole', short: 'SM', color: '#e8462a', url: 'https://www.sportsmole.co.uk' },
      sk: { name: 'Sportskeeda', short: 'SK', color: '#13a05a', url: 'https://www.sportskeeda.com' },
      oddsapi: { name: 'The Odds API', short: 'OA', color: '#0aa6ff', url: 'https://the-odds-api.com' },
      bettingexpert: { name: 'bettingexpert', short: 'BE', color: '#00c389', url: 'https://www.bettingexpert.com' },
    },
    sports: [{ key: 'football', name: 'Football', icon: '⚽', count: 1, matches: [match()] }],
  }
}

/** A deep copy so tests can mutate freely. */
export const clone = (v) => JSON.parse(JSON.stringify(v))

/**
 * Test data with only the fields the code under test reads, typed as whatever the call it is
 * passed to expects. For deliberately partial inputs; complete data needs no wrapper.
 * @template T
 * @param {unknown} value
 * @returns {T}
 */
export const partial = (value) => /** @type {T} */ (value)
