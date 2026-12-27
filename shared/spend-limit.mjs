// A person's own monthly limit on what they stake (iteration 155, PRODUCT_FEATURES 9): a figure they
// choose, set beside the stakes in their bet tracker. It blocks nothing: BetPredict takes no bets
// and knows only what they track. Shown as staked against limit, never as an amount "left", which
// could read as money to spend.
import { toCents, fromCents } from './money.mjs'
import { CURRENCIES } from './slip.mjs'

/** @typedef {{ amount: number, currency: string, setAt: string, reviewedAt: string }} SpendLimit */

/** Above the largest single stake: a month in naira or shillings runs into millions. */
export const MAX_LIMIT = 1_000_000_000
/** Days after which the tracker asks whether the limit still suits. */
export const REVIEW_DAYS = 30

/** @param {unknown} a @returns {a is number} */
export const isValidLimit = (a) => typeof a === 'number' && Number.isFinite(a) && a > 0 && a <= MAX_LIMIT && fromCents(toCents(a)) > 0
/** @param {unknown} c @returns {c is string} */
export const isCurrency = (c) => typeof c === 'string' && CURRENCIES.includes(c)

/**
 * A new limit, or null when the amount or currency is not usable.
 * @param {unknown} amount @param {unknown} currency @param {string} [at]
 * @returns {SpendLimit | null}
 */
export const makeLimit = (amount, currency, at = new Date().toISOString()) =>
  (isValidLimit(amount) && isCurrency(currency) ? { amount: fromCents(toCents(amount)), currency, setAt: at, reviewedAt: at } : null)

/** A stored limit, checked; null when it is not one. @param {unknown} raw @returns {SpendLimit | null} */
export function readLimit(raw) {
  if (!raw || typeof raw !== 'object') return null
  const { amount, currency, setAt, reviewedAt } = /** @type {Record<string, unknown>} */ (raw)
  if (!isValidLimit(amount) || !isCurrency(currency) || typeof setAt !== 'string' || !Number.isFinite(Date.parse(setAt))) return null
  return { amount, currency, setAt, reviewedAt: typeof reviewedAt === 'string' && Number.isFinite(Date.parse(reviewedAt)) ? reviewedAt : setAt }
}

/**
 * What was staked this calendar month (the reader's own clock) in the limit's currency, whatever
 * became of the bets, and how many of the month's bets that sum leaves out.
 * @param {{ placedAt?: string | null, stake?: number | null, currency?: string | null }[]} bets
 * @param {Pick<SpendLimit, 'currency'>} limit
 */
export function monthStaked(bets, limit, now = new Date()) {
  let cents = 0, counted = 0, noStake = 0, otherCurrency = 0
  for (const b of bets) {
    const at = new Date(b.placedAt ?? NaN)
    if (at.getFullYear() !== now.getFullYear() || at.getMonth() !== now.getMonth()) continue
    if (typeof b.stake !== 'number' || !Number.isFinite(b.stake)) noStake++
    else if ((b.currency ?? '') !== limit.currency) otherCurrency++
    else { cents += toCents(b.stake); counted++ }
  }
  return { staked: fromCents(cents), counted, noStake, otherCurrency }
}

/** @param {Pick<SpendLimit, 'reviewedAt'>} limit */
export const reviewDue = (limit, now = Date.now()) => now - Date.parse(limit.reviewedAt) >= REVIEW_DAYS * 86400000
