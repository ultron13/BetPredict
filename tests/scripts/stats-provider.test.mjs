// B12: match statistics from football-data.org (TEST.md STAT-01, STAT-02). The provider is a
// fake that answers the three documented endpoints; no network.
import { describe, it, expect, vi } from 'vitest'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createStatsClient, addMatchStats, memoryCache, teamForm, goalTrends, headToHead, tableRow, findFdMatch, FD_BASE, StatsError, fdWindowPath, fdSeasonPath,
} from '../../scripts/lib/match-stats.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { runTool } from '../../server/slip-tools.mjs'
import { slate, match, partial } from '../fixtures.mjs'
import { stubNetwork, bettingexpertHtml } from './net.mjs'

const D = '2026-12-05'
const T = (id, name, shortName = name) => ({ id, name, shortName })
const ARS = T(57, 'Arsenal FC', 'Arsenal')
const CHE = T(61, 'Chelsea FC', 'Chelsea')
const LIV = T(64, 'Liverpool FC', 'Liverpool')
const MCI = T(65, 'Manchester City FC', 'Man City')
const fin = (date, home, away, h, a) => ({ utcDate: `${date}T15:00:00Z`, status: 'FINISHED', homeTeam: home, awayTeam: away, score: { fullTime: { home: h, away: a } } })
const PL = { code: 'PL', name: 'Premier League' }
const DAY = { matches: [
  { id: 1, utcDate: `${D}T15:00:00Z`, status: 'TIMED', competition: PL, homeTeam: ARS, awayTeam: CHE },
  { id: 2, utcDate: `${D}T20:00:00Z`, status: 'TIMED', competition: { code: 'CL', name: 'UEFA Champions League' }, homeTeam: LIV, awayTeam: MCI },
] }
const FINISHED_PL = { matches: [
  fin('2026-11-29', ARS, LIV, 2, 1), fin('2026-11-22', MCI, ARS, 1, 1), fin('2026-11-08', ARS, MCI, 0, 2),
  fin('2026-11-01', LIV, ARS, 0, 3), fin('2026-10-25', ARS, CHE, 1, 0), fin('2026-10-18', CHE, MCI, 2, 2),
  fin('2026-10-11', CHE, LIV, 0, 1), fin('2026-10-04', ARS, LIV, 4, 0),
  { ...fin('2026-12-06', ARS, LIV, 9, 9) }, // after kick-off: never counted
] }
/** @type {import('../../scripts/lib/match-stats.mjs').FdStandings} */
const STANDINGS_PL = { standings: [
  { type: 'TOTAL', group: null, table: [
    { position: 1, team: ARS, playedGames: 14, won: 10, draw: 3, lost: 1, points: 33, goalsFor: 30, goalsAgainst: 9, goalDifference: 21 },
    { position: 6, team: CHE, playedGames: 14, won: 6, draw: 4, lost: 4, points: 22, goalsFor: 20, goalsAgainst: 18, goalDifference: 2 },
  ] },
  { type: 'HOME', table: [partial({ position: 9, team: ARS })] },
] }

/** A fake API: path → body (or a function returning a Response); records what was asked. */
function fakeApi(routes, { headers = {} } = {}) {
  return vi.fn(async (url, opts) => {
    const path = String(url).slice(FD_BASE.length)
    expect(opts.headers['X-Auth-Token']).toBe('key')
    const r = routes[path]
    if (typeof r === 'function') return r()
    if (r === undefined) return new Response('{"message":"not found"}', { status: 404 })
    return new Response(JSON.stringify(r), { status: 200, headers: { 'Content-Type': 'application/json', ...headers } })
  })
}
const ROUTES = {
  [fdWindowPath(D)]: DAY,
  [fdSeasonPath('PL')]: FINISHED_PL,
  '/competitions/PL/standings': STANDINGS_PL,
  [fdSeasonPath('CL')]: { matches: [fin('2026-11-25', LIV, MCI, 1, 1)] },
  // /competitions/CL/standings → 404: no table for a knockout stage
}
const testSlate = () => slate(D, [{ key: 'football', name: 'Football', matches: [
  match({ id: 'ars-che', home: 'Arsenal', away: 'Chelsea', hasExpert: true }),
  match({ id: 'liv-mci', home: 'Liverpool', away: 'Man City' }),
  match({ id: 'lee-hul', home: 'Leeds', away: 'Hull' }), // not on the provider's list
] }])

