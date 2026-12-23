// Iteration 88 (code review F4): football-data.org's `fullTime` holds extra-time goals and
// shootout penalties; tips, form and head-to-head use the 90-minute score.
import { describe, it, expect } from 'vitest'
import { createResultsMap, footballDataResults } from '../../scripts/lib/results.mjs'
import { settleSlate } from '../../scripts/lib/settlement.mjs'
import { teamForm, headToHead, ninetyMinuteScore } from '../../scripts/lib/match-stats.mjs'

const ARS = { id: 1, name: 'Arsenal' }
const CHE = { id: 2, name: 'Chelsea' }
/** @param {import('../../scripts/lib/match-stats.mjs').FdMatch['score']} score */
const game = (score, utcDate = '2026-12-05T20:00:00Z') => ({ utcDate, status: 'FINISHED', homeTeam: ARS, awayTeam: CHE, score })
const AET = { duration: 'EXTRA_TIME', fullTime: { home: 2, away: 1 }, regularTime: { home: 1, away: 1 } }
const PENS = { duration: 'PENALTY_SHOOTOUT', fullTime: { home: 5, away: 4 }, regularTime: { home: 0, away: 0 } }

/** @param {ReturnType<typeof game>[]} matches */
async function collect(matches) {
  const { map, list, put } = createResultsMap({ log: () => {} })
  const fetchImpl = async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ matches }) })
  const added = await footballDataResults(['2026-12-05'], put, { apiKey: 'k', fetchImpl, sleep: async () => {} })
  return { map, list, added }
}

describe('football-data.org scores after extra time or penalties', () => {
  it('settle on the 90-minute score: 1-1 after 90 and 2-1 after extra time wins the draw tip', async () => {
    const { map, list } = await collect([game(AET)])
    expect(map.get('arsenal|chelsea')).toMatchObject({ hg: 1, ag: 1 })
    /** @type {import('../../scripts/lib/settlement.mjs').SetMatch} */
    const m = { id: 'x', home: 'Arsenal', away: 'Chelsea', tips: [{ source: 'sm', market: 'Match Result', pick: 'Draw' }] }
    settleSlate({ slateDate: '2026-12-05', sports: [{ key: 'football', matches: [m] }] }, map, '2026-12-06T06:00:00Z', list)
    expect(m.result).toMatchObject({ status: 'won', score: '1-1' })
  })

  it('a shootout\'s penalties are not goals', async () => {
    const { map } = await collect([game(PENS)])
    expect(map.get('arsenal|chelsea')).toMatchObject({ hg: 0, ag: 0 })
  })

  it('without a 90-minute score the game gives no result, rather than a wrong one', async () => {
    const { map, added } = await collect([game({ duration: 'EXTRA_TIME', fullTime: { home: 2, away: 1 } })])
    expect(map.size).toBe(0)
    expect(added).toBe(0)
  })

  it('a normal game, or one with no duration stated, uses the full-time score', () => {
    expect(ninetyMinuteScore(game({ duration: 'REGULAR', fullTime: { home: 3, away: 0 } }))).toEqual({ home: 3, away: 0 })
    expect(ninetyMinuteScore(game({ fullTime: { home: 3, away: 0 } }))).toEqual({ home: 3, away: 0 })
  })

  it('form and head-to-head use it too, and leave out a game without one', () => {
    const games = [game(PENS), game({ duration: 'EXTRA_TIME', fullTime: { home: 2, away: 1 } }, '2026-12-01T20:00:00Z')]
    expect(teamForm(games, 1)).toMatchObject({ drawn: 1, won: 0, goalsFor: 0, goalsAgainst: 0, games: [{ result: 'D' }] })
    expect(headToHead(games, 1, 2)).toMatchObject({ draws: 1, homeWins: 0, matches: [{ score: '0-0' }] })
  })
})
