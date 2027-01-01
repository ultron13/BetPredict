// Derivations over the stats payload. Sample sizes always travel with percentages.
import { wilson95 as wilson, SMALL_SAMPLE } from '../../shared/wilson.mjs'
import { fmtPct } from './format.js'

/**
 * @typedef {{ won?: number, lost?: number, settled?: number, accuracy?: number | null, ci?: [number, number] | null,
 *   priced?: { n: number, won: number, implied: number } }} RateRow a tally with won / lost counts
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
 * @returns {[number, number] | null}
 */
export function ciPct(row) {
  if (!row) return null
  const n = (row.won || 0) + (row.lost || 0)
  const ci = row.ci ?? (n ? wilson(row.won || 0, n) : null)
  return ci ? [Math.round(ci[0] * 100), Math.round(ci[1] * 100)] : null
}

// How a hit rate is shown, everywhere (iteration 90; the Overview led with "83.3%" from 6 picks).
// Of the picks won or lost: some rows' `settled` also counts void picks, which are neither (iteration 167).
const rateN = (/** @type {RateRow} */ r) => (r.won != null && r.lost != null ? r.won + r.lost : r.settled ?? 0)
const isSmall = (/** @type {RateRow | null | undefined} */ r) => !r || rateN(r) < SMALL_SAMPLE

/** The rate as a percentage: whole under 100 picks, where a decimal claims more than they show. */
export const ratePct = (/** @type {RateRow | null | undefined} */ row) => {
  const n = row ? rateN(row) : 0
  if (!row || !n) return '—'
  const exact = row.won != null && row.lost != null ? (row.won / n) * 100 : row.accuracy
  return exact == null ? '—' : fmtPct(n < 100 ? Math.round(exact) : Math.round(exact * 10) / 10)
}

/** A headline figure: "5 of 6" on a small sample, else the percentage. */
export const rateValue = (/** @type {RateRow | null | undefined} */ row) => (row && rateN(row) && isSmall(row) && row.won != null ? `${row.won} of ${rateN(row)}` : ratePct(row))

/** The highlighted tile only for a rate with enough picks behind it. */
export const rateTone = (/** @type {RateRow | null | undefined} */ row) => (isSmall(row) ? undefined : 'lead')

/**
 * One tally of several sources' records (a provider row can stand for more than one source), or null.
 * @param {Array<RateRow | null | undefined>} rows @returns {RateRow | null}
 */
export function sumRates(rows) {
  const some = rows.filter((r) => r != null)
  if (!some.length) return null
  const add = (/** @type {(r: RateRow) => number | undefined} */ of) => some.reduce((a, r) => a + (of(r) ?? 0), 0)
  const won = add((r) => r.won)
  const lost = add((r) => r.lost)
  return { won, lost, settled: won + lost, priced: { n: add((r) => r.priced?.n), won: add((r) => r.priced?.won), implied: add((r) => r.priced?.implied) } }
}

/** What the prices of the same picks implied: "Priced picks: 4 of 5 won, odds implied 61%"; '' without prices. */
export const pricedText = (/** @type {RateRow | null | undefined} */ row) => {
  const p = row?.priced
  return p?.n ? `Priced picks: ${p.won} of ${p.n} won, odds implied ${Math.round((p.implied / p.n) * 100)}%` : ''
}

/** "46–72%": how every range of rates is written (AN-3). Signed ones (yield, EV) keep "to". */
export const pctRange = (/** @type {number} */ lo, /** @type {number} */ hi, digits = 0) => `${lo.toFixed(digits)}–${hi.toFixed(digits)}%`

/** "95 % CI 46–72 %" for a rate row, or '' without graded picks. */
export const ciText = (/** @type {RateRow | null | undefined} */ row) => {
  const c = ciPct(row)
  return c ? `95% CI ${pctRange(...c)}` : ''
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
