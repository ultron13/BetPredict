// B-01 (ralph/hardening): money figures in exact decimal arithmetic. Floating point gave
// Math.round(1.005 * 100) / 100 === 1 and drifting sums; the app shows users their returns,
// profit and ROI from these figures.
import { describe, it, expect } from 'vitest'
import { toUnits, decimals, toCents, fromCents, payoutCents, sumMoney, subMoney, normalizeMoney } from '../../shared/money.mjs'
import { slipSummary, settleSlip, settleTracked, trackerSummary, sanitizeSlip } from '../../shared/slip.mjs'
import { profitSeries } from '../../shared/bet-history.mjs'

const leg = (odds, i = 0) => ({ date: '2026-12-09', sport: 'football', matchId: `m${i}`, market: 'Match Result', pick: 'H', home: 'H', away: 'A', odds })

describe('B-01 shared/money.mjs', () => {
  it('B-01-1 reads a number as the decimal it was written as', () => {
    expect(toUnits(1.005, 3)).toBe(1005n)
    expect(toUnits(0.1, 2)).toBe(10n)
    expect(toUnits(1e-7, 7)).toBe(1n)
    expect(toUnits(1e21, 0)).toBe(10n ** 21n)
    expect(decimals(1.005)).toBe(3)
    expect(decimals(12)).toBe(0)
    expect(decimals(2.5e-7)).toBe(8)
    expect(() => toUnits(1.005, 2)).toThrow(/more than 2 decimal/)
    expect(() => toUnits(Number.NaN, 2)).toThrow()
  })

  it('B-01-2 rounds to cents half away from zero, exactly', () => {
    expect(toCents(1.005)).toBe(101) // floating point gave 100
    expect(toCents(1.015)).toBe(102)
    expect(toCents(2.675)).toBe(268) // floating point gave 267
    expect(toCents(-1.005)).toBe(-101)
    expect(toCents(0)).toBe(0)
    expect(fromCents(101)).toBe(1.01)
    expect(normalizeMoney(10.125)).toBe(10.13)
  })

  it('B-01-3 sums and differences do not drift', () => {
    expect(sumMoney(Array(1000).fill(0.1))).toBe(100)
    expect(Array(1000).fill(0.1).reduce((a, b) => a + b, 0)).not.toBe(100) // the float sum does
    expect(sumMoney([0.1, 0.2])).toBe(0.3)
    expect(subMoney(0.3, 0.1)).toBe(0.2)
  })

  it('B-01-4 payouts: stake × prices, voids at 1.00, half results, extreme odds, rounding once at the end', () => {
    expect(payoutCents(10, [['won', 1.5], ['won', 2.1]])).toBe(3150)
    expect(payoutCents(10, [['won', 1.5], ['void', 2.1]])).toBe(1500)
    expect(payoutCents(10, [['half-won', 2]])).toBe(1500) // half at 2.00, half refunded
    expect(payoutCents(10, [['half-lost', 2]])).toBe(500)
    expect(payoutCents(10, [['lost', 2]])).toBe(0)
    expect(payoutCents(1.01, [['won', 1.005]])).toBe(102) // 1.01505 → 1.02
    expect(payoutCents(0.01, [['won', 1.01]])).toBe(1)
    // 30 legs at 1000.00: exact, rounded once.
    expect(payoutCents(1, Array(30).fill(['won', 1000]))).toBe(Number(10n ** 92n))
    expect(payoutCents(3, [['won', 1.335], ['won', 1.335]])).toBe(535) // 5.346675 → 5.35
    expect(() => payoutCents(10, [['won', 0]])).toThrow(/odds/)
    expect(() => payoutCents(10, [['won', -2]])).toThrow(/odds/)
    expect(() => payoutCents(-1, [['won', 2]])).toThrow(/stake/)
  })
})

describe('B-01 slip money figures use it', () => {
  it('B-01-5 slipSummary returns and profit are exact', () => {
    const s = slipSummary({ legs: [leg(1.335, 1), leg(1.335, 2)], stake: 3 })
    expect(s.returns).toBe(5.35) // 3 × 1.782225 = 5.346675 → 5.35
    expect(s.profit).toBe(2.35)
    expect(slipSummary({ legs: [leg(1.015, 1)], stake: 1 }).returns).toBe(1.02) // floating point: 1.01
  })

  it('B-01-6 settlement and cash-out are exact; void legs count at 1.00', () => {
    const slip = { legs: [leg(1.335, 1), leg(1.335, 2), leg(5, 3)], stake: 3 }
    expect(settleSlip(slip, ['won', 'won', 'void'])).toEqual({ status: 'won', returns: 5.35, profit: 2.35 })
    expect(settleSlip(slip, ['won', 'lost', 'won'])).toEqual({ status: 'lost', returns: 0, profit: -3 })
    expect(settleTracked({ ...slip, stake: 0.3, cashOut: 0.1 }, ['pending', 'pending', 'pending'])).toEqual({ status: 'cashed', returns: 0.1, profit: -0.2 })
  })

  it('B-01-7 tracker totals and the running P/L do not drift', () => {
    const bets = Array.from({ length: 10 }, (_, i) => ({ id: `b${i}`, status: 'lost', stake: 0.1, returns: 0, profit: -0.1, placedAt: `2026-12-0${i % 9 + 1}` }))
    const t = trackerSummary(bets)
    expect(t.staked).toBe(1)
    expect(t.profit).toBe(-1)
    expect(t.roi).toBe(-100)
    expect(profitSeries(bets).at(-1).cumulative).toBe(-1)
  })

  it('B-01-8 a stored stake is normalised to cents', () => {
    expect(sanitizeSlip({ legs: [], stake: 10.125 }).stake).toBe(10.13)
    expect(sanitizeSlip({ legs: [], stake: 0.004 }).stake).toBeNull() // rounds to 0: not a stake
    expect(sanitizeSlip({ legs: [], stake: -5 }).stake).toBeNull()
  })

  it('B-01-9 a stored cash-out is normalised to cents', async () => {
    const { createDb, memoryKv } = await import('../../scripts/lib/db.mjs')
    const db = createDb(memoryKv(), { log: { warn: () => {} } })
    const u = await db.createUser({ email: 'm@example.com', passwordHash: 'scrypt$test' })
    const a = await db.saveAccumulator(u.id, { name: 'x', legs: [], stake: 10, cashOut: 4.005 })
    expect(a.cashOut).toBe(4.01)
  })
})
