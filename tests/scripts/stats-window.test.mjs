// I-05 (PROMPT_IMPROVE.md): statistics now that FOOTBALL_DATA_API_KEY is set. Found on the
// live slate of 2026-12-07: only 5 of 84 football matches had statistics, because the fetch
// asked football-data.org for the slate date only, while 15 tipped matches (previews
// published ahead) kick off on 8–9 Dec in covered competitions.
import { describe, it, expect, vi } from 'vitest'
import { createStatsClient, addMatchStats, findFdMatch, fdWindowPath, fdSeasonPath, FD_BASE } from '../../scripts/lib/match-stats.mjs'
import { carryForward } from '../../scripts/lib/slate.mjs'
import { match, slate, tip } from '../fixtures.mjs'

const D = '2026-12-07'
const ELC = { code: 'ELC', name: 'Championship' }
const team = (id, name) => ({ id, name, shortName: name.replace(/ FC$/, '') })
const BLA = team(59, 'Blackburn Rovers FC')
const NOR = team(68, 'Norwich City FC')
const fd = (id, utcDate, home, away) => ({ id, utcDate, status: 'TIMED', competition: ELC, homeTeam: home, awayTeam: away })

function api(routes) {
  return vi.fn(async (url) => {
    const r = routes[String(url).slice(FD_BASE.length)]
    return r === undefined ? new Response('{}', { status: 404 }) : new Response(JSON.stringify(r), { status: 200 })
  })
}

describe('I-05 statistics for previews published ahead', () => {
  it('IMP-05-1 asks for the slate date through 3 days ahead in one request (dateTo is exclusive)', () => {
    expect(fdWindowPath(D)).toBe('/matches?dateFrom=2026-12-07&dateTo=2026-12-11')
  })

  it('IMP-05-2 a match kicking off tomorrow on today\'s slate gets its statistics', async () => {
    const routes = {
      [fdWindowPath(D)]: { matches: [fd(1, '2026-12-08T19:45:00Z', BLA, NOR)] },
      [fdSeasonPath('ELC')]: { matches: [] },
      '/competitions/ELC/standings': { standings: [{ type: 'TOTAL', table: [{ position: 9, team: { id: 59 }, playedGames: 19, won: 8, draw: 4, lost: 7, goalsFor: 25, goalsAgainst: 22, goalDifference: 3, points: 28 }] }] },
    }
    const s = slate(D, [{ key: 'football', name: 'Football', matches: [
      match({ id: 'bla-nor', home: 'Blackburn', away: 'Norwich', kickoff: '19:45', kickoffUtc: '2026-12-08T19:45:00.000Z', hasExpert: true }),
    ] }])
    const report = await addMatchStats(s, { client: createStatsClient({ apiKey: 'key', fetchImpl: api(routes) }), dateISO: D })
    expect(report).toMatchObject({ status: 'ok', count: 1, covered: 1 })
    expect(s.sports[0].matches[0].stats).toMatchObject({ competition: { code: 'ELC' }, home: { team: 'Blackburn Rovers FC', table: { position: 9 } } })
  })

  it('IMP-05-3 the same teams on another date are not the match when its kick-off date is known; an undated match prefers the slate date', () => {
    const list = [fd(1, '2026-12-10T19:45:00Z', BLA, NOR), fd(2, '2026-12-07T15:00:00Z', BLA, NOR)]
    expect(findFdMatch({ home: 'Blackburn', away: 'Norwich', kickoffUtc: '2026-12-08T19:45:00.000Z' }, list, D)).toBeNull()
    expect(findFdMatch({ home: 'Blackburn', away: 'Norwich', kickoffUtc: '2026-12-10T19:45:00.000Z' }, list, D).id).toBe(1)
    expect(findFdMatch({ home: 'Blackburn', away: 'Norwich', kickoff: '15:00' }, list, D).id).toBe(2)
    expect(findFdMatch({ home: 'Blackburn', away: 'Norwich', kickoff: 'TBD' }, [list[0]], D).id).toBe(1)
  })

  it('IMP-05-4 a fetch run keeps the settlement mark (resultSource) of a match it lists again', () => {
    const prev = slate(D, [{ key: 'football', name: 'Football', matches: [match({ id: 'hib-ran', resultSource: { provider: null, competition: 'Scottish Premiership', checkedAt: '2026-12-07T08:00:00.000Z' } })] }])
    const next = slate(D, [{ key: 'football', name: 'Football', matches: [match({ id: 'hib-ran' })] }])
    carryForward(prev, next)
    expect(next.sports[0].matches[0].resultSource).toMatchObject({ provider: null, competition: 'Scottish Premiership' })
  })
})

