// FRESH-02 and the settlement regressions found on 2026-12-07: SportsMole short names never
// matched result-source names, football-data.org was not a result source, and the settle
// run must grade every retained slate (not only today's) and rewrite its history file.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lookup, settleSlate } from '../../scripts/lib/settlement.mjs'
import { collectResults, createResultsMap, dateWindows, footballDataResults } from '../../scripts/lib/results.mjs'
import { run, archiveLedger } from '../../scripts/settle.mjs'
import { stubNetwork } from './net.mjs'
import { tip, match, slate, clone, partial } from '../fixtures.mjs'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

const silent = { log: () => {}, warn: () => {} }
const sm = (home, away, pick) => match({ id: `${home}-${away}`, home, away, tips: [tip('sm', 'Match Result', pick)] })

describe('lookup with team-name variants (regression: 0 of 42 tipped matches settled)', () => {
  const list = [
    { home: 'Nottingham Forest FC', away: 'Brighton & Hove Albion FC', hg: 0, ag: 1, date: '2026-12-05' },
    { home: 'Dundee FC', away: 'Falkirk FC', hg: 2, ag: 2, date: '2026-12-05' },
    { home: 'Queens Park Rangers FC', away: 'Stoke City FC', hg: 1, ag: 3, date: '2026-12-05' },
    { home: 'Leeds United FC', away: 'Ipswich Town FC', hg: 2, ag: 1, date: '2026-12-01' },
  ]
  const empty = new Map()

  it('matches short names on the slate date, in either orientation', () => {
    expect(lookup(empty, 'Nottm Forest', 'Brighton', { list, date: '2026-12-05' })).toEqual({ hg: 0, ag: 1 })
    expect(lookup(empty, 'Stoke', 'Qpr', { list, date: '2026-12-05' })).toEqual({ hg: 3, ag: 1 })
    expect(lookup(empty, 'Dundee', 'Falkirk', { list, date: '2026-12-04' })).toEqual({ hg: 2, ag: 2 }) // late kick-off: next day
  })

  it('ignores results from other days and needs a date and a list', () => {
    expect(lookup(empty, 'Leeds', 'Ipswich', { list, date: '2026-12-05' })).toBeNull()
    expect(lookup(empty, 'Nottm Forest', 'Brighton', { list })).toBeNull()
    expect(lookup(empty, 'Nottm Forest', 'Brighton')).toBeNull()
  })

  it('leaves a fixture pending when two results fit', () => {
    const twice = [
      { home: 'Sparta Rotterdam', away: 'Ajax', hg: 1, ag: 0, date: '2026-12-05' },
      { home: 'Sparta Prague', away: 'AFC Ajax', hg: 0, ag: 0, date: '2026-12-05' },
    ]
    expect(lookup(empty, 'Sparta', 'Ajax', { list: twice, date: '2026-12-05' })).toBeNull()
  })

  it('accepts undated results (overrides) on any date', () => {
    expect(lookup(empty, 'Man City', 'Brentford', { list: [{ home: 'Manchester City FC', away: 'Brentford FC', hg: 2, ag: 0, date: null }], date: '2026-12-05' })).toEqual({ hg: 2, ag: 0 })
  })

  it('settleSlate grades a SportsMole slate from football-data.org names', () => {
    const s = slate('2026-12-05', [{ key: 'football', matches: [sm('Nottm Forest', 'Brighton', 'Brighton to win'), sm('Celtic', 'St Johnstone', 'Celtic to win')] }])
    expect(settleSlate(s, empty, '2026-12-06T08:00:00Z', list)).toEqual({ settled: 1, backfilled: 0 })
    expect(s.sports[0].matches[0].result).toMatchObject({ status: 'won', score: '0-1' })
    expect(s.sports[0].matches[1].result).toBeUndefined()
  })
})

