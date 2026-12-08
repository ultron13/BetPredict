// I-14 (user request 2026-12-08): SoccerVital (www.soccervital.com) as a prediction source.
// Checked 2026-12-08: robots.txt disallows only /thisgo/ for every agent; the terms (last
// modified 20/05/2021) say users may not "reproduce, duplicate, copy … any portion of the
// Service". Told this, the user chose to build it and switch it on (personal use).
// The day page lists each match with a kick-off (UTC: UEFA's 21:00 CET slot is shown as
// 20:00, the Championship's 19:45 GMT as 19:45), a 1X2 tip, an Over/Under 2.5 tip and a
// predicted score. Its 1 / X / 2 odds are not used (it does not say whose prices they are);
// Double Chance tips (1X, X2) are not taken (settlement does not grade that market).
import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseSoccerVital, scrapeSoccerVital, soccerVitalUrl, SOCCERVITAL_URL, tipsFromProvider, SPORTS } from '../../scripts/lib/providers.mjs'
import { sourceById, sourceGate } from '../../shared/sources.mjs'
import { SOURCES as SLATE_SOURCES, mergeFootballExtras, buildSportMatches } from '../../scripts/lib/slate.mjs'
import { sourceKind } from '../../shared/predictions.mjs'
import { PROVIDERS, linkLabel } from '../../src/lib/catalog.js'
import { stubNetwork } from './net.mjs'