describe('I-05 head-to-head from the whole season', () => {
  it('IMP-05-5 regression: reads every season match and keeps the finished ones (?status=FINISHED returned 104 of 228 Championship results)', async () => {
    expect(fdSeasonPath('ELC')).toBe('/competitions/ELC/matches')
    const done = (id, date, home, away, h, a) => ({ id, utcDate: `${date}T15:00:00Z`, status: 'FINISHED', competition: ELC, homeTeam: home, awayTeam: away, score: { fullTime: { home: h, away: a } } })
    const routes = {
      [fdWindowPath(D)]: { matches: [fd(1, '2026-12-08T19:45:00Z', BLA, NOR)] },
      [fdSeasonPath('ELC')]: { matches: [
        done(10, '2026-09-20', NOR, BLA, 2, 1), // matchday 7: missing from the status-filtered list
        { ...fd(11, '2027-03-01T15:00:00Z', NOR, BLA), score: { fullTime: { home: null, away: null } } }, // scheduled: not a result
      ] },
    }
    const s = slate(D, [{ key: 'football', name: 'Football', matches: [match({ id: 'bla-nor', home: 'Blackburn', away: 'Norwich', kickoffUtc: '2026-12-08T19:45:00.000Z' })] }])
    await addMatchStats(s, { client: createStatsClient({ apiKey: 'key', fetchImpl: api(routes) }), dateISO: D })
    const st = s.sports[0].matches[0].stats
    expect(st.h2h.matches).toEqual([expect.objectContaining({ date: '2026-09-20', score: '2-1' })])
    expect(st.home.form.games).toHaveLength(1)
  })
})

describe('I-05 one match per fixture on the board', () => {
  it('IMP-05-6 regression: football sources disagreeing on the time (21:00 vs 20:00 UTC) on the same date are one match, never two with the same id', async () => {
    const { mergeFootballExtras, buildSportMatches } = await import('../../scripts/lib/slate.mjs')
    const { tipsFromProvider, SPORTS } = await import('../../scripts/lib/providers.mjs')
    const sm = new Map([['hibernian|rangers', { source: 'sm', hg: 1, ag: 2, extra: [], home: 'Hibernian', away: 'Rangers', link: 'https://www.sportsmole.co.uk/x', kickoffUtc: '2026-12-07T20:00:00.000Z', kickoff: '20:00' }]])
    const extras = mergeFootballExtras([sm], tipsFromProvider, D)
    const fixture = { slug: 'hibernian-vs-rangers', home: 'Hibernian', away: 'Rangers', kickoff: '21:00', kickoffUtc: '2026-12-07T21:00:00.000Z', link: 'https://www.bettingexpert.com/football/hibernian-vs-rangers' }
    const ms = buildSportMatches(SPORTS[0], [fixture], extras, D)
    expect(ms).toHaveLength(1)
    expect(ms[0].tips.some((t) => t.source === 'sm')).toBe(true)
    // the same teams on another date stay apart
    const later = { ...fixture, slug: 'hibernian-vs-rangers-2', kickoffUtc: '2026-12-20T15:00:00.000Z' }
    expect(buildSportMatches(SPORTS[0], [later], mergeFootballExtras([sm], tipsFromProvider, D), D)).toHaveLength(2)
  })

  it('IMP-05-7 an added match never takes an id already on the slate', async () => {
    const { buildSportMatches } = await import('../../scripts/lib/slate.mjs')
    const { SPORTS } = await import('../../scripts/lib/providers.mjs')
    // basketball: two games of the same teams on one day are possible, so times must agree
    const ex = new Map([['lakers|celtics', { home: 'Lakers', away: 'Celtics', link: 'x', kickoffUtc: '2026-12-07T23:00:00.000Z', tips: [{ source: 'sk', market: 'Moneyline', pick: 'Lakers to win', odds: null, oddsKind: null, confidence: null }] }]])
    const fixture = { slug: 'lakers-vs-celtics', home: 'Lakers', away: 'Celtics', kickoff: '01:00', kickoffUtc: '2026-12-07T01:00:00.000Z', link: 'y' }
    const ms = buildSportMatches(SPORTS.find((s) => s.key === 'basketball'), [fixture], ex, D)
    expect(new Set(ms.map((m) => m.id)).size).toBe(ms.length)
  })
})