describe('pure helpers', () => {
  it('form: last 5 before kick-off, newest first, with totals', () => {
    const f = teamForm(FINISHED_PL.matches, ARS.id, `${D}T15:00:00Z`)
    expect(f.games.map((g) => `${g.result}${g.venue} ${g.opponent} ${g.goalsFor}-${g.goalsAgainst}`)).toEqual(['WH Liverpool 2-1', 'DA Man City 1-1', 'LH Man City 0-2', 'WA Liverpool 3-0', 'WH Chelsea 1-0'])
    expect(f).toMatchObject({ won: 3, drawn: 1, lost: 1, goalsFor: 7, goalsAgainst: 4 })
    expect(teamForm(FINISHED_PL.matches, 999)).toBeNull()
    expect(teamForm([{ ...fin('2026-11-01', ARS, CHE, null, null) }], ARS.id)).toBeNull() // no score: not a result
  })
  it('head-to-head: both venues, from the home side\'s view', () => {
    const h = headToHead(FINISHED_PL.matches, ARS.id, LIV.id, `${D}T15:00:00Z`)
    expect(h).toMatchObject({ homeWins: 3, draws: 0, awayWins: 0 })
    expect(h.matches.map((x) => `${x.date} ${x.home} ${x.score} ${x.away}`)).toEqual(['2026-11-29 Arsenal 2-1 Liverpool', '2026-11-01 Liverpool 0-3 Arsenal', '2026-10-04 Arsenal 4-0 Liverpool'])
    expect(headToHead(FINISHED_PL.matches, CHE.id, LIV.id)).toMatchObject({ homeWins: 0, draws: 0, awayWins: 1 })
    expect(headToHead([], 1, 2)).toEqual({ matches: [], homeWins: 0, draws: 0, awayWins: 0 })
  })
  it('goal trends: all games before kick-off and those at the venue, with the days since the last (iteration 191)', () => {
    const at = `${D}T15:00:00Z`
    expect(goalTrends(FINISHED_PL.matches, ARS.id, 'H', at)).toEqual({ all: { games: 6, over25: 3, btts: 2, cleanSheets: 3 }, venue: { games: 4, over25: 2, btts: 1, cleanSheets: 2 }, rest: 6 })
    expect(goalTrends(FINISHED_PL.matches, CHE.id, 'A', at)).toEqual({ all: { games: 3, over25: 1, btts: 1, cleanSheets: 0 }, venue: { games: 1, over25: 0, btts: 0, cleanSheets: 0 }, rest: 41 })
    expect(goalTrends(FINISHED_PL.matches, CHE.id, null, at)).toMatchObject({ venue: null })
    expect(goalTrends(FINISHED_PL.matches, 999, 'H', at)).toBeNull()
    // Decided in extra time without its 90-minute score: not counted, but it was played.
    const cup = { ...fin('2026-12-03', ARS, LIV, 3, 2), score: { duration: 'EXTRA_TIME', fullTime: { home: 3, away: 2 } } }
    expect(goalTrends([...FINISHED_PL.matches, cup], ARS.id, 'H', at)).toMatchObject({ all: { games: 6 }, rest: 2 })
  })
  it('goal trends: a World Cup side has no home games', async () => {
    const day = { matches: [{ ...DAY.matches[0], competition: { code: 'WC', name: 'FIFA World Cup' } }] }
    const s = testSlate()
    await addMatchStats(s, { client: createStatsClient({ apiKey: 'key', fetchImpl: fakeApi({ [fdWindowPath(D)]: day, [fdSeasonPath('WC')]: FINISHED_PL }) }), dateISO: D })
    expect(partial(s.sports[0].matches[0].stats).home.trends).toMatchObject({ all: { games: 6 }, venue: null })
  })
  it('table: the TOTAL row only; null for an unknown team or no table', () => {
    expect(tableRow(STANDINGS_PL, ARS.id)).toEqual({ position: 1, played: 14, won: 10, drawn: 3, lost: 1, points: 33, goalsFor: 30, goalsAgainst: 9, goalDifference: 21, group: null, tableSize: 2 })
    expect(tableRow(STANDINGS_PL, 999)).toBeNull()
    expect(tableRow(null, ARS.id)).toBeNull()
  })
  it('fixture matching: both teams the same way round, kick-off within 15 minutes when known', () => {
    expect(findFdMatch({ home: 'Arsenal', away: 'Chelsea' }, DAY.matches)?.id).toBe(1)
    expect(findFdMatch({ home: 'Man City', away: 'Liverpool' }, DAY.matches)).toBeNull() // reversed
    expect(findFdMatch({ home: 'Liverpool', away: 'Man City' }, DAY.matches)?.id).toBe(2) // by short name
    expect(findFdMatch({ home: 'Arsenal', away: 'Chelsea', kickoffUtc: `${D}T19:30:00Z` }, DAY.matches)).toBeNull()
    expect(findFdMatch({ home: 'Arsenal', away: 'Chelsea', kickoffUtc: `${D}T15:10:00Z` }, DAY.matches)?.id).toBe(1)
  })
})

