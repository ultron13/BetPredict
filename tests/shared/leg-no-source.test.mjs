// Live 2026-12-15: five tickets of 10-13 Dec held a Sportskeeda-only game no result source lists
// (Anderlecht v Charleroi, Club Brugge v Westerlo, Al Nassr v Al Shabab, Millwall v Sheffield
// United) and read "pending" for good. Such a leg now says so; nothing is graded.
import { describe, it, expect } from 'vitest'
import { gradeAccumulator, gradeLeg } from '../../shared/accumulators.mjs'
import { slate, match, tip } from '../fixtures.mjs'

const leg = (id, home, away, extra = {}) => ({ matchId: id, sport: 'football', home, away, market: 'Match Result', pick: `${home} to win`, ...extra })
function day() {
  const s = slate('2026-12-13', [{ key: 'football', name: 'Football', matches: [
    match({ id: 'and', home: 'Anderlecht', away: 'Charleroi', kickoffUtc: null, tips: [tip('sk', 'Match Result', 'Anderlecht to win')], resultSource: { provider: null, competition: null, checkedAt: '2026-12-12T11:39:00Z' } }),
    match({ id: 'won', home: 'Modena', away: 'Catanzaro', tips: [tip('sa', 'Match Result', 'Modena to win')], result: { status: 'won', score: '2-0', tipResults: ['won'] } }),
    match({ id: 'wait', home: 'Pavia', away: 'Pontedera', kickoffUtc: '2026-12-13T13:30:00.000Z', tips: [tip('sa', 'Match Result', 'Pavia to win')], resultSource: { provider: 'Statarea', competition: 'ITALY - SERIE D', checkedAt: '2026-12-12T22:39:00Z' } }),
  ] }])
  return s
}
const ticket = { size: 3, legs: [leg('and', 'Anderlecht', 'Charleroi'), leg('won', 'Modena', 'Catanzaro'), leg('wait', 'Pavia', 'Pontedera')] }

describe('a ticket leg no result source lists', () => {
  it('reads no_source 48 h after its day, stays unsettled, and counts in pending', () => {
    const g = gradeAccumulator(ticket, day(), new Date('2026-12-16T09:00:00Z'))
    expect(g.legResults).toEqual(['no_source', 'won', 'pending'])
    expect(g).toMatchObject({ status: 'pending', won: 1, pending: 2, noSource: 1, postponed: 0 })
  })
  it('is still pending before the 48 h mark', () => {
    const g = gradeAccumulator(ticket, day(), new Date('2026-12-14T09:00:00Z'))
    expect(g.legResults[0]).toBe('pending')
    expect(g.noSource).toBe(0)
  })
  it('a lost leg still loses the ticket', () => {
    const s = day()
    s.sports[0].matches[2].result = { status: 'lost', score: '0-1', tipResults: ['lost'] }
    expect(gradeAccumulator(ticket, s, new Date('2026-12-16T09:00:00Z')).status).toBe('lost')
  })
  it('without a slate day (a leg graded elsewhere) it stays pending', () => {
    const byId = new Map(day().sports[0].matches.map((m) => [`football|${m.id}`, m]))
    expect(gradeLeg(leg('and', 'Anderlecht', 'Charleroi'), byId, { now: new Date('2026-12-20T00:00:00Z') })).toBe('pending')
  })
})
