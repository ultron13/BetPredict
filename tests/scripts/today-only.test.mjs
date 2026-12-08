// I-19 (user, 2026-12-08: "remove all of yesterday's games and update the app with
// predictions from today across all sources, all settled games should not be there";
// chosen: delete the 7 Dec slate, and today's slate shows only today's unfinished games).
// Previews published ahead put other days' games on the day's slate: on 8 Dec 25 games
// dated 9 Dec to 4 Jan, and 50 of the 54 posted tickets had a leg on another day (17 legs on
// 4 Jan). A game whose stated kick-off is on another *local* day now leaves the slate; a game
// without a stated date stays (nothing says it is another day's).
import { describe, it, expect } from 'vitest'
import { dropOtherDayMatches } from '../../scripts/lib/exclusions.mjs'
import { buildAccumulators } from '../../shared/accumulators.mjs'
import { ticketsNeedRebuild } from '../../scripts/lib/slate.mjs'
import { slate, match, tip } from '../fixtures.mjs'

const m = (id, kickoffUtc, p = 0.6) => match({
  id, home: `H${id}`, away: `A${id}`, kickoffUtc, probs: { home: p, draw: (1 - p) / 2, away: (1 - p) / 2 },
  tips: [tip('model', 'Match Result', `H${id} to win`, { prob: p }), tip('model', 'Total Goals', 'Over 2.5', { prob: 0.7 })],
})

describe('IMP-19 a day\'s slate holds that day\'s games only', () => {
  it('IMP-19-1 drops games kicking off on another local day; keeps undated ones; recounts', () => {
    const s = slate('2026-12-08', [{ key: 'football', name: 'Football', matches: [
      m('today', '2026-12-08T19:45:00.000Z'),
      m('early', '2026-12-07T22:30:00.000Z'), // 00:30 on 8 Dec in Johannesburg: today
      m('late', '2026-12-08T22:45:00.000Z'), // 00:45 on 9 Dec: tomorrow
      m('ahead', '2027-01-04T20:00:00.000Z'),
      m('undated', null),
    ] }, { key: 'basketball', name: 'Basketball', matches: [m('nba', '2026-12-10T01:00:00.000Z')] }])
    s.totals = { sports: 2, matches: 6, tips: 12 }
    const out = dropOtherDayMatches(s, '2026-12-08')
    expect(s.sports.map((sp) => sp.key)).toEqual(['football'])
    expect(s.sports[0].matches.map((x) => x.id)).toEqual(['today', 'early', 'undated'])
    expect(out.removed.sort()).toEqual(['basketball|nba', 'football|ahead', 'football|late'])
    expect(s.totals).toEqual({ sports: 1, matches: 3, tips: 6 })
    expect(dropOtherDayMatches(s, '2026-12-08').removed).toEqual([]) // nothing more to drop
  })

  it('IMP-19-2 posted tickets with a leg on another day are rebuilt, and the rebuilt ones hold only that day\'s games', () => {
    const games = [...Array.from({ length: 8 }, (_, i) => m(`t${i}`, '2026-12-08T18:00:00.000Z')), ...Array.from({ length: 4 }, (_, i) => m(`n${i}`, '2026-12-09T18:00:00.000Z', 0.8))]
    const s = slate('2026-12-08', [{ key: 'football', name: 'Football', matches: games }])
    s.accumulators = buildAccumulators(s)
    expect(s.accumulators.some((a) => a.legs?.some((l) => l.matchId.startsWith('n')))).toBe(true)
    dropOtherDayMatches(s, '2026-12-08')
    expect(ticketsNeedRebuild(s)).toBe(true)
    s.accumulators = buildAccumulators(s)
    expect(s.accumulators.filter((a) => a.status === 'built').every((a) => a.legs.every((l) => l.matchId.startsWith('t')))).toBe(true)
  })
})

describe('IMP-19 tickets never hold a game that has started', () => {
  it('IMP-19-4 with `now`, games that kicked off (or have a result) are not legs; undated games still can be', () => {
    const games = [
      ...Array.from({ length: 4 }, (_, i) => m(`gone${i}`, '2026-12-08T10:00:00.000Z', 0.85)), // strongest, but kicked off
      ...Array.from({ length: 6 }, (_, i) => m(`later${i}`, '2026-12-08T19:45:00.000Z')),
      ...Array.from({ length: 2 }, (_, i) => m(`nodate${i}`, null)),
    ]
    const s = slate('2026-12-08', [{ key: 'football', name: 'Football', matches: games }])
    const before = buildAccumulators(s)
    expect(before.some((a) => a.legs?.some((l) => l.matchId.startsWith('gone')))).toBe(true) // without `now` (unchanged default)
    const after = buildAccumulators(s, { now: new Date('2026-12-08T12:52:00Z') })
    const legs = after.filter((a) => a.status === 'built').flatMap((a) => a.legs.map((l) => l.matchId))
    expect(legs.length).toBeGreaterThan(0)
    expect(legs.some((id) => id.startsWith('gone'))).toBe(false)
    expect(legs.some((id) => id.startsWith('nodate'))).toBe(true)
  })
})
