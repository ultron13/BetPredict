// FRESH-02 and the settlement regressions found on 2026-12-07: SportsMole short names never
// matched result-source names, football-data.org was not a result source, and the settle
// run must grade every retained slate (not only today's) and rewrite its history file.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lookup, settleSlate } from '../../scripts/lib/settlement.mjs'
import { collectResults, createResultsMap, dateWindows, footballDataResults } from '../../scripts/lib/results.mjs'
import { run } from '../../scripts/settle.mjs'
import { stubNetwork } from './net.mjs'
import { tip, match, slate, clone } from '../fixtures.mjs'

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
        { status: 'FINISHED', utcDate: '2026-12-05T22:30:00Z', homeTeam: { name: 'Celtic FC' }, awayTeam: { name: 'St Johnstone FC' }, score: { fullTime: { home: 4, away: 0 } } },
        { status: 'POSTPONED', utcDate: '2026-12-05T15:00:00Z', homeTeam: { name: 'A' }, awayTeam: { name: 'B' }, score: { fullTime: { home: null, away: null } } },
        { status: 'FINISHED', utcDate: '2026-12-05T15:00:00Z', homeTeam: { name: 'C' }, awayTeam: { name: 'D' } },
      ] }), { status: 200 })
    })
    const { put, list } = createResultsMap()
    expect(await footballDataResults(['2026-12-05', '2026-12-04'], put, { apiKey: 'k', fetchImpl })).toBe(1)
    expect(calls).toEqual([{ url: 'https://api.football-data.org/v4/matches?dateFrom=2026-12-04&dateTo=2026-12-06&status=FINISHED', token: 'k' }])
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
    expect(on.list).toEqual([])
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
    const out = await run({ dataDir, store, collect, log: { log: () => {}, warn } })
    expect(out).toEqual({ settled: 1, backfilled: 0, days: 2 })
    expect(saved).toEqual(['2026-12-05'])
    const hist = JSON.parse(await readFile(join(dataDir, 'history', '2026-12-05.json'), 'utf8'))
    expect(hist.sports[0].matches[0].result).toMatchObject({ status: 'won', score: '0-1' })
    const dates = JSON.parse(await readFile(join(dataDir, 'dates.json'), 'utf8'))
    expect(dates.find((d) => d.date === '2026-12-05')).toMatchObject({ won: 1 })
    expect(warn.mock.calls.some(([m]) => /result-source error/.test(m))).toBe(true)
  })

  it('says so when no slate exists yet', async () => {
    const store = { getClient: async () => {}, closeStore: async () => {}, listDates: async () => [], getSlate: async () => null, saveSlate: async () => {} }
    expect(await run({ store, log: silent })).toEqual({ settled: 0, backfilled: 0, days: 0 })
  })
})
