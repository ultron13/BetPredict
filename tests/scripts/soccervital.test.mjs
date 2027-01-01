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
import { linkLabel } from '../../src/lib/catalog.js'
import { PROVIDERS } from '../../src/lib/providers.js'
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
    expect(report.listed).toBeGreaterThanOrEqual(map.size)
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
    expect(report.listed).toBe(0) // nothing listed for the day: still a candidate for drift
    stubNetwork([[SOCCERVITAL_URL, { status: 503, body: '' }]])
    expect((await scrapeSoccerVital('2026-12-08', { now: new Date('2026-12-08T10:00:00Z') })).report.status).toBe('error')
  })

  it('late in the day every listed match has kicked off: empty, with the count listed (live 2026-12-13)', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubNetwork([[`${SOCCERVITAL_URL}/soccer-games/?date=08-12-2026`, PAGE], [SOCCERVITAL_URL, '<p>no games</p>']])
    const { map, report } = await scrapeSoccerVital('2026-12-08', { now: new Date('2026-12-08T21:59:00Z') })
    expect(map.size).toBe(0)
    expect(report.status).toBe('empty')
    expect(report.listed).toBeGreaterThan(0)
    expect(report.note).toBe(`All ${report.listed} of the day's listed matches have kicked off`)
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

describe('I-15 per-source provenance and SoccerVital results', () => {
  it('IMP-15-1 regression: on a match several sources cover, each tip links to the page of the source that published it', () => {
    const e = (source, link, pick) => ({ source, hg: null, ag: null, home: 'Benevento', away: 'Padova', link, extra: [{ market: 'Match Result', pick, odds: null, oddsKind: null, confidence: null }] })
    const extras = mergeFootballExtras([
      new Map([['benevento|padova', e('sa', 'https://www.statarea.com/predictions/date/2026-12-08', 'Benevento to win')]]),
      new Map([['benevento|padova', e('sv', 'https://www.soccervital.com/benevento-vs-padova-soccer-prediction-jggaaga86.html', 'Benevento to win')]]),
    ], tipsFromProvider, '2026-12-08')
    const [m] = buildSportMatches(SPORTS[0], [{ slug: 'benevento-vs-padova', home: 'Benevento', away: 'Padova', kickoff: '11:30', link: 'x' }], extras, '2026-12-08')
    expect(m.tips.map((t) => [t.source, t.sourceUrl])).toEqual([
      ['sa', 'https://www.statarea.com/predictions/date/2026-12-08'],
      ['sv', 'https://www.soccervital.com/benevento-vs-padova-soccer-prediction-jggaaga86.html'],
    ])
  })
})

describe('I-15 SoccerVital final scores', async () => {
  const { parseSoccerVitalFinal, soccerVitalFinals, SV_SETTLE_AFTER_MS } = await import('../../scripts/lib/soccervital-results.mjs')
  const { tip, match, slate } = await import('../fixtures.mjs')
  const FT = readFileSync(new URL('./fixtures/soccervital-match-ft.html', import.meta.url), 'utf8')
  const UPCOMING = readFileSync(new URL('./fixtures/soccervital-match-upcoming.html', import.meta.url), 'utf8')
  const svTip = (pick, url) => ({ ...tip('sv', 'Match Result', pick), sourceUrl: url })

  it('IMP-15-2 reads a final score only from a page that says FT', () => {
    expect(parseSoccerVitalFinal(FT)).toEqual({ hg: 6, ag: 1 }) // Sevilla 6 - 1 Malaga, 7 Dec
    expect(parseSoccerVitalFinal(UPCOMING)).toBeNull() // empty score, "17:45"
    expect(parseSoccerVitalFinal('<div class="resultitle">1 - 1</div><div class="timeresult">HT</div>')).toBeNull()
    expect(parseSoccerVitalFinal('junk')).toBeNull()
  })

  it('IMP-15-3 checks only unsettled football matches with a SoccerVital page, long enough after kick-off, within a budget', async () => {
    const url = (s) => `https://www.soccervital.com/${s}-soccer-prediction-x.html`
    const done = match({ id: 'a', home: 'Sevilla', away: 'Malaga', kickoffUtc: '2026-12-07T20:00:00.000Z', tips: [svTip('Sevilla to win', url('sevilla-vs-malaga'))] })
    const soon = match({ id: 'b', home: 'Viking', away: 'Feyenoord', kickoffUtc: '2026-12-08T17:45:00.000Z', tips: [svTip('Draw', url('viking-vs-feyenoord'))] })
    const settled = match({ id: 'c', home: 'P', away: 'Q', kickoffUtc: '2026-12-07T12:00:00.000Z', result: { status: 'won', score: '1-0' }, tips: [svTip('P to win', url('p-vs-q'))] })
    const other = match({ id: 'd', home: 'R', away: 'S', kickoffUtc: '2026-12-07T12:00:00.000Z', tips: [{ ...tip('sa', 'Match Result', 'R to win'), sourceUrl: 'https://www.statarea.com/predictions/date/2026-12-07' }] })
    const noTime = match({ id: 'e', home: 'T', away: 'U', kickoffUtc: null, tips: [svTip('T to win', url('t-vs-u'))] })
    const broken = match({ id: 'f', home: 'V', away: 'W', kickoffUtc: '2026-12-07T12:00:00.000Z', tips: [svTip('V to win', url('v-vs-w'))] })
    const s = slate('2026-12-07', [{ key: 'football', matches: [done, soon, settled, other, noTime, broken] }])
    const fetchHtml = vi.fn(async (u) => { if (u.includes('v-vs-w')) throw new Error('HTTP 503'); return u.includes('sevilla') ? FT : UPCOMING })
    const now = new Date('2026-12-08T18:00:00Z') // Viking v Feyenoord kicked off 15 min ago
    expect(SV_SETTLE_AFTER_MS).toBe(135 * 60_000)
    const budget = { left: 10 }
    const out = await soccerVitalFinals(s, { fetchHtml, now, budget })
    expect(out).toEqual([{ home: 'Sevilla', away: 'Malaga', hg: 6, ag: 1, date: '2026-12-07' }])
    // I-24: the 7 Dec day is over, so the match with no kick-off is read too (its page is not final).
    expect(fetchHtml.mock.calls.map(([u]) => u).sort()).toEqual([url('sevilla-vs-malaga'), url('t-vs-u'), url('v-vs-w')])
    expect(budget.left).toBe(7)
    // an exhausted budget fetches nothing
    fetchHtml.mockClear()
    expect(await soccerVitalFinals(s, { fetchHtml, now, budget: { left: 0 } })).toEqual([])
    expect(fetchHtml).not.toHaveBeenCalled()
  })

  it('IMP-24-1 a match with no kick-off is read once its slate day is over, for a few days only', async () => {
    const { SV_NO_KICKOFF_DAYS } = await import('../../scripts/lib/soccervital-results.mjs')
    expect(SV_NO_KICKOFF_DAYS).toBe(3)
    const url = 'https://www.soccervital.com/aek-athens-fc-vs-galatasaray-soccer-prediction-x.html'
    const s = slate('2026-12-08', [{ key: 'football', matches: [match({ id: 'a', home: 'Aek Athens', away: 'Galatasaray', kickoffUtc: null, tips: [svTip('Draw', url)] })] }])
    const run = async (iso) => {
      const fetchHtml = vi.fn(async () => FT)
      const out = await soccerVitalFinals(s, { fetchHtml, now: new Date(iso), budget: { left: 5 } })
      return { calls: fetchHtml.mock.calls.length, out }
    }
    // 8 Dec 23:30 in Johannesburg (21:30 UTC): the slate day is not over, so not read yet.
    expect(await run('2026-12-08T21:30:00Z')).toEqual({ calls: 0, out: [] })
    // 9 Dec 00:30 local: the day is over; a page that says FT settles it, dated by its slate.
    expect(await run('2026-12-08T22:30:00Z')).toEqual({ calls: 1, out: [{ home: 'Aek Athens', away: 'Galatasaray', hg: 6, ag: 1, date: '2026-12-08' }] })
    // Still read three days on (11 Dec local); no longer after that.
    expect((await run('2026-12-11T21:00:00Z')).calls).toBe(1)
    expect((await run('2026-12-12T10:00:00Z')).calls).toBe(0)
  })

  it('a match with a kick-off is read for a few days after it, or after the date it was moved to', async () => {
    // Live 2026-12-15: two Costa Rica games of 13 Dec whose pages never said FT were read on every
    // run, oldest slate first, for as long as the slate was kept.
    const url = 'https://www.soccervital.com/deportivo-saprissa-vs-ld-alajuelense-soccer-prediction-x.html'
    const m = match({ id: 'a', home: 'Deportivo Saprissa', away: 'LD Alajuelense', kickoffUtc: '2026-12-13T03:00:00.000Z', tips: [svTip('Draw', url)] })
    const s = slate('2026-12-13', [{ key: 'football', matches: [m] }])
    const calls = async (iso) => {
      const fetchHtml = vi.fn(async () => UPCOMING)
      await soccerVitalFinals(s, { fetchHtml, now: new Date(iso), budget: { left: 5 } })
      return fetchHtml.mock.calls.length
    }
    expect(await calls('2026-12-15T02:00:00Z')).toBe(1)
    expect(await calls('2026-12-16T02:59:00Z')).toBe(1) // three days on
    expect(await calls('2026-12-16T03:01:00Z')).toBe(0) // no longer
    // Moved by SoccerVital to 20 Dec: read until three days after that date.
    m.postponed = { source: 'SoccerVital', rescheduledTo: '2026-12-20', checkedAt: '2026-12-14T00:00:00.000Z' }
    expect(await calls('2026-12-18T12:00:00Z')).toBe(1)
    expect(await calls('2026-12-23T23:00:00Z')).toBe(1)
    expect(await calls('2026-12-24T01:00:00Z')).toBe(0)
  })

  it('IMP-24-2 a page read for a match with no kick-off that is not final settles nothing', async () => {
    const url = 'https://www.soccervital.com/x-vs-y-soccer-prediction-x.html'
    const s = slate('2026-12-08', [{ key: 'football', matches: [match({ id: 'a', home: 'X', away: 'Y', kickoffUtc: null, tips: [svTip('X to win', url)] })] }])
    const out = await soccerVitalFinals(s, { fetchHtml: async () => UPCOMING, now: new Date('2026-12-09T09:00:00Z'), budget: { left: 5 } })
    expect(out).toEqual([])
  })
})
