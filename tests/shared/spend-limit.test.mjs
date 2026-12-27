// Iteration 155: the person's own monthly limit.
import { describe, it, expect } from 'vitest'
import { makeLimit, readLimit, monthStaked, reviewDue, MAX_LIMIT } from '../../shared/spend-limit.mjs'

const now = new Date(2026, 11, 15, 12)
const at = (/** @type {number} */ m, /** @type {number} */ d, h = 12) => new Date(2026, m, d, h).toISOString()

describe('a monthly limit', () => {
  it('takes only a usable amount and a known currency', () => {
    expect(makeLimit(500.456, 'R', at(11, 1))).toEqual({ amount: 500.46, currency: 'R', setAt: at(11, 1), reviewedAt: at(11, 1) })
    for (const a of [0, -5, NaN, Infinity, '500', null, MAX_LIMIT + 1, 0.001]) expect(makeLimit(a, 'R'), String(a)).toBeNull()
    for (const c of ['X', null, undefined, 1]) expect(makeLimit(5, c), String(c)).toBeNull()
  })
  it('reads a stored limit back, and refuses a damaged one', () => {
    const l = makeLimit(500, '', at(11, 1))
    expect(readLimit(JSON.parse(JSON.stringify(l)))).toEqual(l)
    expect(readLimit({ ...l, reviewedAt: 'x' })?.reviewedAt).toBe(at(11, 1))
    for (const raw of [null, 'x', [], {}, { ...l, amount: '5' }, { ...l, setAt: 'x' }]) expect(readLimit(raw)).toBeNull()
  })
  it('adds every stake of this calendar month, exactly, and counts what it leaves out', () => {
    const bets = [
      { placedAt: at(11, 1, 0), stake: 0.1, currency: 'R' }, { placedAt: at(11, 15), stake: 0.2, currency: 'R' },
      { placedAt: at(10, 30, 23), stake: 50, currency: 'R' }, { placedAt: new Date(2025, 11, 15).toISOString(), stake: 50, currency: 'R' },
      { placedAt: at(11, 3), stake: 9, currency: '£' }, { placedAt: at(11, 4), stake: null, currency: 'R' }, { placedAt: null, stake: 7, currency: 'R' },
    ]
    expect(monthStaked(bets, { currency: 'R' }, now)).toEqual({ staked: 0.3, counted: 2, noStake: 1, otherCurrency: 1 })
  })
  it('is looked at again after 30 days', () => {
    expect(reviewDue({ reviewedAt: new Date(now.getTime() - 29.9 * 86400000).toISOString() }, now.getTime())).toBe(false)
    expect(reviewDue({ reviewedAt: new Date(now.getTime() - 30 * 86400000).toISOString() }, now.getTime())).toBe(true)
  })
})
