// What a slip may hold, checked and cleaned, and how its money reads. Apart from its odds, returns and grading
// (shared/slip.mjs, which also gives all of this), because every page needs this part (iteration 213).
import { normalizeMoney } from './money.mjs'
import { shownTier } from './accumulators.mjs'
import { rhoBounds } from './models/score-matrix.mjs'

/** @typedef {import('./slip.mjs').SlipLeg} SlipLeg */
/** @typedef {import('./slip.mjs').GoalRates} GoalRates */

export const MAX_LEGS = 30
export const MAX_STAKE = 1_000_000
export const MIN_ODDS = 1.01
export const MAX_ODDS = 1000
/**
 * A typed decimal: "1.85" or "1,85" (a comma is the decimal mark in South Africa and much of
 * Europe). Anything else is not a number: null. That includes "1,000": a comma before exactly
 * three digits may be a thousands separator, and reading it as 1 (or as 1000) could be 1000×
 * off, so the user is asked to type it plainly.
 * @param {unknown} text
 */
export function parseDecimal(text) {
  const t = String(text ?? '').trim()
  if (!/^\d+([.,]\d+)?$/.test(t) || /^\d+,\d{3}$/.test(t)) return null
  return Number(t.replace(',', '.'))
}

export const CURRENCIES = ['', 'R', '£', '$', '€', '₦', 'KSh']
/** @param {unknown} o @returns {o is number} */
export const isValidOdds = (o) => typeof o === 'number' && Number.isFinite(o) && o >= MIN_ODDS && o <= MAX_ODDS
/** One price for a whole bet: a long accumulator's goes far beyond one selection's. */
export const MAX_TOTAL_ODDS = 1_000_000
/** @param {unknown} o @returns {o is number} */
export const isValidTotalOdds = (o) => typeof o === 'number' && Number.isFinite(o) && o >= MIN_ODDS && o <= MAX_TOTAL_ODDS
/** @param {unknown} s @returns {s is number} */
export const isValidStake = (s) => typeof s === 'number' && Number.isFinite(s) && s > 0 && s <= MAX_STAKE

/** @param {{ date?: unknown, sport?: unknown, matchId?: unknown, market?: unknown, pick?: unknown }} s */
export const selectionKey = (s) => [s.date, s.sport, s.matchId, s.market, s.pick].join('|')
/** @param {{ date?: unknown, sport?: unknown, matchId?: unknown }} l */
export const matchKey = (l) => `${l.date}|${l.sport}|${l.matchId}`

/**
 * The match's market goal rates as a leg snapshot { lambda, mu, rho }, when the market
 * priced the totals (so the matrix is market evidence) and the rates are admissible.
 * @param {unknown} input
 * @returns {GoalRates | null}
 */
export function goalRates(input) {
  if (!input || typeof input !== 'object') return null
  const g = /** @type {{ lambda?: unknown, mu?: unknown, rho?: unknown, totalsAssumed?: unknown }} */ (input)
  if (g.totalsAssumed === true) return null
  const { lambda, mu } = g
  const rho = g.rho ?? 0
  if (typeof lambda !== 'number' || typeof mu !== 'number' || typeof rho !== 'number') return null
  if (![lambda, mu].every((x) => Number.isFinite(x) && x > 0 && x <= 10) || !Number.isFinite(rho)) return null
  const [lo, hi] = rhoBounds(lambda, mu)
  return rho >= lo && rho <= hi ? { lambda, mu, rho } : null
}

/** A leg's grades that no longer change. */
export const FINAL = new Set(['won', 'lost', 'void', 'half-won', 'half-lost'])

/**
 * Keep only final leg results ({ legKey: won | lost | void }) for legs still on the slip.
 * Results are stored on a tracked bet so it stays graded after its slates age out.
 * @param {unknown} results @param {SlipLeg[] | null | undefined} legs
 * @returns {Record<string, string>}
 */
export function cleanResults(results, legs) {
  if (!results || typeof results !== 'object' || Array.isArray(results)) return {}
  const keys = new Set((legs || []).map((l) => l.key))
  return Object.fromEntries(Object.entries(results).filter(([k, v]) => keys.has(k) && FINAL.has(v)))
}