describe('result collection', () => {
  it('keeps every score with its date, once', () => {
    const { map, list, put } = createResultsMap()
    put('Arsenal', 'Chelsea', 2, 1, '2026-12-05')
    put('Arsenal', 'Chelsea', 2, 1, '2026-12-05')
    put('Leeds', 'Hull', 'x', 1)
    expect(map.size).toBe(1)
    expect(list).toEqual([{ home: 'Arsenal', away: 'Chelsea', hg: 2, ag: 1, date: '2026-12-05' }])
  })

  it('splits a date range into windows of at most 10 days', () => {
    expect(dateWindows('2026-11-06', '2026-12-08')).toEqual([
      ['2026-11-06', '2026-11-15'], ['2026-11-16', '2026-11-25'], ['2026-11-26', '2026-12-05'], ['2026-12-06', '2026-12-08'],
    ])
    expect(dateWindows('2026-12-05', '2026-12-05')).toEqual([['2026-12-05', '2026-12-05']])
  })

  it('reads finished football-data.org matches with their local dates', async () => {
    const calls = []
    const fetchImpl = vi.fn(async (url, init) => {
      calls.push({ url, token: init.headers['X-Auth-Token'] })
      return new Response(JSON.stringify({ matches: [
        { status: 'FINISHED', utcDate: '2026-12-05T22:30:00Z', competition: { name: 'Scottish Premiership' }, homeTeam: { name: 'Celtic FC' }, awayTeam: { name: 'St Johnstone FC' }, score: { fullTime: { home: 4, away: 0 } } },
        { status: 'POSTPONED', utcDate: '2026-12-05T15:00:00Z', homeTeam: { name: 'A' }, awayTeam: { name: 'B' }, score: { fullTime: { home: null, away: null } } },
        { status: 'FINISHED', utcDate: '2026-12-05T15:00:00Z', homeTeam: { name: 'C' }, awayTeam: { name: 'D' } },
      ] }), { status: 200 })
    })
    const { put, list } = createResultsMap()
    const fixtures = []
    expect(await footballDataResults(['2026-12-05', '2026-12-04'], put, { apiKey: 'k', fetchImpl, fixtures })).toBe(1)
    // I-03: every status, through the preview window after the newest date (to 8 Dec);
    // IMP-03-14 regression: football-data.org's dateTo is exclusive, so it is the day after
    expect(calls).toEqual([{ url: 'https://api.football-data.org/v4/matches?dateFrom=2026-12-04&dateTo=2026-12-09', token: 'k' }])
    expect(fixtures).toHaveLength(3)
    expect(fixtures[0]).toEqual({ home: 'Celtic FC', away: 'St Johnstone FC', utcDate: '2026-12-05T22:30:00Z', competition: 'Scottish Premiership', status: 'FINISHED' })
    expect(fixtures[1]).toMatchObject({ status: 'POSTPONED', competition: null })
    expect(list[0]).toMatchObject({ home: 'Celtic FC', hg: 4, date: '2026-12-06' }) // 22:30 UTC is after midnight in Johannesburg
    expect(await footballDataResults([], put, { apiKey: 'k', fetchImpl })).toBe(0)
    expect(await footballDataResults(['2026-12-05'], put, {})).toBe(0)
  })

  it('uses football-data.org only with a key and reports its failures', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const f = stubNetwork([
      [/api\.football-data\.org/, { status: 403, body: '{"message":"forbidden"}' }],
      [/eventsday/, { events: [] }],
    ])
    const off = await collectResults(['2026-12-05'], { env: {} })
    expect(off.report.footballdata).toBe(0)
    expect(f.mock.calls.some(([u]) => String(u).includes('football-data'))).toBe(false)
    const on = await collectResults(['2026-12-05'], { env: { FOOTBALL_DATA_API_KEY: 'k' }, fetchImpl: globalThis.fetch })
    expect(on.report.errors[0]).toMatch(/^football-data\.org: HTTP 403/)
    expect(off.report.fdChecked).toBe(false)
    expect(on.report.fdChecked).toBe(false) // a failed request checks nothing (I-03)
    expect(on.list).toEqual([])
  })

  it('IMP-24-9 takes a TheSportsDB score only when the event is finished (FT), never an in-play one', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const ev = (home, away, h, a, strStatus) => ({ strHomeTeam: home, strAwayTeam: away, intHomeScore: h, intAwayScore: a, dateEvent: '2026-12-10', strStatus })
    stubNetwork([[/eventsday/, { events: [
      ev('Radnicki 1923', 'Partizan', '1', '2', '2H'), // seen live on 2026-12-10, still "2H" the next day
      ev('A', 'B', '0', '0', '1H'),
      ev('C', 'D', '1', '1', 'HT'),
      ev('E', 'F', '0', '0', 'NS'),
      ev('G', 'H', '2', '2', 'AET'), // after extra time: not the 90-minute score
      ev('I', 'J', '1', '1', 'PEN'),
      ev('K', 'L', '3', '1', undefined),
      ev('Napoli', 'Juventus', '2', '0', 'FT'),
    ] }]])
    const out = await collectResults(['2026-12-10'], { env: {} })
    expect(out.report.thesportsdb).toBe(1)
    expect(out.list).toEqual([{ home: 'Napoli', away: 'Juventus', hg: 2, ag: 0, date: '2026-12-10', source: 'TheSportsDB', sport: 'football' }])
  })
})