describe('I-05 a fixture whose id changed between runs stays one row', () => {
  const sm = (over = {}) => match({ id: 'venezia-vs-sassuolo', home: 'Venezia', away: 'Sassuolo', kickoffUtc: '2026-12-07T17:30:00.000Z', link: 'https://www.sportsmole.co.uk/x', ...over })
  const be = (over = {}) => match({ id: 'sassuolo-vs-venezia', home: 'Venezia', away: 'Sassuolo', kickoffUtc: '2026-12-07T17:30:00.000Z', link: 'https://www.bettingexpert.com/football/sassuolo-vs-venezia', ...over })

  it('IMP-05-8 regression: carryForward folds an earlier run\'s row into the same fixture under its new id (Venezia v Sassuolo was on 2026-12-07 twice)', () => {
    const prev = slate(D, [{ key: 'football', name: 'Football', matches: [sm({ resultSource: { provider: 'football-data.org', competition: 'Serie A' } })] }])
    const next = slate(D, [{ key: 'football', name: 'Football', matches: [be()] }])
    carryForward(prev, next)
    const ms = next.sports[0].matches
    expect(ms.map((m) => m.id)).toEqual(['sassuolo-vs-venezia'])
    expect(ms[0].formerIds).toEqual(['venezia-vs-sassuolo'])
    expect(ms[0].resultSource).toMatchObject({ competition: 'Serie A' })
    expect(next.totals.matches).toBe(1)
    // a settled earlier row keeps its result and graded tips
    const settled = slate(D, [{ key: 'football', name: 'Football', matches: [sm({ result: { status: 'won', score: '2-1' }, tips: [] })] }])
    const again = slate(D, [{ key: 'football', name: 'Football', matches: [be()] }])
    carryForward(settled, again)
    expect(again.sports[0].matches[0].result).toMatchObject({ score: '2-1' })
    // another fixture of the same teams (another date) is not folded
    const other = slate(D, [{ key: 'football', name: 'Football', matches: [sm({ kickoffUtc: '2026-12-20T15:00:00.000Z' })] }])
    const n3 = slate(D, [{ key: 'football', name: 'Football', matches: [be()] }])
    carryForward(other, n3)
    expect(n3.sports[0].matches).toHaveLength(2)
  })

  it('IMP-05-9 a saved slip leg keyed by the old id still finds its match', async () => {
    const { gradeSlip } = await import('../../shared/slip.mjs')
    const { findSelection } = await import('../../shared/selections.mjs')
    const s = slate(D, [{ key: 'football', name: 'Football', matches: [be({ formerIds: ['venezia-vs-sassuolo'], result: { status: 'won', score: '2-1', home: 2, away: 1 } })] }])
    const leg = { date: D, sport: 'football', matchId: 'venezia-vs-sassuolo', market: 'Match Result', pick: 'Venezia to win', odds: 2 }
    const { grades } = gradeSlip({ legs: [leg] }, new Map([[D, s]]))
    expect(grades[0]).toBe('won') // was 'pending' for ever: the old id named no match
    const open = slate(D, [{ key: 'football', name: 'Football', matches: [be({ formerIds: ['venezia-vs-sassuolo'], tips: [tip('sm', 'Match Result', 'Venezia to win')] })] }])
    expect(findSelection(open, `${D}|football|venezia-vs-sassuolo|Match Result|Venezia to win`)).toMatchObject({ matchId: 'sassuolo-vs-venezia' })
  })

  it('IMP-05-10 published tickets are rebuilt when a leg names no match on the slate or two legs are the same match', async () => {
    const { ticketsNeedRebuild } = await import('../../scripts/lib/slate.mjs')
    const s = slate(D, [{ key: 'football', name: 'Football', matches: [be({ formerIds: ['venezia-vs-sassuolo'] }), match({ id: 'a-vs-b', home: 'A', away: 'B' })] }])
    const ticket = (...ids) => ({ size: ids.length, status: 'built', legs: ids.map((id) => ({ sport: 'football', matchId: id })) })
    s.accumulators = [ticket('sassuolo-vs-venezia', 'a-vs-b')]
    expect(ticketsNeedRebuild(s)).toBe(false)
    s.accumulators = [ticket('sassuolo-vs-venezia', 'venezia-vs-sassuolo')] // the same match twice
    expect(ticketsNeedRebuild(s)).toBe(true)
    s.accumulators = [ticket('gone-vs-gone', 'a-vs-b')] // a leg on no match
    expect(ticketsNeedRebuild(s)).toBe(true)
    s.accumulators = [{ size: 6, status: 'not_enough', legs: [] }]
    expect(ticketsNeedRebuild(s)).toBe(false)
  })
})

