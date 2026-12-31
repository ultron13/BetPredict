// The closing line (Phase 3): the last bookmaker snapshot taken before kick-off, kept on each
// match as `closing`, and closing-line value (CLV) for the picks priced against it.
//
// Every fetch replaces a match's `market` and `probs` with the latest odds; `forecasts.market`
// keeps the first snapshot. `closing` keeps the latest one whose snapshot time is before the
// stated kick-off, so odds seen once a match is under way never count as its close.
//
// CLV of a priced pick = price taken × closing probability of the picked outcome − 1, for
// result picks (home / draw / away) and for over/under picks on the closing totals line (the
// same line only: Over 2.5 is not priced from a 3.5 line). That is
// the expected value of that price at the margin-free closing consensus. Above zero, the pick
// was taken at a better price than the market settled on; across many picks that is the usual
// sign of an edge, but it is still a past figure and predicts no single result.
import { pickOutcome, unsettleable } from './predictions.mjs'
import { isValidOdds } from './slip.mjs'
import { isPreKickoff } from './forecasts.mjs'

/**
 * @typedef {'home' | 'draw' | 'away'} Side
 * @typedef {{ line: number, probs: { over: number, under: number } }} ClosingTotals
 * @typedef {{ probs: Partial<Record<Side, number>>, best?: Partial<Record<Side, { price: number, book: string }>>,
 *   totals?: ClosingTotals, snapshotAt: string, commenceAt: string }} Closing
 * @typedef {{ home?: string | null, away?: string | null, probs?: Record<string, unknown> | null,
 *   probsSource?: string | null, market?: Record<string, unknown> | null, totals?: unknown,
 *   closing?: Closing | null }} ClosingMatch
 * @typedef {import('./predictions.mjs').Tip} Tip
 */

/** Prices a bettor could actually have taken (as in the backtest). */
const REAL_PRICE = new Set(['bookmaker', 'quoted'])
const SIDES = /** @type {const} */ (['home', 'draw', 'away'])

/** @param {unknown} p @returns {p is number} */
const isProb = (p) => typeof p === 'number' && Number.isFinite(p) && p > 0 && p < 1
/** @param {unknown} s @returns {number} */
const time = (s) => (typeof s === 'string' ? Date.parse(s) : NaN)

/**
 * The match's current market snapshot as a closing candidate: only market probabilities with
 * a snapshot time before the stated kick-off. Null otherwise (no odds, model probabilities,
 * no kick-off, or odds taken once the match had started).
 * @param {ClosingMatch | null | undefined} match
 * @returns {Closing | null}
 */
export function closingOf(match) {
  if (!match || match.probsSource !== 'market' || !match.probs || !match.market) return null
  const { snapshotAt, commenceAt, best } = /** @type {{ snapshotAt?: unknown, commenceAt?: unknown, best?: unknown }} */ (match.market)
  const at = time(snapshotAt), start = time(commenceAt)
  if (!Number.isFinite(at) || !Number.isFinite(start) || at >= start) return null
  /** @type {Partial<Record<Side, number>>} */
  const probs = {}
  for (const s of SIDES) {
    const p = match.probs[s]
    if (isProb(p)) probs[s] = p
  }
  if (probs.home == null || probs.away == null) return null
  /** @type {Closing} */
  const out = { probs, snapshotAt: new Date(at).toISOString(), commenceAt: new Date(start).toISOString() }
  if (best && typeof best === 'object') {
    /** @type {Partial<Record<Side, { price: number, book: string }>>} */
    const b = {}
    for (const s of SIDES) {
      const o = /** @type {Record<string, { price?: unknown, book?: unknown } | undefined>} */ (best)[s]
      if (o && isValidOdds(o.price) && typeof o.book === 'string') b[s] = { price: Number(o.price), book: o.book }
    }
    if (Object.keys(b).length) out.best = b
  }
  const totals = totalsOf(match.totals)
  if (totals) out.totals = totals
  return out
}

/**
 * The match's totals market (odds-api.mjs: { line, probs: { over, under } }) as a closing
 * line; null when it is missing or not a usable pair of probabilities.
 * @param {unknown} t
 * @returns {ClosingTotals | null}
 */
function totalsOf(t) {
  if (!t || typeof t !== 'object') return null
  const { line, probs } = /** @type {{ line?: unknown, probs?: { over?: unknown, under?: unknown } | null }} */ (t)
  if (typeof line !== 'number' || !Number.isFinite(line) || line <= 0) return null
  const over = probs?.over, under = probs?.under
  return isProb(over) && isProb(under) ? { line, probs: { over, under } } : null
}

