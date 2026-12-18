// Derivations over the stats payload. Sample sizes always travel with percentages.
import { wilson, SMALL_SAMPLE } from '../../shared/metrics.mjs'

/**
 * @typedef {{ won?: number, lost?: number, ci?: [number, number] | null }} RateRow a tally with won / lost counts
 * @typedef {{ date: string, won?: number, lost?: number }} DayTally
 */

/**
 * Rolling hit rate over `window` days, from per-day won/lost counts (oldest first).
 * @param {DayTally[]} [daily] @param {number} [window]
 */
export function rollingAccuracy(daily = [], window = 7) {
  return daily.map((d, i) => {
    const span = daily.slice(Math.max(0, i - window + 1), i + 1)
    const won = span.reduce((a, x) => a + (x.won || 0), 0)
    const lost = span.reduce((a, x) => a + (x.lost || 0), 0)
    const n = won + lost
    return { date: d.date, won, lost, settled: n, n, accuracy: n ? Math.round((won / n) * 1000) / 10 : null, ci: n ? wilson(won, n) : null }
  })
}

/**
 * Turn a { key: {won,lost,void,settled,accuracy} } map into sorted rows.
 * @template {{ settled?: number }} V
 * @param {Record<string, V>} [obj] @param {(key: string) => string} [labelOf]
 */
export function toRows(obj = {}, labelOf = (k) => k) {
  return Object.entries(obj)
    .map(([key, v]) => ({ key, label: labelOf(key), ...v }))
    .sort((a, b) => (b.settled || 0) - (a.settled || 0) || String(a.label).localeCompare(String(b.label)))
}

/** Rows below this many settled picks are flagged as a small sample (shared with the server). */
export { SMALL_SAMPLE }

/**
 * The sample size beside a percentage (TRK-02): "n = 12 · small sample" for 1..SMALL_SAMPLE−1;
 * "n = 0" alone when nothing is settled (there is no rate to flag).
 */
export const nText = (/** @type {number | null | undefined} */ n) => `n = ${n ?? 0}${n != null && n > 0 && n < SMALL_SAMPLE ? ' · small sample' : ''}`

/**
 * The 95 % interval of a rate row as whole percentages, e.g. [46, 72]. Uses the row's own
 * `ci` when the server sent one (older snapshots did not), else computes Wilson from won/lost.
 * @param {RateRow | null | undefined} row
 */
export function ciPct(row) {
  if (!row) return null
  const n = (row.won || 0) + (row.lost || 0)
  const ci = row.ci ?? (n ? wilson(row.won || 0, n) : null)
  return ci ? [Math.round(ci[0] * 100), Math.round(ci[1] * 100)] : null
}

/** "95 % CI 46–72 %" for a rate row, or '' without graded picks. */
export const ciText = (/** @type {RateRow | null | undefined} */ row) => {
  const c = ciPct(row)
  return c ? `95% CI ${c[0]}–${c[1]}%` : ''
}

/**
 * Most recently settled matches across the given enriched matches.
 * @template {{ result?: { settledAt?: string | null } | null }} M
 * @param {M[]} matches @param {number} [limit]
 */
export function recentlySettled(matches, limit = 8) {
  const at = (/** @type {M} */ m) => m.result?.settledAt ?? ''
  return matches
    .filter((m) => at(m))
    .sort((a, b) => at(b).localeCompare(at(a)))
    .slice(0, limit)
}

/** "31 days", or the days that hold graded picks when there are fewer ("5 days"; 2026-12-15). */
/** @param {{ windowDays?: number, settledDays?: number | null } | null | undefined} stats */
export function windowText(stats) {
  const w = stats?.windowDays ?? 31
  const n = stats?.settledDays
  const d = n != null && n < w ? n : w
  return `${d} ${d === 1 ? 'day' : 'days'}`
}
