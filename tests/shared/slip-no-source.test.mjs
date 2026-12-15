// A saved bet's leg on a game no result source lists read "pending" for good, as BetPredict's
// tickets did (fixed for tickets 2026-12-15, PR #254). It now says so; nothing is graded.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { gradeSlip, gradeWithStored, slipStatus, gradeSlipLeg } from '../../shared/slip.mjs'
import { slate, match, tip } from '../fixtures.mjs'

const D = '2026-12-13'
const day = () => slate(D, [{ key: 'football', name: 'Football', matches: [
  match({ id: 'and', home: 'Anderlecht', away: 'Charleroi', kickoffUtc: null, tips: [tip('sk', 'Match Result', 'Anderlecht to win')], resultSource: { provider: null, competition: null, checkedAt: '2026-12-12T11:39:00Z' } }),
  match({ id: 'mod', home: 'Modena', away: 'Catanzaro', tips: [tip('sa', 'Match Result', 'Modena to win')], result: { status: 'won', score: '2-0', tipResults: ['won'] } }),
] }])
const leg = (id, home, away) => ({ key: `${D}|football|${id}|Match Result|${home} to win`, date: D, sport: 'football', matchId: id, home, away, market: 'Match Result', pick: `${home} to win`, odds: 1.8 })
const slip = { legs: [leg('and', 'Anderlecht', 'Charleroi'), leg('mod', 'Modena', 'Catanzaro')] }

describe("a saved bet's leg no result source lists", () => {
  it('reads no_source 48 h after its day; the bet stays pending', () => {
    const g = gradeSlip(slip, new Map([[D, day()]]), new Date('2026-12-16T09:00:00Z'))
    expect(g.grades).toEqual(['no_source', 'won'])
    expect(g.status).toBe('pending')
  })
  it('is pending before then, and a lost leg still loses the bet', () => {
    expect(gradeSlip(slip, new Map([[D, day()]]), new Date('2026-12-14T09:00:00Z')).grades[0]).toBe('pending')
    expect(slipStatus(['no_source', 'lost'])).toBe('lost')
  })
  afterEach(() => vi.useRealTimers())
  it('is never stored as a final result', () => {
    vi.useFakeTimers({ now: new Date('2026-12-16T09:00:00Z'), toFake: ['Date'] })
    const { grades, results } = gradeWithStored(slip, new Map([[D, day()]]))
    expect(grades[0]).toBe('no_source')
    expect(Object.keys(results ?? {})).toEqual([slip.legs[1].key])
  })
  it('without the slate day it stays pending', () => {
    expect(gradeSlipLeg(slip.legs[0], day().sports[0].matches[0])).toBe('pending')
  })
})