describe('STAT-01 the adapter parses form, H2H and standings and caches them with a TTL', () => {
  it('attaches statistics to covered matches; a cup has no table; uncovered matches get none', async () => {
    const fetchImpl = fakeApi(ROUTES)
    const s = testSlate()
    const report = await addMatchStats(s, { client: createStatsClient({ apiKey: 'key', fetchImpl }), dateISO: D, now: () => new Date('2026-12-05T06:00:00Z') })
    expect(report).toEqual({ status: 'ok', count: 2, covered: 2, kickoffs: 2, requests: 5, at: '2026-12-05T06:00:00.000Z' })
    const [ars, liv, lee] = s.sports[0].matches
    expect(ars.stats).toMatchObject({
      provider: 'football-data.org', retrievedAt: '2026-12-05T06:00:00.000Z', competition: { code: 'PL', name: 'Premier League' },
      home: { team: 'Arsenal FC', table: { position: 1, points: 33 }, form: { won: 3, drawn: 1, lost: 1 }, trends: { all: { games: 6 }, venue: { games: 4 }, rest: 6 } },
      away: { team: 'Chelsea FC', table: { position: 6 }, form: { games: [{ result: 'L', opponent: 'Arsenal' }, expect.anything(), expect.anything()] }, trends: { all: { games: 3 }, venue: { games: 1 } } },
      h2h: { homeWins: 1, draws: 0, awayWins: 0, matches: [{ date: '2026-10-25', home: 'Arsenal', away: 'Chelsea', score: '1-0' }] },
    })
    expect(liv.stats.home.table).toBeNull() // CL standings 404: a knockout competition
    expect(liv.stats.home.form.games).toHaveLength(1)
    expect(lee.stats).toBeUndefined()
  })

  it('caches every response with its TTL; a second run makes no requests', async () => {
    const kv = memoryKv()
    const db = createDb(kv, { log: { warn: () => {} } })
    const set = vi.spyOn(kv, 'set')
    const fetchImpl = fakeApi(ROUTES)
    const cache = { get: db.cacheGet, set: db.cacheSet }
    await addMatchStats(testSlate(), { client: createStatsClient({ apiKey: 'key', fetchImpl, cache }), dateISO: D })
    expect(fetchImpl).toHaveBeenCalledTimes(5)
    const ttl = Object.fromEntries(set.mock.calls.filter(([k]) => k.startsWith('cache:stats:')).map(([k, , o]) => [k, o.ttlSec]))
    expect(ttl).toEqual({
      [`cache:stats:fd:${fdWindowPath(D)}`]: 3600,
      [`cache:stats:fd:${fdSeasonPath('PL')}`]: 21600,
      'cache:stats:fd:/competitions/PL/standings': 21600,
      [`cache:stats:fd:${fdSeasonPath('CL')}`]: 21600,
    }) // the 404 is not cached
    const again = testSlate()
    const report = await addMatchStats(again, { client: createStatsClient({ apiKey: 'key', fetchImpl, cache }), dateISO: D })
    expect(fetchImpl).toHaveBeenCalledTimes(6) // only the uncached 404 is asked again
    expect(report.count).toBe(2)
    expect(again.sports[0].matches[0].stats.home.table.position).toBe(1)
  })

  it('the memory cache expires entries', async () => {
    vi.useFakeTimers()
    const c = memoryCache()
    await c.set('k', { a: 1 }, 10)
    expect(await c.get('k')).toEqual({ a: 1 })
    vi.advanceTimersByTime(11_000)
    expect(await c.get('k')).toBeNull()
    vi.useRealTimers()
  })

  it('paces itself on the quota headers and retries a 429 once after the reset', async () => {
    const sleep = vi.fn(async (/** @type {number} */ _ms) => {})
    let n = 0
    const fetchImpl = vi.fn(async () => {
      n++
      if (n === 2) return new Response('{}', { status: 429, headers: { 'X-RequestCounter-Reset': '7' } })
      return new Response('{"matches":[]}', { status: 200, headers: { 'X-RequestsAvailable': n === 1 ? '0' : '5', 'X-RequestCounter-Reset': '30' } })
    })
    const client = createStatsClient({ apiKey: 'key', fetchImpl, sleep })
    await client.get('/a', 60)
    await client.get('/b', 60)
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([31_000, 8_000])
    expect(fetchImpl).toHaveBeenCalledTimes(3)
    expect(client.requests()).toBe(3)
  })

  it('stops at the request budget, keeping what it has; errors are reported', async () => {
    const s = testSlate()
    const report = await addMatchStats(s, { client: createStatsClient({ apiKey: 'key', fetchImpl: fakeApi(ROUTES), maxRequests: 3 }), dateISO: D })
    // Day + PL results + PL table = 3: Arsenal v Chelsea (expert-covered, served first) gets its statistics.
    expect(report).toMatchObject({ status: 'partial', count: 1, covered: 2, requests: 3, error: expect.stringMatching(/CL results: request budget/) })
    expect(s.sports[0].matches[0].stats).toBeDefined()
    expect(s.sports[0].matches[1].stats).toBeUndefined()

    const down = await addMatchStats(testSlate(), { client: createStatsClient({ apiKey: 'key', fetchImpl: vi.fn(async () => { throw new Error('ECONNRESET') }) }), dateISO: D })
    expect(down).toMatchObject({ status: 'error', count: 0, error: 'network: ECONNRESET' })
    const bad = createStatsClient({ apiKey: 'key', fetchImpl: vi.fn(async () => new Response('<html>', { status: 200 })) })
    await expect(bad.get('/x', 1)).rejects.toBeInstanceOf(StatsError)
    const tableDown = await addMatchStats(testSlate(), { client: createStatsClient({ apiKey: 'key', fetchImpl: fakeApi({ ...ROUTES, '/competitions/PL/standings': () => new Response('{}', { status: 500 }) }) }), dateISO: D })
    expect(tableDown).toMatchObject({ status: 'partial', count: 2, error: 'PL table: HTTP 500 for /competitions/PL/standings' })
    const none = await addMatchStats(testSlate(), { client: createStatsClient({ apiKey: 'key', fetchImpl: fakeApi({ [fdWindowPath(D)]: { matches: [] } }) }), dateISO: D })
    expect(none).toMatchObject({ status: 'ok', count: 0, covered: 0 })
  })
})

