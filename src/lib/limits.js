// Staying in control (B-11, 2026-12-18): an optional weekly stake budget and a self-chosen
// cool-off. BetPredict places no bets, so both are advisory: the budget compares the stakes of
// bets the user tracked with the limit they set, and a cool-off hides tips for a while.

export const DAY_MS = 24 * 60 * 60 * 1000
export const WEEK_MS = 7 * DAY_MS
export const MAX_BUDGET = 1_000_000

export const COOL_OFF_OPTIONS = [
  { key: '24h', label: '24 hours', ms: DAY_MS },
  { key: '7d', label: '7 days', ms: 7 * DAY_MS },
  { key: '30d', label: '30 days', ms: 30 * DAY_MS },
]

/** A budget as stored: a positive amount and a currency code (may be ''). Null when unusable. */
export function cleanBudget(b) {
  const amount = Number(b?.amount)
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_BUDGET) return null
  return { amount: Math.round(amount * 100) / 100, currency: typeof b?.currency === 'string' ? b.currency.slice(0, 8) : '' }
}

/**
 * Stakes of the bets placed in the last 7 days, in the budget's currency (a bet without a
 * currency counts in any budget). Cashed-out and void bets still count: the money was staked.
 */
export function weekStaked(bets, currency = '', now = Date.now()) {
  let total = 0
  let count = 0
  for (const b of bets ?? []) {
    const t = Date.parse(b?.placedAt ?? '')
    if (!Number.isFinite(t) || now - t > WEEK_MS || t > now + 60_000) continue
    if (!(Number(b.stake) > 0)) continue
    if (currency && b.currency && b.currency !== currency) continue
    total += Number(b.stake)
    count++
  }
  return { total: Math.round(total * 100) / 100, count }
}

/** Where the week stands against the budget: 'ok', 'near' (80 % or more) or 'over'. */
export function budgetState(budget, staked) {
  const b = cleanBudget(budget)
  if (!b) return null
  const share = staked / b.amount
  return { ...b, staked, left: Math.max(0, Math.round((b.amount - staked) * 100) / 100), share, level: share > 1 ? 'over' : share >= 0.8 ? 'near' : 'ok' }
}

/** The cool-off's end as a timestamp when it is still running, else null. */
export function coolOffEnd(until, now = Date.now()) {
  const t = Date.parse(until ?? '')
  return Number.isFinite(t) && t > now ? t : null
}

/** "2 days 3 h", "5 h 10 min", "12 min" until `end`. */
export function fmtRemaining(end, now = Date.now()) {
  const m = Math.max(1, Math.ceil((end - now) / 60_000))
  const d = Math.floor(m / 1440)
  const h = Math.floor((m % 1440) / 60)
  const min = m % 60
  if (d) return `${d} ${d === 1 ? 'day' : 'days'}${h ? ` ${h} h` : ''}`
  if (h) return `${h} h${min ? ` ${min} min` : ''}`
  return `${min} min`
}

/** Pages that stay open during a cool-off: the user's own records and support. */
export const COOL_OFF_OPEN = ['/tracker', '/responsible-gambling', '/health']
