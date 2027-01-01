// I-04 (PROMPT_IMPROVE.md): a further permitted prediction source. Statarea
// (www.statarea.com, checked 2026-12-07): robots.txt "User-agent: * / Allow: /", no AI
// crawler blocked; its terms restrict sharing *purchased* information only and say nothing
// against automated reading of the free predictions page. Only its published 1 / X / 2 tip
// is used, with the percentage it gives that tip (iteration 147: to check it, not as odds or as our
// confidence); no Double Chance (not graded).
import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseStatarea, scrapeStatarea, STATAREA_URL } from '../../scripts/lib/providers.mjs'
import { sourceById, sourceGate } from '../../shared/sources.mjs'
import { SOURCES as SLATE_SOURCES, mergeFootballExtras, buildSportMatches } from '../../scripts/lib/slate.mjs'
import { tipsFromProvider, SPORTS } from '../../scripts/lib/providers.mjs'
import { sourceKind } from '../../shared/predictions.mjs'
import { PROVIDERS } from '../../src/lib/providers.js'
import { stubNetwork } from './net.mjs'

const PAGE = readFileSync(new URL('./fixtures/statarea-predictions.html', import.meta.url), 'utf8')
afterEach(() => vi.restoreAllMocks())

describe('I-04 Statarea', () => {
  it('IMP-04-1 parses the saved page: upcoming matches with a 1 / X / 2 tip, their competition and date', () => {
    const rows = parseStatarea(PAGE)
    const by = (h) => rows.find((r) => r.home === h)
    expect(by('Fiorentina')).toEqual({ home: 'Fiorentina', away: 'Cagliari', date: '2026-12-07', league: 'ITALY - SERIE A', tip: '1', pick: 'Fiorentina to win', chance: 0.49 })
    expect(by('Hibernian')).toMatchObject({ away: 'Rangers', tip: '2', pick: 'Rangers to win', league: 'SCOTLAND - PREMIERSHIP' })
    expect(by('Kasimpasa')).toMatchObject({ tip: 'X', pick: 'Draw' })
    // not taken: a played match (Penarol, already graded on the page), Double Chance tips (X2, 1X)
    expect(by('Penarol')).toBeUndefined()
    expect(by('Panaitolikos')).toBeUndefined()
    expect(by('Alverca')).toBeUndefined()
    expect(rows.every((r) => ['1', 'X', '2'].includes(r.tip))).toBe(true)
    expect(rows.length).toBe(5) // Fiorentina, Venezia, Hibernian, Sevilla, Kasimpasa
    expect(parseStatarea('<p>nothing</p>')).toEqual([])
  })

  it('IMP-04-2 scrapes the slate date into extras with provenance; no price, no confidence; an error becomes the report', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const f = stubNetwork([[STATAREA_URL, PAGE]])
    const { map, report } = await scrapeStatarea('2026-12-07')
    expect(String(f.mock.calls[0][0])).toBe(`${STATAREA_URL}/date/2026-12-07`)
    expect(report).toMatchObject({ status: 'ok', count: 5 })
    const e = [...map.values()].find((x) => x.home === 'Fiorentina')
    expect(e).toMatchObject({ source: 'sa', league: 'ITALY - SERIE A', link: `${STATAREA_URL}/date/2026-12-07` })
    expect(e.extra).toEqual([{ market: 'Match Result', pick: 'Fiorentina to win', odds: null, oddsKind: null, confidence: null, statedChance: 0.49 }])
    // another day's page lists nothing for this date
    stubNetwork([[STATAREA_URL, PAGE]])
    expect((await scrapeStatarea('2026-12-08')).report).toMatchObject({ status: 'empty', count: 0 })
    stubNetwork([[STATAREA_URL, { status: 503, body: '' }]])
    expect((await scrapeStatarea('2026-12-07')).report.status).toBe('error')
  }, 15000)

  it('reads the chance of the tip itself, and none when the boxes are not a 1 / X / 2 split (iteration 147)', () => {
    const chanceOf = (/** @type {string} */ html, home = 'Fiorentina') => {
      const row = parseStatarea(html).find((r) => r.home === home)
      expect(row).toBeDefined()
      return row?.chance
    }
    expect(parseStatarea(PAGE).every((r) => r.chance && r.chance > 0 && r.chance < 1)).toBe(true)
    const first = (/** @type {string} */ from, /** @type {string} */ to) => { expect(PAGE).toContain(from); return PAGE.replaceAll(from, to) }
    expect(chanceOf(first("<div class='value r49'>49</div>", "<div class='value r49'>79</div>"))).toBeUndefined()
    expect(chanceOf(first("<div class='value r49'>49</div>", "<div class='value r49'>-</div>"))).toBeUndefined()
    expect(chanceOf(first("<div class='coefrow'><div class='ownheader'><div class='coefbox'>1</div>", "<div class='coefrow'><div class='ownheader'><div class='coefbox'>H1</div>"))).toBeUndefined()
    // An away tip and a draw tip read their own box.
    for (const [tip, chance] of [['X', 0.27], ['2', 0.24]]) {
      const html = PAGE.replace("<div class='tip'><div class='ownheader'>TIP</div><div class='value'><div class='type1'>1</div>", `<div class='tip'><div class='ownheader'>TIP</div><div class='value'><div class='type1'>${tip}</div>`)
      expect(chanceOf(html)).toBe(chance)
    }
  })

  it('IMP-04-3 is registered with what was checked, labelled as a source, and shown on Data sources', () => {
    const s = sourceById('sa')
    expect(s).toMatchObject({ role: 'expert', kind: 'scrape', sports: ['football'], url: 'https://www.statarea.com', tipSources: ['sa'] })
    expect(s.robots).toMatch(/Allow: \//)
    expect(s.terms).toMatch(/purchased/)
    expect(sourceGate('sa')).toBe('enabled')
    expect(SLATE_SOURCES.sa).toMatchObject({ name: 'Statarea', url: 'https://www.statarea.com' })
    expect(sourceKind('sa')).toBe('expert')
    expect(PROVIDERS.find((p) => p.id === 'sa')).toMatchObject({ reportKey: 'sa', tipSources: ['sa'] })
  })

  it('IMP-04-4 a Statarea tip joins the same fixture from another source, and adds an unlisted one', () => {
    const rows = parseStatarea(PAGE)
    const sa = new Map(rows.map((r) => [`${r.home}|${r.away}`, { source: 'sa', hg: null, ag: null, extra: [{ market: 'Match Result', pick: r.pick, odds: null, oddsKind: null, confidence: null }], home: r.home, away: r.away, link: STATAREA_URL, league: r.league }]))
    const extras = mergeFootballExtras([sa], tipsFromProvider, '2026-12-07')
    const fixtures = [{ slug: 'fiorentina-vs-cagliari', home: 'Fiorentina', away: 'Cagliari', kickoff: '20:45', link: 'https://www.bettingexpert.com/football/fiorentina-vs-cagliari' }]
    const ms = buildSportMatches(SPORTS[0], fixtures, extras, '2026-12-07')
    expect(ms[0].tips.map((t) => t.source)).toContain('sa')
    expect(ms[0].hasExpert).toBe(true)
    expect(ms[0].tips.find((t) => t.source === 'sa')).toMatchObject({ pick: 'Fiorentina to win', sourceUrl: STATAREA_URL })
    expect(ms.length).toBe(5)
    expect(ms.find((m) => m.home === 'Hibernian')).toMatchObject({ league: 'SCOTLAND - PREMIERSHIP', kickoff: 'TBD' })
  })

  it('IMP-04-5 regression: a result pick is restated with the fixture\'s team names, also when the source lists the teams the other way round', async () => {
    const { pickOutcome } = await import('../../shared/predictions.mjs')
    const entry = (home, away, pick) => ({ source: 'sa', hg: null, ag: null, extra: [{ market: 'Match Result', pick, odds: null, oddsKind: null, confidence: null }], home, away, link: STATAREA_URL })
    const extras = mergeFootballExtras([new Map([
      ['aris|omonia', entry('Omonia Aradippou', 'Aris', 'Aris to win')],
      ['leiria|chaves', entry('Chaves', 'Leiria', 'Leiria to win')], // listed the other way round
    ])], tipsFromProvider, '2026-12-07')
    const fixtures = [
      { slug: 'omonia-aradippou-vs-aris-limassol', home: 'Omonia Aradippou', away: 'Aris Limassol', kickoff: '19:00', link: 'x' },
      { slug: 'uniao-de-leiria-vs-chaves', home: 'Uniao de Leiria', away: 'Chaves', kickoff: '20:00', link: 'y' },
    ]
    const [omo, lei] = buildSportMatches(SPORTS[0], fixtures, extras, '2026-12-07')
    expect(omo.tips[0].pick).toBe('Aris Limassol to win')
    expect(pickOutcome(omo.tips[0], omo.home, omo.away)).toBe('away')
    expect(lei.tips[0].pick).toBe('Uniao de Leiria to win')
    expect(pickOutcome(lei.tips[0], lei.home, lei.away)).toBe('home')
  })
})