describe('STAT-02 without a key nothing is requested and every field is unavailable', () => {
  it('the daily run skips the provider and marks the slate', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubNetwork([['https://www.bettingexpert.com/football', bettingexpertHtml('football', [['arsenal-vs-chelsea', '15:00', 'Arsenal', 'Chelsea']])]])
    const statsFetch = vi.fn()
    const { run } = await import('../../scripts/fetch-predictions.mjs')
    const dir = await mkdtemp(join(tmpdir(), 'bp-'))
    const db = createDb(memoryKv(), { log: { warn: () => {} } })
    const out = await run({ dateISO: D, out: join(dir, 'p.json'), save: vi.fn(), load: async () => null, aiKey: '', env: {}, db: async () => db, statsFetch })
    expect(statsFetch).not.toHaveBeenCalled()
    expect(out.statsMeta).toEqual({ provider: 'football-data.org', status: 'not_configured' })
    expect(out.ingest.providers.footballdata).toMatchObject({ status: 'not_configured', count: 0 })
    expect(out.sports.flatMap((sp) => sp.matches).every((m) => m.stats === undefined)).toBe(true)
    const tool = await runTool('get_match_statistics', { match: 'arsenal' }, { slate: out, slip: { legs: [] }, sources: out.sources })
    expect(tool).toMatchObject({ league_table: 'unavailable: no statistics provider is configured', form: 'unavailable: no statistics provider is configured', head_to_head: 'unavailable: no statistics provider is configured' })
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('with a key the run fetches, records the source and reports it on the job', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubNetwork([['https://www.bettingexpert.com/football', bettingexpertHtml('football', [['arsenal-vs-chelsea', '15:00', 'Arsenal', 'Chelsea']])]])
    const { run } = await import('../../scripts/fetch-predictions.mjs')
    const dir = await mkdtemp(join(tmpdir(), 'bp-'))
    const db = createDb(memoryKv(), { log: { warn: () => {} } })
    const out = await run({ dateISO: D, out: join(dir, 'p.json'), save: vi.fn(), load: async () => null, aiKey: '', env: { FOOTBALL_DATA_API_KEY: 'key' }, db: async () => db, statsFetch: fakeApi(ROUTES) })
    expect(out.statsMeta.status).toBe('ok')
    const m = out.sports.find((sp) => sp.key === 'football').matches.find((x) => x.home === 'Arsenal')
    expect(partial(m.stats).home.table.position).toBe(1)
    const tool = await runTool('get_match_statistics', { match: 'arsenal' }, { slate: out, slip: { legs: [] }, sources: out.sources })
    expect(partial(tool.league_table_and_form).home.goal_counts_this_season).toEqual({ all_games: { games: 6, over_2_5_goals: 3, both_teams_scored: 2, clean_sheets: 3 }, same_venue: { games: 4, over_2_5_goals: 2, both_teams_scored: 1, clean_sheets: 2 }, days_since_last_game: 6 })
    expect(partial(tool.league_table_and_form).home).toMatchObject({ team: 'Arsenal FC', table: { position: 1, of: 2, points: 33 }, last_5: { results_newest_first: ['W v Liverpool 2-1', 'D @ Man City 1-1', 'L v Man City 0-2', 'W @ Liverpool 3-0', 'W v Chelsea 1-0'] } })
    expect(tool.head_to_head).toMatchObject({ home_wins: 1, draws: 0, away_wins: 0 })
    expect(tool.statistics_source).toMatch(/football-data.org, Premier League, retrieved .*this season in this competition only/)
    const job = (await db.listJobs(5))[0]
    expect(partial(job.meta.sources).footballdata).toMatchObject({ status: 'ok', count: 1, covered: 1 })
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('a run posts the day\'s combos from the season\'s results, and later runs keep them (iteration 157)', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubNetwork([['https://www.bettingexpert.com/football', bettingexpertHtml('football', [['arsenal-vs-chelsea', '15:00', 'Arsenal', 'Chelsea'], ['liverpool-vs-man-city', '20:00', 'Liverpool', 'Man City']])]])
    const { run } = await import('../../scripts/fetch-predictions.mjs')
    const teams = [ARS, CHE, LIV, MCI]
    const season = (/** @type {number} */ goals) => ({ matches: Array.from({ length: 3 }, (_, r) => teams.flatMap((h, i) => teams.flatMap((a, j) => (i === j ? [] : [fin(`2026-${9 + r}-0${i + 1}`.replace('-9-', '-09-'), h, a, i < j ? goals : 1, i < j ? 0 : 1)])))).flat() })
    const routes = (/** @type {number} */ goals) => ({ ...ROUTES, [fdSeasonPath('PL')]: season(goals), [fdSeasonPath('CL')]: season(goals) })
    const dir = await mkdtemp(join(tmpdir(), 'bp-'))
    const go = async (/** @type {number} */ goals, /** @type {unknown} */ prev, now = `${D}T06:00:00Z`) => run({ dateISO: D, out: join(dir, 'p.json'), save: vi.fn(), load: partial(async (/** @type {string} */ d) => (d === D ? structuredClone(prev) : null)), aiKey: '', env: { FOOTBALL_DATA_API_KEY: 'key' }, db: async () => createDb(memoryKv(), { log: { warn: () => {} } }), statsFetch: fakeApi(routes(goals)), clock: () => new Date(now) })
    const first = await go(2, null)
    expect(first.combos?.tickets.map((t) => t.id)).toEqual([`${D}-combo2-1`])
    const later = await go(5, first, `${D}T16:00:00Z`)
    // A posted ticket whose match has left the slate goes, and its number with it (iteration 176).
    const off = structuredClone(first)
    const [ticket] = off.combos?.tickets ?? []
    if (ticket?.parts[0]) ticket.parts[0].matchId = 'called-off'
    const refilled = await go(2, off)
    expect(refilled.combos?.tickets.map((t) => [t.id, t.addedAt])).toEqual([[`${D}-combo2-2`, `${D}T06:00:00.000Z`]])
    expect(later.combos).toEqual(first.combos) // other results and a match under way change nothing posted
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('the tool explains other reasons a match has none', async () => {
    const s = testSlate()
    s.statsMeta = { provider: 'football-data.org', status: 'ok' }
    const out = await runTool('get_match_statistics', { match: 'leeds' }, { slate: s, slip: { legs: [] }, sources: s.sources })
    expect(out.form).toBe('unavailable: the statistics provider does not cover this match')
    const nba = slate(D, [{ key: 'basketball', name: 'Basketball', matches: [match({ id: 'b', home: 'Lakers', away: 'Celtics' })] }])
    expect((await runTool('get_match_statistics', { match: 'lakers' }, { slate: nba, slip: { legs: [] }, sources: nba.sources })).form).toBe('unavailable: statistics are collected for football only')
    // A cup side without a table, and a team without results, are named as such.
    const liv = testSlate()
    await addMatchStats(liv, { client: createStatsClient({ apiKey: 'key', fetchImpl: fakeApi({ ...ROUTES, [fdSeasonPath('CL')]: { matches: [] } }) }), dateISO: D })
    const cup = await runTool('get_match_statistics', { match: 'liverpool' }, { slate: liv, slip: { legs: [] }, sources: liv.sources })
    expect(partial(cup.league_table_and_form).home).toMatchObject({ table: 'unavailable (no league table, e.g. a cup)', last_5: 'unavailable: no results this season' })
  })
})

describe('the midnight build\'s result-source rule (2026-12-14)', () => {
  it('applies only when football-data.org answered in full, and follows STATAREA_RESULTS', async () => {
    const { resultSourceRule } = await import('../../scripts/fetch-predictions.mjs')
    const sa = { tips: [{ source: 'sa', market: 'Match Result', pick: 'A to win' }], league: 'NORWAY - ELITESERIEN' }
    for (const status of ['error', 'partial', 'not_configured', undefined]) expect(resultSourceRule({ status }, {})).toBeNull()
    expect(resultSourceRule({ status: 'ok' }, {})(sa, 'football')).toBe(false)
    expect(resultSourceRule({ status: 'ok' }, { STATAREA_RESULTS: '1' })(sa, 'football')).toBe(true)
    expect(resultSourceRule({ status: 'empty' }, {})({ tips: [], stats: {} }, 'football')).toBe(true)
  })
})