describe('iteration 83 (code review F6): TheSportsDB under the settle deadline', () => {
  const days = Array.from({ length: 8 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`)
  it('asks four days at a time and keeps the date order of the answers', async () => {
    let active = 0
    let peak = 0
    stubNetwork([[/thesportsdb\.com/, async (u) => {
      active++; peak = Math.max(peak, active)
      await new Promise((r) => setTimeout(r, 20))
      active--
      const d = /d=([\d-]+)/.exec(u)?.[1]
      return { events: [{ strHomeTeam: ['Arsenal', 'Chelsea', 'Everton', 'Fulham', 'Brentford', 'Burnley', 'Wolves', 'Leeds'][Number(d?.slice(-2)) - 1], strAwayTeam: 'Away', intHomeScore: '1', intAwayScore: '0', strStatus: 'FT', dateEvent: d }] }
    }], [/openligadb/, []]])
    const out = await collectResults(days, { env: {} })
    expect(peak).toBe(4)
    expect(out.report.thesportsdb).toBe(8)
    expect(out.list.map((r) => r.date)).toEqual(days)
    expect(out.report.skipped).toEqual([])
  })
  it('starts no new batch once the deadline has passed, and says what it skipped', async () => {
    const fn = stubNetwork([[/thesportsdb\.com/, { events: [] }], [/openligadb/, []]])
    let calls = 0
    const out = await collectResults(days, { env: { FOOTBALL_DATA_API_KEY: 'k' }, expired: () => ++calls > 1 })
    expect(fn.mock.calls.filter(([u]) => String(u).includes('thesportsdb'))).toHaveLength(0)
    expect(fn.mock.calls.some(([u]) => String(u).includes('openligadb'))).toBe(false)
    expect(out.report.skipped).toEqual(['TheSportsDB (8 of 8 days)', 'OpenLigaDB'])
    // football-data.org was asked (the deadline had not passed yet when it was its turn).
    expect(out.report.fdChecked || out.report.errors.some((e) => e.startsWith('football-data.org'))).toBe(true)
  })
})

describe('FRESH-02 settle grades earlier slates and rewrites their history', () => {
  it('settles every retained date, saves only changed slates and materialises history', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'bp-settle-'))
    const slates = {
      '2026-12-07': slate('2026-12-07', [{ key: 'football', matches: [sm('Arsenal', 'Chelsea', 'Arsenal to win')] }]),
      '2026-12-05': slate('2026-12-05', [{ key: 'football', matches: [sm('Nottm Forest', 'Brighton', 'Brighton to win')] }]),
    }
    const saved = []
    const store = {
      getClient: async () => {}, closeStore: async () => {},
      listDates: async () => ['2026-12-07', '2026-12-05'],
      getSlate: async (d) => clone(slates[d]),
      saveSlate: async (d, s) => { saved.push(d); slates[d] = s },
    }
    const collect = async () => ({
      results: new Map(),
      list: [{ home: 'Nottingham Forest FC', away: 'Brighton & Hove Albion FC', hg: 0, ag: 1, date: '2026-12-05' }],
      report: { oddsapi: 0, overrides: 0, footballdata: 1, thesportsdb: 0, errors: ['thesportsdb 2026-12-07: HTTP 429'] },
    })
    const warn = vi.fn()
    const out = await run({ dataDir, store: partial(store), collect: partial(collect), log: partial({ log: () => {}, warn }) })
    expect(out).toMatchObject({ settled: 1, backfilled: 0, days: 2 })
    expect(saved).toEqual(['2026-12-05'])
    const hist = JSON.parse(await readFile(join(dataDir, 'history', '2026-12-05.json'), 'utf8'))
    expect(hist.sports[0].matches[0].result).toMatchObject({ status: 'won', score: '0-1' })
    const dates = JSON.parse(await readFile(join(dataDir, 'dates.json'), 'utf8'))
    expect(dates.find((d) => d.date === '2026-12-05')).toMatchObject({ won: 1 })
    expect(warn.mock.calls.some(([m]) => /result-source error/.test(m))).toBe(true)
  })

  it('IMP-03-5 marks which tipped matches a result source lists and saves those slates', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'bp-settle-'))
    const slates = {
      '2026-12-07': slate('2026-12-07', [{ key: 'football', matches: [sm('Hibernian', 'Rangers', 'Rangers to win'), sm('Blackburn', 'Norwich', 'Draw')] }]),
    }
    const saved = []
    const store = {
      getClient: async () => {}, closeStore: async () => {},
      listDates: async () => ['2026-12-07'],
      getSlate: async (d) => clone(slates[d]),
      saveSlate: async (d, s) => { saved.push(d); slates[d] = s },
    }
    const collect = async () => ({
      results: new Map(), list: [],
      fixtures: [{ home: 'Blackburn Rovers FC', away: 'Norwich City FC', utcDate: '2026-12-08T19:45:00Z', competition: 'Championship', status: 'TIMED' }],
      report: { oddsapi: 0, overrides: 0, footballdata: 0, thesportsdb: 0, errors: [], fdChecked: true, oddsApiChecked: false },
    })
    await run({ dataDir, store: partial(store), collect: partial(collect), log: partial({ log: () => {}, warn: () => {} }) })
    expect(saved).toEqual(['2026-12-07'])
    const [hib, bla] = slates['2026-12-07'].sports[0].matches
    expect(hib.resultSource).toMatchObject({ provider: null })
    expect(bla.resultSource).toMatchObject({ provider: 'football-data.org', competition: 'Championship' })
    saved.length = 0
    await run({ dataDir, store: partial(store), collect: partial(collect), log: partial({ log: () => {}, warn: () => {} }) })
    expect(saved).toEqual([]) // nothing changed on the second run
  })

  it('IMP-03-15 names the competition of an unlisted Sports Mole match from its article, at most once per run per match', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'bp-settle-'))
    const hib = { ...sm('Hibernian', 'Rangers', 'Rangers to win'), link: 'https://www.sportsmole.co.uk/football/hibernian/preview/hibernian-vs-rangers-prediction_1.html' }
    const other = { ...sm('Motherwell', 'Kilmarnock', 'Draw'), link: 'https://www.bettingexpert.com/football/motherwell-vs-kilmarnock' }
    const slates = { '2026-12-05': slate('2026-12-05', [{ key: 'football', matches: [hib, other] }]) }
    const store = {
      getClient: async () => {}, closeStore: async () => {},
      listDates: async () => ['2026-12-05'],
      getSlate: async (d) => clone(slates[d]),
      saveSlate: async (d, s) => { slates[d] = s },
    }
    const collect = async () => ({ results: new Map(), list: [], fixtures: [], report: { oddsapi: 0, overrides: 0, footballdata: 0, thesportsdb: 0, errors: [], fdChecked: true, fdTo: '2026-12-08' } })
    const fetchHtml = vi.fn(async () => '<div class="eventBlock"><div class="header"><span>Scottish Premiership</span></div><div class="info"><div class="date">Dec 5, 2026 3pm</div></div></div>')
    await run({ dataDir, store: partial(store), collect: partial(collect), fetchHtml, log: partial({ log: () => {}, warn: () => {} }) })
    const [h, o] = slates['2026-12-05'].sports[0].matches
    expect(h.resultSource).toMatchObject({ provider: null, competition: 'Scottish Premiership' })
    expect(h.league).toBe('Scottish Premiership')
    expect(o.resultSource).toMatchObject({ provider: null, competition: null }) // not a Sports Mole page: not fetched
    expect(fetchHtml).toHaveBeenCalledTimes(1)
    await run({ dataDir, store: partial(store), collect: partial(collect), fetchHtml, log: partial({ log: () => {}, warn: () => {} }) })
    expect(fetchHtml).toHaveBeenCalledTimes(1) // already named
  })

  it('says so when no slate exists yet', async () => {
    const store = { getClient: async () => {}, closeStore: async () => {}, listDates: async () => [], getSlate: async () => null, saveSlate: async () => {} }
    expect(await run({ store: partial(store), log: partial(silent) })).toEqual({ settled: 0, backfilled: 0, days: 0 })
  })
})

describe('IMP-15 settlement reads SoccerVital final scores', () => {
  it('IMP-15-4 a match no result API lists is settled from its SoccerVital page', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'bp-settle-'))
    const page = 'https://www.soccervital.com/sevilla-vs-malaga-soccer-prediction-jggaagjja.html'
    const m = match({ id: 'sev-mal', home: 'Sevilla', away: 'Malaga', kickoffUtc: '2026-12-07T20:00:00.000Z', tips: [{ ...tip('sv', 'Match Result', 'Sevilla to win'), sourceUrl: page }] })
    const slates = { '2026-12-07': slate('2026-12-07', [{ key: 'football', matches: [m] }]) }
    const store = {
      getClient: async () => {}, closeStore: async () => {},
      listDates: async () => ['2026-12-07'],
      getSlate: async (d) => clone(slates[d]),
      saveSlate: async (d, s) => { slates[d] = s },
    }
    const collect = async () => ({ results: new Map(), list: [], fixtures: [], report: { oddsapi: 0, overrides: 0, footballdata: 0, thesportsdb: 0, errors: [] } })
    const fetchHtml = vi.fn(async () => '<td id="loadresult" class="score"><div class="resultitle">6 - 1</div><div class="timeresult">FT</div></td>')
    const out = await run({ dataDir, store: partial(store), collect: partial(collect), fetchHtml, now: () => new Date('2026-12-08T06:00:00Z'), log: partial(silent) })
    expect(out.settled).toBe(1)
    expect(fetchHtml).toHaveBeenCalledWith(page)
    expect(slates['2026-12-07'].sports[0].matches[0].result).toMatchObject({ status: 'won', score: '6-1', source: 'SoccerVital' })
  })

  it('go-live review (2026-12-22): under SOURCE_TERMS=enforce settlement reads no SoccerVital page', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'bp-settle-'))
    const page = 'https://www.soccervital.com/sevilla-vs-malaga-soccer-prediction-jggaagjja.html'
    const m = match({ id: 'sev-mal', home: 'Sevilla', away: 'Malaga', kickoffUtc: '2026-12-07T20:00:00.000Z', tips: [{ ...tip('sv', 'Match Result', 'Sevilla to win'), sourceUrl: page }] })
    const slates = { '2026-12-07': slate('2026-12-07', [{ key: 'football', matches: [m] }]) }
    const store = {
      getClient: async () => {}, closeStore: async () => {},
      listDates: async () => ['2026-12-07'],
      getSlate: async (d) => clone(slates[d]),
      saveSlate: async (d, s) => { slates[d] = s },
    }
    const collect = async () => ({ results: new Map(), list: [], fixtures: [], report: { oddsapi: 0, overrides: 0, footballdata: 0, thesportsdb: 0, errors: [] } })
    const fetchHtml = vi.fn(async () => '<td id="loadresult" class="score"><div class="resultitle">6 - 1</div><div class="timeresult">FT</div></td>')
    const out = await run({ dataDir, store: partial(store), collect: partial(collect), fetchHtml, env: { SOURCE_TERMS: 'enforce' }, now: () => new Date('2026-12-08T06:00:00Z'), log: partial(silent) })
    expect(fetchHtml).not.toHaveBeenCalled()
    expect(out.settled).toBe(0)
  })

  it('IMP-24-3 SoccerVital pages are read oldest slate first, so the newest slate cannot use up the page budget', async () => {
    const { SV_PAGES_PER_RUN } = await import('../../scripts/lib/soccervital-results.mjs')
    const dataDir = await mkdtemp(join(tmpdir(), 'bp-settle-'))
    const page = (d, i) => `https://www.soccervital.com/m${i}-vs-n${i}-soccer-prediction-${d}.html`
    // Team names in letters only: name matching ignores digits, so numbered names would collide.
    const word = (i) => String.fromCharCode(97 + Math.floor(i / 26), 97 + (i % 26))
    const team = (d, side, i) => `${d.endsWith('08') ? 'Old' : 'New'} ${side} ${word(i)}`
    const day = (d, n) => slate(d, [{ key: 'football', matches: Array.from({ length: n }, (_, i) => match({ id: `${d}-${i}`, home: team(d, 'Rovers', i), away: team(d, 'United', i), kickoffUtc: null, tips: [{ ...tip('sv', 'Match Result', `${team(d, 'Rovers', i)} to win`), sourceUrl: page(d, i) }] })) }])
    // The newest slate alone has more pages than one run may read; none of them is final yet.
    const slates = { '2026-12-10': day('2026-12-10', SV_PAGES_PER_RUN + 5), '2026-12-08': day('2026-12-08', 2) }
    const store = {
      getClient: async () => {}, closeStore: async () => {},
      listDates: async () => ['2026-12-10', '2026-12-08'], // newest first, as the store lists them
      getSlate: async (d) => clone(slates[d]),
      saveSlate: async (d, s) => { slates[d] = s },
    }
    const collect = async () => ({ results: new Map(), list: [], fixtures: [], report: { oddsapi: 0, overrides: 0, footballdata: 0, thesportsdb: 0, errors: [] } })
    const FT = '<div class="resultitle">2 - 0</div><div class="timeresult">FT</div>'
    const fetchHtml = vi.fn(async (u) => (u.includes('2026-12-08') ? FT : '<div class="timeresult">21:00</div>'))
    const out = await run({ dataDir, store: partial(store), collect: partial(collect), fetchHtml, now: () => new Date('2026-12-11T06:00:00Z'), log: partial(silent) })
    expect(out.settled).toBe(2)
    expect(slates['2026-12-08'].sports[0].matches.every((m) => m.result?.score === '2-0')).toBe(true)
    // the SoccerVital page budget still holds (Statarea date pages, I-24, are counted apart)
    expect(fetchHtml.mock.calls.filter(([u]) => u.includes('soccervital.com'))).toHaveLength(SV_PAGES_PER_RUN)
  })

  it('IMP-24-7 with STATAREA_RESULTS=1 a match only Statarea lists is settled from its date page; a play-off match is not; off by default', async () => {
    const { readFileSync } = await import('node:fs')
    const PAGE = readFileSync(new URL('./fixtures/statarea-results.html', import.meta.url), 'utf8')
    const dataDir = await mkdtemp(join(tmpdir(), 'bp-settle-'))
    const sa = (id, home, away, pick, league) => match({ id, home, away, league, kickoffUtc: null, tips: [{ ...tip('sa', 'Match Result', pick), sourceUrl: 'https://www.statarea.com/predictions/date/2026-12-08' }] })
    const slates = { '2026-12-08': slate('2026-12-08', [{ key: 'football', matches: [
      sa('aek', 'Aek Athens', 'Galatasaray', 'Galatasaray to win', 'INTERNATIONAL - CHAMPIONS LEAGUE'),
      sa('kol', 'Kolkheti Poti', 'Iberia 1999 II', 'Kolkheti Poti to win', 'GEORGIA - EROVNULI LIGA 2 RELEGATION/PROMOTION PLAYOFFS'),
    ] }]) }
    const store = {
      getClient: async () => {}, closeStore: async () => {},
      listDates: async () => ['2026-12-08'],
      getSlate: async (d) => clone(slates[d]),
      saveSlate: async (d, s) => { slates[d] = s },
    }
    const collect = async () => ({ results: new Map(), list: [], fixtures: [], report: { oddsapi: 0, overrides: 0, footballdata: 0, thesportsdb: 0, errors: [], fdChecked: true, fdTo: '2026-12-10' } })
    const fetchHtml = vi.fn(async (u) => (u === 'https://www.statarea.com/predictions/date/2026-12-08' ? PAGE : ''))
    const off = await run({ dataDir, store: partial(store), collect: partial(collect), fetchHtml, env: {}, now: () => new Date('2026-12-09T09:00:00Z'), log: partial(silent) })
    expect(off.settled).toBe(0) // off by default: Statarea states no match status (I-24 rule)
    expect(fetchHtml.mock.calls.some(([u]) => u.includes('statarea'))).toBe(false)
    const out = await run({ dataDir, store: partial(store), collect: partial(collect), fetchHtml, env: { STATAREA_RESULTS: '1' }, now: () => new Date('2026-12-09T09:00:00Z'), log: partial(silent) })
    expect(out.settled).toBe(1)
    const [aek, kol] = slates['2026-12-08'].sports[0].matches
    expect(aek.result).toMatchObject({ status: 'lost', score: '3-3', source: 'Statarea' }) // "Aek Athens" matches Statarea's "AEK Athens"
    expect(kol.result).toBeFalsy() // extra time possible: its score is not used
    expect(kol.resultSource).toMatchObject({ provider: null })
  })
})