/** Money with thousands separators and 2 dp: fmtMoney(2700, 'R') → "R2,700.00"; "—" when not a number. */
/** @param {unknown} n @param {string} [currency] */
export const fmtMoney = (n, currency = '') => (typeof n === 'number' && Number.isFinite(n) ? `${currency}${n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—')

/**
 * Clean a slip received from a browser or storage: known fields only, bounded
 * strings and numbers. Unknown legs are kept (they belong to the user) but cannot
 * gain fields the server did not set. A selection is kept once, its first time; a bet already placed
 * (`placedAt`) stays as it was recorded.
 * @param {unknown} input
 */
export function sanitizeSlip(input) {
  const raw = /** @type {{ legs?: unknown, stake?: unknown, currency?: unknown, totalOdds?: unknown, placedAt?: unknown } | null | undefined} */ (input && typeof input === 'object' ? input : null)
  /** @param {unknown} v @param {number} [n] */
  const str = (v, n = 120) => (typeof v === 'string' ? v.slice(0, n) : null)
  /** @param {unknown} v */
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  /** @param {unknown} v @param {string[]} allowed */
  const oneOf = (v, allowed) => (typeof v === 'string' && allowed.includes(v) ? v : null)
  const legs = (Array.isArray(raw?.legs) ? raw.legs : []).slice(0, MAX_LEGS).flatMap((/** @type {unknown} */ input) => {
    if (!input || typeof input !== 'object') return []
    const l = /** @type {Record<string, unknown>} */ (input)
    if (!str(l.matchId) || !str(l.market) || !str(l.pick)) return []
    const prob = num(l.prob)
    const backers = Array.isArray(l.backers) ? l.backers.filter((b) => typeof b === 'string').slice(0, 10).map((b) => b.slice(0, 40)) : []
    const leg = {
      date: str(l.date, 10), sport: str(l.sport, 40), matchId: str(l.matchId, 200), home: str(l.home), away: str(l.away),
      kickoff: str(l.kickoff, 20), market: str(l.market, 60), pick: str(l.pick), group: str(l.group, 40),
      backers,
      tier: shownTier(oneOf(l.tier, ['agree', 'expert', 'model', 'market', 'derived', 'own']) ?? 'model', backers),
      prob: prob != null && prob > 0 && prob < 1 ? prob : null,
      probFrom: oneOf(l.probFrom, ['market', 'model', 'market-goals', 'season']),
      odds: isValidOdds(l.odds) ? l.odds : null,
      oddsKind: oneOf(l.oddsKind, ['bookmaker', 'quoted', 'model-fair', 'estimate']),
      userOdds: isValidOdds(l.userOdds) ? l.userOdds : null,
    }
    /** @type {{ kickoffUtc?: string, goals?: GoalRates }} */
    const extra = {}
    const ko = str(l.kickoffUtc, 30)
    if (ko && typeof l.kickoffUtc === 'string' && Number.isFinite(Date.parse(l.kickoffUtc))) extra.kickoffUtc = l.kickoffUtc
    const goals = goalRates(l.goals)
    if (goals) extra.goals = goals
    const full = { ...leg, ...extra }
    return [{ ...full, key: selectionKey(full) }]
  }).filter((l, i, all) => raw?.placedAt || all.findIndex((x) => x.key === l.key) === i)
  return {
    legs,
    // Stored in whole cents (B-01): 10.125 → 10.13; an amount that rounds to 0 is no stake.
    stake: isValidStake(raw?.stake) && isValidStake(normalizeMoney(raw.stake)) ? normalizeMoney(raw.stake) : null,
    currency: oneOf(raw?.currency, CURRENCIES) ?? '',
    .../** @type {{ totalOdds?: number | null }} */ (legs.length && isValidTotalOdds(raw?.totalOdds) ? { totalOdds: raw.totalOdds } : {}),
  }
}

/** A cash-out amount (gross, what the bookmaker paid): a finite amount ≥ 0, 2 dp. @param {unknown} v @returns {v is number} */
export function isValidCashOut(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e9
}
