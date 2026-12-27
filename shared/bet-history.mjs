// Reports over a person's tracked bets: highlights, periods, the running profit, and the record by
// size and category. Apart from slip.mjs (iteration 150) because the main script carries that file
// and only the Tracker and the server read these.
import { toCents, fromCents } from './money.mjs'
import { trackerSummary } from './slip.mjs'

/** @typedef {import('./slip.mjs').TrackedBet} TrackedBet */

/**
 * Win highlights for tracked bets: the biggest win by profit, the longest odds that
 * won, the best winning streak and the current run. Streaks follow the order placed
 * and count won / lost bets only (void and cashed-out bets are skipped).
 * @template {TrackedBet} B
 * @param {B[]} bets
 */
export function betHighlights(bets) {
  const won = bets.filter((b) => b.status === 'won')
  /** @param {B} b */
  const profitOf = (b) => (typeof b.profit === 'number' ? b.profit : NaN)
  /** @param {B} b */
  const oddsOf = (b) => (typeof b.summary?.combinedOdds === 'number' ? b.summary.combinedOdds : NaN)
  const biggestWin = won.filter((b) => Number.isFinite(profitOf(b))).reduce((/** @type {B | null} */ m, b) => (!m || profitOf(b) > profitOf(m) ? b : m), null)
  const longestOdds = won.filter((b) => Number.isFinite(oddsOf(b))).reduce((/** @type {B | null} */ m, b) => (!m || oddsOf(b) > oddsOf(m) ? b : m), null)
  const decided = bets.filter((b) => b.status === 'won' || b.status === 'lost')
    .sort((a, b) => String(a.placedAt).localeCompare(String(b.placedAt)))
  let best = 0
  let run = 0
  for (const b of decided) {
    run = b.status === 'won' ? run + 1 : 0
    best = Math.max(best, run)
  }
  /** @type {{ status: string, length: number } | null} */
  let current = null
  for (let i = decided.length - 1; i >= 0; i--) {
    if (!current) current = { status: decided[i].status, length: 1 }
    else if (decided[i].status === current.status) current.length++
    else break
  }
  return { biggestWin, longestOdds, bestStreak: best, current }
}

/** Tracker reporting periods: days back from now (null = all time). */
export const BET_PERIODS = [
  { key: 'all', label: 'All time', days: null },
  { key: '7', label: '7 days', days: 7 },
  { key: '30', label: '30 days', days: 30 },
  { key: '90', label: '90 days', days: 90 },
]

/**
 * Bets placed within the last `days` days of `now` (all bets when days is null).
 * @template {{ placedAt?: string | null }} B
 * @param {B[]} bets @param {number | null | undefined} days
 */
export function betsInPeriod(bets, days, now = Date.now()) {
  if (days == null) return bets
  const from = now - days * 86400000
  return bets.filter((b) => { const t = Date.parse(b.placedAt ?? ''); return Number.isFinite(t) && t >= from && t <= now + 60000 })
}

/**
 * Running profit / loss over the user's settled bets that have a stake, in the
 * order they were placed. Returns [{ id, name, status, profit, cumulative }].
 * @param {TrackedBet[]} bets
 */
export function profitSeries(bets) {
  let total = 0 // cents
  return bets
    .filter((b) => ['won', 'lost', 'void', 'cashed'].includes(b.status) && typeof b.profit === 'number' && Number.isFinite(b.profit))
    .sort((a, b) => String(a.placedAt).localeCompare(String(b.placedAt)))
    .map((b) => {
      total += toCents(/** @type {number} */ (b.profit))
      return { id: b.id, name: b.name, status: b.status, profit: /** @type {number} */ (b.profit), cumulative: fromCents(total) }
    })
}

export const SIZE_BANDS = [
  { key: 'single', label: 'Singles', min: 1, max: 1 },
  { key: '2-4', label: '2–4 legs', min: 2, max: 4 },
  { key: '5-9', label: '5–9 legs', min: 5, max: 9 },
  { key: '10+', label: '10+ legs', min: 10, max: Infinity },
]