describe('settle archives the graded predictions (Phase 3, iteration 50)', () => {
  it('writes each loaded day\'s ledger rows, an empty list for a day with none graded', async () => {
    const slates = {
      '2026-12-05': slate('2026-12-05', [{ key: 'football', matches: [sm('Nottm Forest', 'Brighton', 'Brighton to win')] }]),
      '2026-12-07': slate('2026-12-07', [{ key: 'football', matches: [sm('Arsenal', 'Chelsea', 'Arsenal to win')] }]),
    }
    const archive = new Map()
    const store = {
      getClient: async () => {}, closeStore: async () => {},
      // 2026-12-01 is listed but its slate has expired: its archived rows are left alone.
      listDates: async () => ['2026-12-07', '2026-12-05', '2026-12-01'],
      getSlate: async (d) => (slates[d] ? clone(slates[d]) : null),
      saveSlate: async (d, s) => { slates[d] = s },
      saveLedgerDay: async (d, rows) => { archive.set(d, rows) },
    }
    const collect = async () => ({
      results: new Map(),
      list: [{ home: 'Nottingham Forest FC', away: 'Brighton & Hove Albion FC', hg: 0, ag: 1, date: '2026-12-05' }],
      report: { oddsapi: 0, overrides: 0, footballdata: 1, thesportsdb: 0, errors: [] },
    })
    const lines = []
    await run({ dataDir: null, store: partial(store), collect: partial(collect), log: partial({ log: (m) => lines.push(m), warn: () => {} }) })
    expect([...archive.keys()].sort()).toEqual(['2026-12-05', '2026-12-07'])
    expect(archive.get('2026-12-07')).toEqual([])
    expect(archive.get('2026-12-05')).toEqual([expect.objectContaining({ date: '2026-12-05', source: 'sm', grade: 'won', odds: null, fixture: expect.any(String) })])
    expect(lines.some((m) => /archived the graded predictions of 2 day/.test(m))).toBe(true)
  })

  it('never fails the run over the archive, and skips a store without one', async () => {
    const day = slate('2026-12-05', [{ key: 'football', matches: [sm('Arsenal', 'Chelsea', 'Arsenal to win')] }])
    const warn = vi.fn()
    expect(await archiveLedger({ saveLedgerDay: async () => { throw new Error('READONLY') } }, [day], { warn })).toBeNull()
    expect(warn.mock.calls[0][0]).toMatch(/could not archive the graded predictions \(READONLY\)/)
    expect(await archiveLedger({}, [day], { warn })).toBeNull()
  })
})
