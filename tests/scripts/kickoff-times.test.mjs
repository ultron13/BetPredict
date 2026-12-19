// I-02 (PROMPT_IMPROVE.md): real kick-off times from sources that state them. Sports Mole's
// article header ("Dec 8, 2026 7.45pm", UK time: checked against football-data.org, which
// lists Blackburn v Norwich at 2026-12-08T19:45Z) and football-data.org's utcDate. Never a
// guessed time: a page without a stated time leaves the match "TBD".
import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseSportsMoleKickoff, parseSportsMoleEvent, scrapeSportsMole } from '../../scripts/lib/providers.mjs'
import { zonedToUtc } from '../../shared/dates.mjs'
import { createStatsClient, addMatchStats, FD_BASE, fdWindowPath } from '../../scripts/lib/match-stats.mjs'
import { stubNetwork, sportsMoleIndex } from './net.mjs'
import { mergeFootballExtras, buildSportMatches } from '../../scripts/lib/slate.mjs'
import { tipsFromProvider, SPORTS } from '../../scripts/lib/providers.mjs'
import { match, slate } from '../fixtures.mjs'

const ARTICLE = readFileSync(new URL('./fixtures/sportsmole-blackburn-norwich.html', import.meta.url), 'utf8')
const header = (text) => `<div class="eventBlock eventBlock--big"><div class="info"><div class="date">${text}</div></div></div>`

afterEach(() => vi.restoreAllMocks())

