import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseOpenLigaMatches, openLigaResults, englishName, OPENLIGADB_LEAGUES, OPENLIGADB_UA } from '../../scripts/lib/openligadb.mjs'
import { lookup } from '../../scripts/lib/settlement.mjs'
import { markResultSources } from '../../shared/coverage.mjs'
import { match, tip, slate, clone, partial } from '../fixtures.mjs'
import { collectResults } from '../../scripts/lib/results.mjs'
import { run } from '../../scripts/settle.mjs'
import { stubNetwork } from './net.mjs'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Recorded from https://api.openligadb.de/getmatchdata/uel2026/2026 on 2026-12-11 (icons dropped).
const UEL = JSON.parse(readFileSync(new URL('./fixtures/openligadb-uel2026.json', import.meta.url), 'utf8'))
const NOW = new Date('2026-12-11T08:00:00Z')
const TZ = 'Africa/Johannesburg'

describe('I-24 OpenLigaDB as a result source', () => {
  it('IMP-24-22 every score carries its source through lookup into the stored result', async () => {
    const { createResultsMap } = await import('../../scripts/lib/results.mjs')
    const { settleMatch } = await import('../../scripts/lib/settlement.mjs')
    const { map, list, put } = createResultsMap()
    put('Napoli', 'Juventus', 2, 0, '2026-12-10', 'football-data.org')
    put('Real Sociedad', 'Torreense', 3, 2, '2026-12-10', 'OpenLigaDB')
    expect(lookup(map, 'Napoli', 'Juventus')).toEqual({ hg: 2, ag: 0, source: 'football-data.org' })
    expect(lookup(map, 'Juventus', 'Napoli')).toEqual({ hg: 0, ag: 2, source: 'football-data.org' }) // reversed
    expect(lookup(new Map(), 'Real Sociedad', 'SC Torreense', { list, date: '2026-12-10' })).toEqual({ hg: 3, ag: 2, source: 'OpenLigaDB' }) // by name variant
    const m = match({ home: 'Napoli', away: 'Juventus', tips: [tip('sm', 'Match Result', 'Napoli to win')] })
    settleMatch(m, lookup(map, 'Napoli', 'Juventus'), '2026-12-11T00:00:00.000Z')
    expect(m.result).toMatchObject({ status: 'won', score: '2-0', source: 'football-data.org' })
    const old = match({ home: 'A', away: 'B', tips: [tip('sm', 'Match Result', 'A to win')] })
    settleMatch(old, { hg: 1, ag: 0 }, '2026-12-11T00:00:00.000Z')
    expect(old.result).not.toHaveProperty('source') // a score without a source records none
  })

  it('IMP-24-15 takes the final score ("Endergebnis") of finished matchday games only, dated by the local kick-off date', () => {
    const { finals, fixtures } = parseOpenLigaMatches(UEL, { competition: 'Europa League', now: NOW, tz: TZ })
    expect(fixtures).toHaveLength(8) // every match is listed, finished or not
    expect(finals).toHaveLength(7) // 21 Jan is not played yet
    expect(finals).toContainEqual({ home: 'Benfica Lisbon', away: 'OFI Crete', hg: 6, ag: 1, date: '2026-12-10' })
    expect(finals).toContainEqual({ home: 'Olympiacos Piraeus', away: 'AC Milan', hg: 2, ag: 4, date: '2026-11-26' })
    expect(finals.find((f) => f.home === 'Bayer 04 Leverkusen')).toMatchObject({ hg: 4, ag: 0 }) // half time was 1-0
  })

  it('IMP-24-16 never takes a score that is not a 90-minute final: unfinished, a knockout round, extra time or penalties recorded, or a kick-off still ahead', () => {
    const base = UEL.find((m) => m.team1.teamName === 'Benfica Lissabon')
    const v = (over) => [{ ...structuredClone(base), ...over }]
    const p = (ms) => parseOpenLigaMatches(ms, { competition: 'Europa League', now: NOW, tz: TZ }).finals
    expect(p(v({}))).toHaveLength(1)
    expect(p(v({ matchIsFinished: false }))).toEqual([])
    expect(p(v({ group: { groupName: 'Achtelfinale' } }))).toEqual([])
    expect(p(v({ matchResults: [...base.matchResults, { resultName: 'nach Verlängerung', pointsTeam1: 7, pointsTeam2: 1 }] }))).toEqual([])
    expect(p(v({ matchResults: [...base.matchResults, { resultName: 'Elfmeterschießen', pointsTeam1: 7, pointsTeam2: 1 }] }))).toEqual([])
    expect(p(v({ matchResults: base.matchResults.filter((r) => r.resultName !== 'Endergebnis') }))).toEqual([])
    expect(p(v({ matchDateTimeUTC: '2026-12-11T19:00:00Z' }))).toEqual([]) // "finished" before kick-off: bad data
  })

  it('IMP-24-17 German place names become English, so the slate\'s names match', () => {
    expect(englishName('Sparta Prag')).toBe('Sparta Prague')
    expect(englishName('Roter Stern Belgrad')).toBe('Red Star Belgrade')
    expect(englishName('FC Bayern München')).toBe('FC Bayern Munich')
    expect(englishName('Inter Mailand')).toBe('Inter Milan')
    expect(englishName('Rapid Wien')).toBe('Rapid Vienna')
    expect(englishName('Celtic Glasgow')).toBe('Celtic Glasgow') // unchanged
    const { finals } = parseOpenLigaMatches(UEL, { competition: 'Europa League', now: NOW, tz: TZ })
    const list = finals
    const results = new Map()
    const at = (h, a) => lookup(results, h, a, { list, date: '2026-12-10' })
    // the slate's own spellings of the uncovered 10 Dec matches (local Redis, 2026-12-11)
    expect(at('Benfica', 'OFI Crete')).toEqual({ hg: 6, ag: 1 })
    expect(at('B Leverkusen', 'Besiktas')).toEqual({ hg: 4, ag: 0 })
    expect(at('FC Salzburg', 'Sparta Prague')).toEqual({ hg: 1, ag: 0 })
    expect(at('Nk Celje', 'Olympiacos')).toEqual({ hg: 1, ag: 1 })
    expect(at('Lyon', 'Union Sg')).toEqual({ hg: 2, ag: 2 })
    expect(at('Stade Rennais', 'Dinamo Zagreb')).toEqual({ hg: 2, ag: 1 })
  })

  it('IMP-24-18 fetches each league once with an identifying user agent, and records a failure without stopping', async () => {
    const fetchJson = vi.fn(async (/** @type {string} */ url, /** @type {{ headers: Record<string, string> }} */ _opts) => { if (url.includes('uecl')) throw Object.assign(new Error('HTTP 503'), { status: 503 }); return url.includes('/uel2026/') ? UEL : [] })
    const report = { errors: [] }
    const out = await openLigaResults({ fetchJson, now: NOW, tz: TZ, report })
    expect(fetchJson).toHaveBeenCalledTimes(OPENLIGADB_LEAGUES.length)
    for (const [url, opts] of fetchJson.mock.calls) {
      expect(url).toMatch(/^https:\/\/api\.openligadb\.de\/getmatchdata\/[a-z0-9]+\/\d{4}$/)
      expect(opts?.headers['User-Agent']).toBe(OPENLIGADB_UA)
    }
    expect(OPENLIGADB_UA).toMatch(/^BetPredict\/\S+ \(\+https:\/\//)
    expect(out.finals).toHaveLength(7)
    expect(out.fixtures.every((f) => f.competition)).toBe(true)
    expect(report.errors).toEqual([expect.stringMatching(/^openligadb uecl2026: HTTP 503/)])
    expect(report.olChecked).toBe(true) // at least one league answered
  })

  it('IMP-24-19 coverage marks a match OpenLigaDB lists as listed by OpenLigaDB', () => {
    const { fixtures } = parseOpenLigaMatches(UEL, { competition: 'Europa League', now: NOW, tz: TZ })
    const m = match({ id: 'ben', home: 'Benfica', away: 'OFI Crete', league: 'Europa League', kickoffUtc: '2026-12-10T20:00:00.000Z', tips: [tip('sk', 'Match Result', 'Benfica to win')] })
    const none = match({ id: 'x', home: 'Auckland', away: 'Sydney', kickoffUtc: '2026-12-10T08:00:00.000Z', tips: [tip('sk', 'Match Result', 'Sydney to win')] })
    const s = slate('2026-12-10', [{ key: 'football', matches: [m, none] }])
    markResultSources(s, { fixtures: [], fdChecked: true, fdTo: '2026-12-12', openLiga: fixtures }, NOW)
    expect(s.sports[0].matches[0].resultSource).toMatchObject({ provider: 'OpenLigaDB', competition: 'Europa League' })
    expect(s.sports[0].matches[1].resultSource).toMatchObject({ provider: null })
  })

  it('IMP-24-20 collectResults asks OpenLigaDB, and settle grades and marks a Europa League match only it lists', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const net = stubNetwork([[/api\.openligadb\.de\/getmatchdata\/uel2026\/2026$/, UEL], [/api\.openligadb\.de/, []], [/eventsday/, { events: [] }]])
    const collected = await collectResults(['2026-12-10'], { env: { SLATE_TZ: TZ }, now: NOW })
    expect(net.mock.calls.filter(([u]) => String(u).includes('openligadb'))).toHaveLength(OPENLIGADB_LEAGUES.length)
    expect(collected.report.openligadb).toBe(7)
    expect(collected.olFixtures).toHaveLength(8)
    const ben = match({ id: 'ben', home: 'Benfica', away: 'OFI Crete', league: 'Europa League', kickoffUtc: '2026-12-10T20:00:00.000Z', tips: [tip('sk', 'Match Result', 'Benfica to win')] })
    const slates = { '2026-12-10': slate('2026-12-10', [{ key: 'football', matches: [ben] }]) }
    const store = partial({ getClient: async () => {}, closeStore: async () => {}, listDates: async () => ['2026-12-10'], getSlate: async (d) => clone(slates[d]), saveSlate: async (d, x) => { slates[d] = x }, saveLedgerDay: async () => {} })
    const dataDir = await mkdtemp(join(tmpdir(), 'bp-ol-'))
    const out = await run({ dataDir, store, collect: async () => ({ ...collected, report: { ...collected.report, fdChecked: true, fdTo: '2026-12-12' } }), fetchHtml: async () => '', env: {}, now: () => NOW, log: partial({ log: () => {}, warn: () => {} }) })
    expect(out.settled).toBe(1)
    const m = slates['2026-12-10'].sports[0].matches[0]
    expect(m.result).toMatchObject({ status: 'won', score: '6-1', source: 'OpenLigaDB' }) // IMP-24-23
  })
})