// Live 2026-12-13: bettingexpert listed Arsenal v Bournemouth, Sunderland v Nottingham Forest
// and PSV v Telstar an hour late; football-data.org (the competitions' schedule) had them right.
describe('official kick-off times correct a source that is an hour out', () => {
  it('replaces a wrong stated time with the official one and reports it', async () => {
    const routes = { [fdWindowPath(D)]: { matches: [fd(1, '2026-12-07T14:00:00Z', BLA, NOR)] }, [fdSeasonPath('ELC')]: { matches: [] }, '/competitions/ELC/standings': { standings: [] } }
    const late = match({ id: 'bla-nor', home: 'Blackburn', away: 'Norwich', kickoff: '15:00', kickoffUtc: '2026-12-07T15:00:00.000Z', hasExpert: true })
    const s = slate(D, [{ key: 'football', name: 'Football', matches: [late] }])
    const report = await addMatchStats(s, { client: createStatsClient({ apiKey: 'key', fetchImpl: api(routes) }), dateISO: D })
    expect(report).toMatchObject({ covered: 1, kickoffs: 0, kickoffsCorrected: 1 })
    expect([late.kickoffUtc, late.kickoff]).toEqual(['2026-12-07T14:00:00.000Z', '14:00'])
  })
  it('leaves a matching time alone, and does not pair a fixture more than two hours out', async () => {
    const list = [fd(1, '2026-12-07T14:00:00Z', BLA, NOR)]
    expect(findFdMatch({ home: 'Blackburn', away: 'Norwich', kickoffUtc: '2026-12-07T15:00:00.000Z' }, list, D).id).toBe(1)
    expect(findFdMatch({ home: 'Blackburn', away: 'Norwich', kickoffUtc: '2026-12-07T16:30:00.000Z' }, list, D)).toBeNull()
    const routes = { [fdWindowPath(D)]: { matches: list }, [fdSeasonPath('ELC')]: { matches: [] }, '/competitions/ELC/standings': { standings: [] } }
    const ok = match({ id: 'bla-nor', home: 'Blackburn', away: 'Norwich', kickoff: '14:00', kickoffUtc: '2026-12-07T14:00:00.000Z', hasExpert: true })
    const report = await addMatchStats(slate(D, [{ key: 'football', name: 'Football', matches: [ok] }]), { client: createStatsClient({ apiKey: 'key', fetchImpl: api(routes) }), dateISO: D })
    expect(/** @type {{ kickoffsCorrected?: number }} */ (report).kickoffsCorrected).toBeUndefined()
    expect(ok.kickoffUtc).toBe('2026-12-07T14:00:00.000Z')
  })
})