/**
 * An over/under pick on the match total: { side, line }, null for anything else (a team's own
 * total, both teams to score, a pick without a line). As settleTip reads them.
 * @param {Tip} tip
 * @returns {{ side: 'over' | 'under', line: number } | null}
 */
export function totalsPick(tip) {
  const m = String(tip.market ?? '').toLowerCase()
  if (!/total|goals|points|over\/under/.test(m) || /team goals|both teams/.test(m)) return null
  const p = String(tip.pick ?? '').toLowerCase()
  const n = p.match(/(\d+(?:\.\d+)?)/)
  const side = /\bover\b/.test(p) ? 'over' : /\bunder\b/.test(p) ? 'under' : null
  return n && side ? { side, line: Number(n[1]) } : null
}

/**
 * The later of two closing snapshots (either may be missing); a tie keeps the first.
 * @param {Closing | null | undefined} a @param {Closing | null | undefined} b
 * @returns {Closing | null}
 */
export function laterClosing(a, b) {
  const ta = time(a?.snapshotAt), tb = time(b?.snapshotAt)
  if (!Number.isFinite(tb)) return Number.isFinite(ta) ? /** @type {Closing} */ (a) : null
  if (!Number.isFinite(ta)) return /** @type {Closing} */ (b)
  return tb > ta ? /** @type {Closing} */ (b) : /** @type {Closing} */ (a)
}

/**
 * Bring every match's `closing` up to date with its current market snapshot. Returns how many
 * changed. A match whose snapshot is not a closing candidate keeps the one it has.
 * @param {{ sports?: Array<{ matches?: ClosingMatch[] }> } | null | undefined} slate
 */
export function stampClosing(slate) {
  let n = 0
  for (const sp of slate?.sports ?? []) {
    for (const m of sp.matches ?? []) {
      const c = laterClosing(m.closing, closingOf(m))
      if (c && c !== m.closing) { m.closing = c; n++ }
    }
  }
  return n
}

/**
 * Closing-line value of a priced pick, to 4 decimals; null when it has none (not a result or
 * over/under pick, no real price, no closing snapshot, a totals line other than the closing
 * one, or no closing probability for its outcome).
 * @param {Tip | null | undefined} tip
 * @param {ClosingMatch | null | undefined} match
 * @returns {number | null}
 */
export function closingValue(tip, match) {
  if (!tip || !match?.closing || !REAL_PRICE.has(String(tip.oddsKind)) || !isValidOdds(tip.odds)) return null
  if (unsettleable(tip, match.home, match.away)) return null // what the grader refuses has no value either
  const side = pickOutcome(tip, match.home, match.away)
  let p = side ? match.closing.probs?.[side] : undefined
  if (!side) {
    const t = totalsPick(tip), close = match.closing.totals
    p = t && close && t.line === close.line ? close.probs[t.side] : undefined
  }
  if (!isProb(p)) return null
  return Math.round((Number(tip.odds) * p - 1) * 1e4) / 1e4
}

/**
 * The market's chance of each result when we first saw this match's prices and when we last saw them
 * before kick-off (iteration 188). Both have the bookmakers' margin removed, so they compare like with
 * like. Null without a dated pair from before kick-off; `last` is null when there was only one reading.
 * @param {{ draws?: boolean, forecasts?: { market?: import('./forecasts.mjs').FrozenForecast } | null, closing?: Closing | null }} match
 * @returns {{ first: { at: string, probs: number[] }, last: { at: string, probs: number[] } | null, sides: Side[] } | null}
 */
export function marketMove(match) {
  const open = match.forecasts?.market
  const sides = /** @type {Side[]} */ (match.draws ? ['home', 'draw', 'away'] : ['home', 'away'])
  if (!open?.snapshotAt || isPreKickoff(open) !== true || open.probs?.length !== sides.length || !open.probs.every(isProb)) return null
  const first = { at: open.snapshotAt, probs: open.probs }
  const close = match.closing
  const raw = sides.map((k) => close?.probs?.[k])
  if (!close || !raw.every(isProb) || !(time(close.snapshotAt) > time(open.snapshotAt))) return { first, last: null, sides }
  const sum = raw.reduce((a, b) => a + b, 0)
  return { first, last: { at: close.snapshotAt, probs: raw.map((p) => p / sum) }, sides }
}