describe('I-02 kick-off times', () => {
  it('IMP-02-1 reads the kick-off from a saved Sports Mole preview (UK time → UTC)', () => {
    expect(parseSportsMoleKickoff(ARTICLE)).toBe('2026-12-08T19:45:00.000Z')
  })

  it('IMP-02-2 converts UK time with summer time, whole hours and noon; no stated time gives null', () => {
    expect(parseSportsMoleKickoff(header('Aug 15, 2026 3pm'))).toBe('2026-08-15T14:00:00.000Z') // BST
    expect(parseSportsMoleKickoff(header('Dec 26, 2026 12.30pm'))).toBe('2026-12-26T12:30:00.000Z')
    expect(parseSportsMoleKickoff(header('Jan 3, 2027 12am'))).toBe('2027-01-03T00:00:00.000Z')
    expect(parseSportsMoleKickoff(header('Dec 8, 2026'))).toBeNull()
    expect(parseSportsMoleKickoff(header('Postponed'))).toBeNull()
    expect(parseSportsMoleKickoff('<p>We say: A 1-0 B</p>')).toBeNull()
    expect(parseSportsMoleKickoff(header('Feb 30, 2026 3pm'))).toBeNull()
  })

  it('IMP-03-13 reads the competition from the same header', () => {
    expect(parseSportsMoleEvent(ARTICLE)).toEqual({ kickoffUtc: '2026-12-08T19:45:00.000Z', league: 'Championship' })
    expect(parseSportsMoleEvent('<p>none</p>')).toEqual({ kickoffUtc: null, league: null })
  })

  it('IMP-02-3 zonedToUtc handles both sides of the clock change', () => {
    expect(zonedToUtc('2026-03-29', '00:30', 'Europe/London')).toBe('2026-03-29T00:30:00.000Z')
    expect(zonedToUtc('2026-03-29', '03:00', 'Europe/London')).toBe('2026-03-29T02:00:00.000Z')
    expect(zonedToUtc('2026-10-25', '12:00', 'Europe/London')).toBe('2026-10-25T12:00:00.000Z')
    expect(zonedToUtc('2026-12-07', '20:00', 'Africa/Johannesburg')).toBe('2026-12-07T18:00:00.000Z')
    expect(zonedToUtc('2026-13-01', '20:00', 'Europe/London')).toBeNull()
  })

  it('IMP-02-4 the SportsMole scraper keeps the stated kick-off; an article without one stays TBD', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    stubNetwork([
      ['https://www.sportsmole.co.uk/football/preview/', sportsMoleIndex([['blackburn', 'norwich'], ['leeds', 'hull']])],
      [/blackburn-vs-norwich/, ARTICLE],
      [/leeds-vs-hull/, '<p>We say: Leeds United 2-0 Hull City</p>'],
    ])
    const { map } = await scrapeSportsMole()
    expect(map.get('blackburn|norwich')).toMatchObject({ hg: 2, ag: 2, kickoffUtc: '2026-12-08T19:45:00.000Z', kickoff: '19:45', league: 'Championship' })
    expect(map.get('leeds|hull').kickoffUtc).toBeUndefined()
    expect(map.get('leeds|hull').kickoff).toBeUndefined()
  })

  it('IMP-02-8 regression: the merged extras and the slate match keep the stated kick-off', () => {
    const sm = new Map([['blackburn|norwich', { source: 'sm', hg: 2, ag: 2, extra: [], home: 'Blackburn', away: 'Norwich', link: 'https://www.sportsmole.co.uk/x', kickoffUtc: '2026-12-08T19:45:00.000Z', kickoff: '19:45' }]])
    const sk = new Map([['blackburn|norwich', { source: 'sk', hg: 1, ag: 0, extra: [], home: 'Blackburn', away: 'Norwich', link: 'https://www.sportskeeda.com/x' }]])
    const extras = mergeFootballExtras([sk, sm], tipsFromProvider, '2026-12-07')
    expect(extras.get('blackburn|norwich')).toMatchObject({ kickoffUtc: '2026-12-08T19:45:00.000Z', kickoff: '19:45' })
    const [m] = buildSportMatches(SPORTS[0], [], extras, '2026-12-07')
    expect(m).toMatchObject({ kickoffUtc: '2026-12-08T19:45:00.000Z', kickoff: '19:45' })
    // IMP-03-13: and the competition a source stated
    const withLeague = mergeFootballExtras([new Map([['blackburn|norwich', { ...sm.get('blackburn|norwich'), league: 'Championship' }]])], tipsFromProvider, '2026-12-07')
    expect(buildSportMatches(SPORTS[0], [], withLeague, '2026-12-07')[0].league).toBe('Championship')
  })

  it('IMP-02-5 football-data.org fills a missing kick-off, corrects a stated one that differs (official schedule, 2026-12-13), and leaves others TBD', async () => {
    const D = '2026-12-07'
    const day = { matches: [
      { id: 1, utcDate: '2026-12-07T17:30:00Z', competition: { code: 'SA', name: 'Serie A' }, homeTeam: { id: 10, name: 'Venezia FC' }, awayTeam: { id: 11, name: 'US Sassuolo Calcio' } },
      { id: 2, utcDate: '2026-12-07T19:45:00Z', competition: { code: 'SA', name: 'Serie A' }, homeTeam: { id: 12, name: 'ACF Fiorentina' }, awayTeam: { id: 13, name: 'Cagliari Calcio' } },
    ] }
    const fetchImpl = vi.fn(async (url) => {
      const path = String(url).slice(FD_BASE.length)
      if (path === fdWindowPath(D)) return new Response(JSON.stringify(day), { status: 200 })
      return new Response('{}', { status: 404 })
    })
    const s = slate(D, [{ key: 'football', name: 'Football', matches: [
      match({ id: 'ven-sas', home: 'Venezia', away: 'Sassuolo', kickoff: 'TBD' }),
      match({ id: 'fio-cag', home: 'Fiorentina', away: 'Cagliari', kickoff: '19:45', kickoffUtc: '2026-12-07T19:40:00.000Z' }),
      match({ id: 'kas-goz', home: 'Kasimpasa', away: 'Goztepe', kickoff: '18:00' }),
    ] }])
    const report = await addMatchStats(s, { client: createStatsClient({ apiKey: 'key', fetchImpl }), dateISO: D })
    const [ven, fio, kas] = s.sports[0].matches
    expect(ven).toMatchObject({ kickoffUtc: '2026-12-07T17:30:00.000Z', kickoff: '17:30' })
    expect(fio).toMatchObject({ kickoffUtc: '2026-12-07T19:45:00.000Z', kickoff: '19:45' })
    expect(kas.kickoffUtc).toBeUndefined()
    expect(kas.kickoff).toBe('18:00')
    expect(report).toMatchObject({ kickoffs: 1 })
  })
})