const PAGE = readFileSync(new URL('./fixtures/soccervital-games.html', import.meta.url), 'utf8') // the 08-12-2026 page, trimmed
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('I-14 SoccerVital', () => {
  it('IMP-14-1 parses the day page: teams, competition, UTC kick-off, 1X2 tip, goals tip and predicted score', () => {
    const { date, rows } = parseSoccerVital(PAGE)
    expect(date).toBe('2026-12-08')
    expect(rows).toHaveLength(21)
    const by = (h) => rows.find((r) => r.home === h)
    expect(by('Barcelona')).toEqual({
      home: 'Barcelona', away: 'Manchester City', league: 'UEFA Champions League', kickoffUtc: '2026-12-08T20:00:00.000Z',
      tip: '1', goals: 'O', hg: 4, ag: 2, link: 'https://www.soccervital.com/barcelona-vs-manchester-city-soccer-prediction-jggaaga59.html',
    })
    expect(by('Viking')).toMatchObject({ tip: 'X', goals: 'O', hg: 2, ag: 2, kickoffUtc: '2026-12-08T17:45:00.000Z' })
    expect(by('Wrexham')).toMatchObject({ league: 'England Championship', tip: '1', goals: 'U', hg: 1, ag: 0, kickoffUtc: '2026-12-08T19:45:00.000Z' })
    expect(by('Bayern München')).toMatchObject({ away: 'Slavia Praha' }) // entities and non-ASCII kept
    expect(by('Aston Villa')).toMatchObject({ tip: 'X2' }) // kept here; dropped when tips are made
    expect(parseSoccerVital('<p>nothing</p>')).toEqual({ date: null, rows: [] })
  })

  it('IMP-14-2 the page URL for a date', () => {
    expect(soccerVitalUrl('2026-12-08')).toBe(`${SOCCERVITAL_URL}/soccer-games/?date=08-12-2026`)
  })

  it('IMP-14-3 scrapes the matches of the local slate date that have not kicked off, with stated tips only', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const f = stubNetwork([[`${SOCCERVITAL_URL}/soccer-games/?date=08-12-2026`, PAGE], [SOCCERVITAL_URL, '<p>no games</p>']])
    const now = new Date('2026-12-08T17:00:00Z') // 19:00 in Johannesburg
    const { map, report } = await scrapeSoccerVital('2026-12-08', { now })
    // both UTC days that overlap the local date are read
    expect(f.mock.calls.map(([u]) => String(u)).sort()).toEqual([soccerVitalUrl('2026-12-07'), soccerVitalUrl('2026-12-08')].sort())
    const homes = [...map.values()].map((e) => e.home)
    // gone: Al Hussein (16:00 UTC, already started), La Fama (00:30 UTC, started);
    // next local day: Peru 23:00 UTC and Colombia 22:45 UTC are 01:00 / 00:45 on 9 Dec in SA
    expect(homes).not.toContain('Al Hussein')
    expect(homes).not.toContain('La Fama')
    expect(homes).not.toContain('Universitario')
    expect(homes).not.toContain('Real Cartagena')
    expect(homes).toContain('Viking')
    expect(report).toMatchObject({ status: 'ok', count: map.size })
    expect(map.size).toBe(17)
    const barca = [...map.values()].find((e) => e.home === 'Barcelona')
    expect(barca).toMatchObject({ source: 'sv', hg: 4, ag: 2, league: 'UEFA Champions League', kickoffUtc: '2026-12-08T20:00:00.000Z', kickoff: '20:00', link: 'https://www.soccervital.com/barcelona-vs-manchester-city-soccer-prediction-jggaaga59.html' })
    expect(barca.extra).toEqual([
      { market: 'Match Result', pick: 'Barcelona to win', odds: null, oddsKind: null, confidence: null },
      { market: 'Total Goals', pick: 'Over 2.5', odds: null, oddsKind: null, confidence: null },
    ])
    const villa = [...map.values()].find((e) => e.home === 'Aston Villa')
    expect(villa.extra).toEqual([{ market: 'Total Goals', pick: 'Over 2.5', odds: null, oddsKind: null, confidence: null }]) // X2: no result tip
    expect([...map.values()].find((e) => e.home === 'Viking').extra[0].pick).toBe('Draw')
    // the score becomes a Correct Score tip next to the stated ones
    expect(tipsFromProvider(barca, 'Barcelona', 'Manchester City').map((t) => [t.market, t.pick])).toEqual([
      ['Match Result', 'Barcelona to win'], ['Total Goals', 'Over 2.5'], ['Correct Score', '4-2'],
    ])
  })

  it('IMP-14-4 a page for another date is ignored, and a failure becomes the report', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubNetwork([[SOCCERVITAL_URL, PAGE]]) // every URL answers with the 8 Dec page
    const { report } = await scrapeSoccerVital('2026-12-10', { now: new Date('2026-12-09T23:00:00Z') })
    expect(report).toMatchObject({ status: 'empty', count: 0 })
    stubNetwork([[SOCCERVITAL_URL, { status: 503, body: '' }]])
    expect((await scrapeSoccerVital('2026-12-08', { now: new Date('2026-12-08T10:00:00Z') })).report.status).toBe('error')
  })

  it('IMP-14-5 is registered with what was checked and the user\'s decision, enabled, labelled, and shown on Data sources', () => {
    const s = sourceById('sv')
    expect(s).toMatchObject({ role: 'expert', kind: 'scrape', sports: ['football'], url: SOCCERVITAL_URL, tipSources: ['sv'] })
    expect(s.robots).toMatch(/\/thisgo\//)
    expect(s.terms).toMatch(/reproduce, duplicate, copy/)
    expect(s.terms).toMatch(/user chose/)
    expect(sourceGate('sv')).toBe('enabled')
    expect(SLATE_SOURCES.sv).toMatchObject({ name: 'SoccerVital', url: SOCCERVITAL_URL })
    expect(sourceKind('sv')).toBe('expert')
    expect(PROVIDERS.find((p) => p.id === 'sv')).toMatchObject({ reportKey: 'sv', tipSources: ['sv'] })
    expect(linkLabel('https://www.soccervital.com/x.html')).toBe('SoccerVital')
  })

  it('IMP-14-6 SoccerVital tips join the same fixture from another source and set its kick-off', () => {
    const { rows } = parseSoccerVital(PAGE)
    const r = rows.find((x) => x.home === 'Barcelona')
    const sv = new Map([['barcelona|manchester city', { source: 'sv', hg: r.hg, ag: r.ag, home: r.home, away: r.away, link: r.link, league: r.league, kickoffUtc: r.kickoffUtc, kickoff: '20:00', extra: [{ market: 'Match Result', pick: 'Barcelona to win', odds: null, oddsKind: null, confidence: null }] }]])
    const extras = mergeFootballExtras([sv], tipsFromProvider, '2026-12-08')
    const fixtures = [{ slug: 'barcelona-vs-manchester-city', home: 'Barcelona', away: 'Manchester City', kickoff: 'TBD', link: 'https://www.bettingexpert.com/football/barcelona-vs-manchester-city' }]
    const [m] = buildSportMatches(SPORTS[0], fixtures, extras, '2026-12-08')
    expect(m.hasExpert).toBe(true)
    expect(m.tips.filter((t) => t.source === 'sv').map((t) => t.market)).toEqual(['Match Result', 'Correct Score'])
    expect(m.kickoffUtc).toBe('2026-12-08T20:00:00.000Z')
  })
})