// 2026-12-13: Statarea shows times in the zone it detected for the visitor and names it in its
// zone menu. Read in that zone, 43 of 43 games also timed by SoccerVital or football-data.org agree.
describe('Statarea kick-off times, in the zone the page names', async () => {
  const { statareaZone } = await import('../../scripts/lib/providers.mjs')
  const zoned = (zone) => PAGE.replace("<div class='competition", `<div class='timezonenavigator'><div class='value'><div class='gmt'>GMT +2</div><div class='zoneastext'>${zone}</div></div></div><div class='competition`)
  it('converts the clock time with the stated zone', () => {
    const fio = parseStatarea(zoned('Africa/Johannesburg')).find((r) => r.home === 'Fiorentina')
    expect(fio.kickoffUtc).toBe('2026-12-07T19:45:00.000Z') // shown 21:45; the official start
    expect(parseStatarea(zoned('UTC')).find((r) => r.home === 'Fiorentina').kickoffUtc).toBe('2026-12-07T21:45:00.000Z')
  })
  it('keeps the date only when the page names no zone or an unknown one', () => {
    expect(statareaZone(PAGE)).toBeNull()
    expect(statareaZone(zoned('Mars/Olympus'))).toBeNull()
    expect(statareaZone(zoned('Europe/Athens'))).toBe('Europe/Athens')
    expect(parseStatarea(zoned('Mars/Olympus')).find((r) => r.home === 'Fiorentina').kickoffUtc).toBeUndefined()
  })
  it('passes the start on to the extras', async () => {
    stubNetwork([[STATAREA_URL, zoned('Africa/Johannesburg')]])
    const { map } = await scrapeStatarea('2026-12-07')
    expect([...map.values()].find((e) => e.home === 'Fiorentina')).toMatchObject({ kickoffUtc: '2026-12-07T19:45:00.000Z', kickoff: '19:45' })
  })
})