/**
 * Tracked bets grouped by number of legs, each band summarised like trackerSummary. Empty bands are left out.
 * @template {TrackedBet & { legs: unknown[] }} B
 * @param {B[]} bets
 */
export function summaryBySize(bets) {
  return SIZE_BANDS.flatMap((band) => {
    const inBand = bets.filter((b) => b.legs.length >= band.min && b.legs.length <= band.max)
    return inBand.length ? [{ ...band, ...trackerSummary(inBand) }] : []
  })
}

// ---------------------------------------------------------------------------
// Categories and outcome history (B11 API, B15 Tracker)

/** Size band by leg count: ≤ 3 low-leg, 4–6 medium, ≥ 7 high-variance. */
/** @param {number} n */
export const sizeCategory = (n) => (n <= 3 ? 'low-leg' : n <= 6 ? 'medium' : 'high-variance')

/**
 * Categories of an accumulator: its size band; `daily` when every leg is on one date;
 * `weekend` when every leg's date is a Saturday or Sunday (leg dates are calendar dates,
 * so no time-zone conversion is involved); and its origin (`custom` or `betpredict`).
 * @param {{ legs?: Array<{ date?: string | null }>, source?: string }} acca
 */
export function accaCategories(acca) {
  const legs = acca.legs || []
  const out = [sizeCategory(legs.length)]
  const dates = [...new Set(legs.map((l) => l.date).filter(Boolean))]
  if (legs.length && dates.length === 1 && legs.every((l) => l.date)) out.push('daily')
  /** @param {string} d */
  const weekday = (d) => new Date(`${d}T12:00:00Z`).getUTCDay()
  if (legs.length && legs.every((l) => l.date && [0, 6].includes(weekday(l.date)))) out.push('weekend')
  out.push(acca.source === 'betpredict' ? 'betpredict' : 'custom')
  return out
}

/** @type {Record<string, string>} */
export const CATEGORY_LABELS = {
  'low-leg': 'Low-leg (1–3)', medium: 'Medium (4–6)', 'high-variance': 'High-variance (7+)',
  daily: 'Daily (one date)', weekend: 'Weekend', custom: 'Your own', betpredict: 'From BetPredict',
}

/**
 * Outcome history of accumulators by status and by category (TRK-03). `items`:
 * [{ status, categories }]. Win rate = won ÷ (won + lost); void, cashed and pending are
 * counted separately and never in the rate.
 * @param {Array<{ status: string, categories?: string[] }>} items
 */
export function outcomeHistory(items) {
  /** @typedef {{ total: number, won: number, lost: number, void: number, cashed: number, pending: number }} Tally */
  /** @returns {Tally} */
  const empty = () => ({ total: 0, won: 0, lost: 0, void: 0, cashed: 0, pending: 0 })
  /** @param {Tally} o @param {string} st */
  const add = (o, st) => { o.total++; if (st in o) o[/** @type {keyof Tally} */ (st)]++ }
  /** @param {Tally} o */
  const rate = (o) => ({ ...o, settled: o.won + o.lost, winRate: o.won + o.lost ? Math.round((o.won / (o.won + o.lost)) * 1000) / 10 : null })
  const all = empty()
  /** @type {Record<string, Tally>} */
  const by = {}
  for (const it of items) {
    add(all, it.status)
    for (const c of it.categories ?? []) add((by[c] ??= empty()), it.status)
  }
  const order = Object.keys(CATEGORY_LABELS)
  return {
    overall: rate(all),
    byCategory: Object.entries(by).sort(([a], [b]) => order.indexOf(a) - order.indexOf(b)).map(([key, o]) => ({ key, label: CATEGORY_LABELS[key] ?? key, ...rate(o) })),
  }
}
