// Iteration 85 (code review F1): a final score settles a match only if it is the same game, by
// date as well as teams, and a match that has not kicked off is never graded.
import { describe, it, expect } from 'vitest'
import { createResultsMap } from '../../scripts/lib/results.mjs'
import { settleSlate, lookup, notStarted, matchDay } from '../../scripts/lib/settlement.mjs'

const quiet = () => {}
/** @param {Partial<import('../../scripts/lib/settlement.mjs').SetMatch>} [over] @returns {import('../../scripts/lib/settlement.mjs').SetMatch} */
const tipped = (over = {}) => ({ id: 'x', home: 'Arsenal', away: 'Chelsea', tips: [{ source: 'sm', market: 'Match Result', pick: 'Arsenal to win' }], ...over })
const slateOf = (slateDate, m) => ({ slateDate, sports: [{ key: 'football', matches: [m] }] })

describe('settlement matches a score to the right game', () => {
  it('the review scenario: a first leg a week earlier does not settle the second leg before it is played', () => {
    const { map, list, put } = createResultsMap({ log: quiet })
    put('Chelsea', 'Arsenal', 2, 0, '2027-02-17', 'football-data.org')
    const m = tipped({ kickoffUtc: '2027-02-24T20:00:00Z' })
    const s = slateOf('2027-02-24', m)
    expect(settleSlate(s, map, '2027-02-24T10:00:00Z', list)).toEqual({ settled: 0, backfilled: 0 })
    expect(m.result).toBeUndefined()
    // Not even after kick-off, while only the first leg's score is known.
    expect(settleSlate(s, map, '2027-02-25T06:00:00Z', list).settled).toBe(0)
    // The second leg's own score settles it.
    put('Arsenal', 'Chelsea', 3, 1, '2027-02-24', 'football-data.org')
    expect(settleSlate(s, map, '2027-02-25T06:00:00Z', list).settled).toBe(1)
    expect(m.result).toMatchObject({ status: 'won', score: '3-1' })
  })

  it('the same pairing on two dates is two games, not a disagreement, and each date takes its own score', () => {
    const { map, list, put, check } = createResultsMap({ log: quiet })
    put('Arsenal', 'Chelsea', 0, 1, '2026-12-06', 'football-data.org') // league
    put('Arsenal', 'Chelsea', 2, 0, '2026-12-17', 'TheSportsDB') // cup tie
    expect(check.conflicts).toBe(0)
    expect(list).toHaveLength(2)
    expect(lookup(map, 'Arsenal', 'Chelsea', { list, date: '2026-12-06' })).toMatchObject({ hg: 0, ag: 1 })
    expect(lookup(map, 'Arsenal', 'Chelsea', { list, date: '2026-12-17' })).toMatchObject({ hg: 2, ag: 0, source: 'TheSportsDB' })
    expect(lookup(map, 'Arsenal', 'Chelsea', { list, date: '2026-12-12' })).toBeNull()
    // Two sources disagreeing about one game still count as a conflict.
    put('Arsenal', 'Chelsea', 1, 1, '2026-12-07', 'Statarea')
    expect(check.conflicts).toBe(1)
  })

  it('a score dated a day either side still fits (sources date games in different time zones), and an undated override fits any day', () => {
    const { map, list, put } = createResultsMap({ log: quiet })
    put('Arsenal', 'Chelsea', 1, 0, '2026-12-05', 'TheSportsDB')
    put('Leeds', 'Hull', 2, 2, null, 'Manual override')
    expect(lookup(map, 'Arsenal', 'Chelsea', { list, date: '2026-12-06' })).toMatchObject({ hg: 1, ag: 0 })
    expect(lookup(map, 'Chelsea', 'Arsenal', { list, date: '2026-12-04' })).toMatchObject({ hg: 0, ag: 1 })
    expect(lookup(map, 'Arsenal', 'Chelsea', { list, date: '2026-12-08' })).toBeNull()
    expect(lookup(map, 'Leeds', 'Hull', { list, date: '2026-12-20' })).toMatchObject({ hg: 2, ag: 2 })
  })

  it('a score of another sport never settles a match between clubs of the same name (iteration 170)', () => {
    const { map, list, put, check } = createResultsMap({ log: quiet })
    put('Olympiacos', 'Panathinaikos', 2, 1, '2026-12-27', 'football-data.org', 'football')
    const game = () => tipped({ home: 'Olympiacos', away: 'Panathinaikos', kickoffUtc: '2026-12-27T18:00:00Z', tips: [{ source: 'bet', market: 'Moneyline', pick: 'Panathinaikos to win' }] })
    const s = { slateDate: '2026-12-27', sports: [{ key: 'basketball', matches: [game()] }, { key: 'football', matches: [game()] }] }
    expect(settleSlate(s, map, '2026-12-28T06:00:00Z', list).settled).toBe(1)
    expect(s.sports.map((x) => x.matches[0].result?.score)).toEqual([undefined, '2-1'])
    put('Olympiacos', 'Panathinaikos', 79, 85, '2026-12-27', 'The Odds API', 'basketball')
    expect(check.conflicts).toBe(0)
    settleSlate(s, map, '2026-12-28T06:00:00Z', list)
    expect(s.sports.map((x) => [x.matches[0].result?.score, x.matches[0].result?.status])).toEqual([['79-85', 'won'], ['2-1', 'lost']])
    // The owner's override names no sport and still wins.
    const o = createResultsMap({ log: quiet })
    o.put('Olympiacos', 'Panathinaikos', 79, 85, '2026-12-27', 'The Odds API', 'basketball')
    o.put('Olympiacos', 'Panathinaikos', 90, 85, null, 'Manual override')
    expect(lookup(o.map, 'Olympiacos', 'Panathinaikos', { list: o.list, date: '2026-12-27', sport: 'basketball', exact: true })).toMatchObject({ hg: 90, ag: 85 })
  })

  it('teams that meet on consecutive days each take their own score, and the second waits for it (iteration 170)', () => {
    const { map, list, put, check } = createResultsMap({ log: quiet })
    const game = (kickoffUtc) => tipped({ home: 'Boston Celtics', away: 'New York Knicks', kickoffUtc, tips: [{ source: 'bet', market: 'Moneyline', pick: 'Boston Celtics to win' }] })
    const day = (d, k) => ({ slateDate: d, sports: [{ key: 'basketball', matches: [game(k)] }] })
    const [first, second] = [day('2026-12-26', '2026-12-26T18:00:00Z'), day('2026-12-27', '2026-12-27T18:00:00Z')]
    put('Boston Celtics', 'New York Knicks', 120, 99, '2026-12-26', 'The Odds API', 'basketball')
    for (const s of [first, second]) settleSlate(s, map, '2026-12-27T19:00:00Z', list)
    expect([first, second].map((s) => s.sports[0].matches[0].result?.score)).toEqual(['120-99', undefined])
    put('Boston Celtics', 'New York Knicks', 90, 110, '2026-12-27', 'The Odds API', 'basketball')
    settleSlate(second, map, '2026-12-28T06:00:00Z', list)
    expect(second.sports[0].matches[0].result).toMatchObject({ status: 'lost', score: '90-110' })
    expect(check.conflicts).toBe(0)
  })

  it('a match is never graded before its kick-off, or before its day when no kick-off is stated', () => {
    const { map, list, put } = createResultsMap({ log: quiet })
    put('Arsenal', 'Chelsea', 2, 1, '2026-12-10', 'football-data.org')
    const later = tipped({ kickoffUtc: '2026-12-10T19:45:00Z' })
    expect(settleSlate(slateOf('2026-12-10', later), map, '2026-12-10T12:00:00Z', list).settled).toBe(0)
    const undated = tipped()
    expect(settleSlate(slateOf('2026-12-10', undated), map, '2026-12-09T23:00:00Z', list).settled).toBe(0)
    expect(settleSlate(slateOf('2026-12-10', undated), map, '2026-12-11T06:00:00Z', list).settled).toBe(1)
    expect(settleSlate(slateOf('2026-12-10', later), map, '2026-12-10T22:00:00Z', list).settled).toBe(1)
  })

  it('a match is dated by its kick-off, else its own date, else its slate', () => {
    expect(matchDay({ kickoffUtc: '2026-12-12T15:00:00Z', matchDate: '2026-12-11' }, '2026-12-10')).toBe('2026-12-12')
    expect(matchDay({ matchDate: '2026-12-11' }, '2026-12-10')).toBe('2026-12-11')
    expect(matchDay({}, '2026-12-10')).toBe('2026-12-10')
    expect(notStarted({ kickoffUtc: 'nonsense' }, '2026-12-10', '2026-12-09T10:00:00Z')).toBe(true)
    expect(notStarted({}, '2026-12-10', 'not a time')).toBe(false)
  })
})
