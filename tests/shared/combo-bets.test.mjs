// Iteration 158: a combo in the bet tracker. Its selections are linked, so their prices are never
// multiplied: the bet has one price, the bookmaker's, or none.
import { describe, it, expect } from 'vitest'
import { buildCombos, comboSlipLegs } from '../../shared/match-combos.mjs'
import { gradeSlip, sanitizeSlip, settleSlip, slipSummary } from '../../shared/slip.mjs'
import { slipText } from '../../shared/selections.mjs'
import { accumulatorHistory } from '../../scripts/lib/stats.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { slate, match } from '../fixtures.mjs'

const D = '2026-12-04'
const rates = { lambda: 2.1, mu: 0.8, avgHome: 1.5, avgAway: 1.2, home: { games: 16, scored: 34, conceded: 12 }, away: { games: 16, scored: 14, conceded: 26 } }
const day = (/** @type {Array<string | null>} */ scores = [null, null]) => {
  const matches = [['Arsenal', 'Hull'], ['Chelsea', 'Leeds']].map(([home, away], i) => match({ id: `m${i}`, home, away, tips: [], kickoffUtc: `${D}T15:00:00.000Z`, stats: { competition: { name: 'Premier League' }, rates } }))
  const s = slate(D, [{ key: 'football', name: 'Football', matches }])
  s.combos = { builtAt: `${D}T00:10:00.000Z`, tickets: buildCombos(s, { now: new Date(`${D}T00:10:00Z`) }) }
  scores.forEach((score, i) => { if (score) Object.assign(matches[i], { result: { status: score === 'void' ? 'void' : 'won', ...(score === 'void' ? {} : { score }), tipResults: [] } }) })
  return s
}
const s0 = day()
const ticket = /** @type {NonNullable<typeof s0.combos>} */ (s0.combos).tickets[0]
const bet = (extra = {}) => sanitizeSlip({ legs: comboSlipLegs(ticket, D), stake: 100, ...extra })
const grades = (/** @type {Array<string | null>} */ scores) => gradeSlip(bet(), new Map([[D, day(scores)]])).grades

describe('a tracked combo', () => {
  it('keeps the ticket\'s joint chance and has no combined price until one is entered', () => {
    const sum = slipSummary(bet())
    expect(sum.chance).toBeCloseTo(ticket.combinedProb, 6)
    expect([sum.combinedOdds, sum.returns]).toEqual([null, null])
    expect(sum.warnings.find((w) => w.code === 'unpriced')?.text).toMatch(/one price together/)
  })
  it('uses the one price entered for the whole bet', () => {
    const b = bet({ totalOdds: 6.5 })
    const sum = slipSummary(b)
    expect([sum.combinedOdds, sum.returns, sum.profit]).toEqual([6.5, 650, 550])
    expect(sum.impliedChance).toBeCloseTo(1 / 6.5, 6)
    expect(sum.warnings.map((w) => w.text).join()).not.toMatch(/overstate|no price/)
    expect(slipText(b)).toMatch(/combined odds 6\.50[^]*price entered for the whole bet/)
    // A long accumulator's price is far above one selection's limit.
    expect(slipSummary(bet({ totalOdds: 2500 })).returns).toBe(250_000)
    for (const bad of [0, 1, '6.5', NaN, 1_000_001]) expect(sanitizeSlip({ ...b, totalOdds: bad })).not.toHaveProperty('totalOdds')
  })
  it('grades every selection and pays the whole price, or nothing', () => {
    const won = grades(['2-0', '2-0'])
    expect(won).toEqual(Array(6).fill('won'))
    expect(settleSlip(bet({ totalOdds: 6.5 }), won)).toEqual({ status: 'won', returns: 650, profit: 550 })
    // Won with no price known: no made-up figure.
    expect(settleSlip(bet(), won)).toEqual({ status: 'won', returns: null, profit: null })
    expect(settleSlip(bet({ totalOdds: 6.5 }), grades(['2-0', '0-3']))).toEqual({ status: 'lost', returns: 0, profit: -100 })
    expect(settleSlip(bet({ totalOdds: 6.5 }), grades(['2-0', null])).status).toBe('pending')
  })
  it('gives no figure when a match is void (the bookmaker sets a new price), and the stake back when all are', () => {
    const b = bet({ totalOdds: 6.5 })
    expect(settleSlip(b, grades(['2-0', 'void']))).toEqual({ status: 'won', returns: null, profit: null })
    expect(settleSlip(b, grades(['void', 'void']))).toEqual({ status: 'void', returns: 100, profit: 0 })
  })
  it('is stored with its price, whose changes are kept and move the revision', async () => {
    const db = createDb(memoryKv())
    const u = await db.createUser({ email: 'a@example.com', passwordHash: 'x' })
    const a = await db.saveAccumulator(u.id, { ...bet(), name: 'Combo', placedAt: `${D}T10:00:00.000Z` })
    const b = await db.updateAccumulator(u.id, a.id, { totalOdds: 6.5 })
    expect(b).toMatchObject({ totalOdds: 6.5, rev: 2, audit: [{ field: 'totalOdds', from: null, to: 6.5 }] })
    expect(await db.updateAccumulator(u.id, a.id, { name: 'x' })).toMatchObject({ totalOdds: 6.5 })
    // Same selections sent again: kept. Other selections with no price named: dropped.
    expect(await db.updateAccumulator(u.id, a.id, { legs: bet().legs })).toMatchObject({ totalOdds: 6.5 })
    expect(await db.updateAccumulator(u.id, a.id, { legs: bet().legs.slice(1) })).toMatchObject({ totalOdds: null })
    expect(await db.updateAccumulator(u.id, a.id, { legs: bet().legs, totalOdds: 7 })).toMatchObject({ totalOdds: 7 })
    expect(await db.updateAccumulator(u.id, a.id, { totalOdds: null })).toMatchObject({ totalOdds: null })
  })
})

describe('the combos history', () => {
  it('lists each combo by its matches, graded, apart from the daily tickets', () => {
    const rows = accumulatorHistory([day(['2-0', '2-0'])], { kind: 'combos' })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ date: D, size: 2, ticket: 1, status: 'won', won: 6, fairOdds: ticket.fairOdds })
    expect(rows[0].legs).toHaveLength(6)
    expect(accumulatorHistory([day()])).toEqual([])
  })
})
