// I-03 (PROMPT_IMPROVE.md): settlement coverage. A tipped match that no result source lists
// can never settle: once 48 h past kick-off it is "no result source", not pending, and the
// gaps are counted per competition.
import { describe, it, expect } from 'vitest'
import { markResultSources, isNoResultSource, settlementCoverage, NO_SOURCE_HOURS } from '../../shared/coverage.mjs'
import { tip, match, slate, partial } from '../fixtures.mjs'

const fx = (home, away, utcDate, competition) => ({ home, away, utcDate, competition })
const FIXTURES = [
  fx('Blackburn Rovers FC', 'Norwich City FC', '2026-12-08T19:45:00Z', 'Championship'),
  fx('Arsenal FC', 'Chelsea FC', '2026-12-04T20:00:00Z', 'Premier League'),
]
const tipped = (over) => match({ tips: [tip('sm', 'Match Result', 'Home to win')], ...over })

function testSlate() {
  return slate('2026-12-07', [
    { key: 'football', matches: [
      tipped({ id: 'bla-nor', home: 'Blackburn', away: 'Norwich', kickoffUtc: '2026-12-08T19:45:00.000Z' }),
      tipped({ id: 'hib-ran', home: 'Hibernian', away: 'Rangers', league: 'Scottish Premiership', kickoffUtc: '2026-12-07T20:00:00.000Z' }),
      tipped({ id: 'ars-che', home: 'Arsenal', away: 'Chelsea', result: { status: 'won', score: '1-0' } }),
      match({ id: 'untipped', home: 'Leeds', away: 'Hull', tips: [] }),
    ] },
    { key: 'basketball', matches: [tipped({ id: 'okc-bkn', home: 'OKC Thunder', away: 'Brooklyn Nets', kickoff: 'TBD' })] },
  ])
}

describe('I-03 settlement coverage', () => {
  it('IMP-03-1 marks each unsettled tipped match with the result source that lists it, or none', () => {
    const s = testSlate()
    const n = markResultSources(s, { fixtures: FIXTURES, fdChecked: true, oddsApi: false }, new Date('2026-12-07T08:00:00Z'))
    const [bla, hib, ars, un] = s.sports[0].matches
    const [okc] = s.sports[1].matches
    expect(bla.resultSource).toMatchObject({ provider: 'football-data.org', competition: 'Championship' })
    expect(hib.resultSource).toMatchObject({ provider: null, competition: 'Scottish Premiership', checkedAt: '2026-12-07T08:00:00.000Z' })
    expect(okc.resultSource).toMatchObject({ provider: null, competition: null })
    expect(ars.resultSource).toBeUndefined() // settled: nothing to check
    expect(un.resultSource).toBeUndefined() // untipped: nothing to grade
    expect(n).toBe(3)
    // a second run with the same answer changes nothing
    expect(markResultSources(s, { fixtures: FIXTURES, fdChecked: true, oddsApi: false }, new Date('2026-12-08T08:00:00Z'))).toBe(0)
    expect(hib.resultSource.checkedAt).toBe('2026-12-07T08:00:00.000Z')
  })

  it('IMP-03-12 leaves a football match kicking off after the checked window unchecked', () => {
    const s = slate('2026-12-07', [{ key: 'football', matches: [
      tipped({ id: 'nas-was', home: 'Al Nassr', away: 'Al Wasl', kickoffUtc: '2026-12-27T16:00:00.000Z' }),
      tipped({ id: 'hib-ran', home: 'Hibernian', away: 'Rangers', kickoffUtc: '2026-12-07T20:00:00.000Z' }),
    ] }])
    markResultSources(s, { fixtures: FIXTURES, fdChecked: true, fdTo: '2026-12-10' })
    expect(s.sports[0].matches[0].resultSource).toBeUndefined()
    expect(s.sports[0].matches[1].resultSource).toMatchObject({ provider: null })
    // a mark from an earlier run with a different window is taken back
    s.sports[0].matches[0].resultSource = { provider: null, competition: null }
    expect(markResultSources(s, { fixtures: FIXTURES, fdChecked: true, fdTo: '2026-12-10' })).toBe(1)
    expect(s.sports[0].matches[0].resultSource).toBeUndefined()
  })

  it('IMP-03-2 does not mark football as uncovered when football-data.org was not asked; The Odds API covers basketball when configured', () => {
    const s = testSlate()
    markResultSources(s, { fixtures: [], fdChecked: false, oddsApi: true })
    expect(s.sports[0].matches[1].resultSource).toBeUndefined()
    expect(s.sports[1].matches[0].resultSource).toMatchObject({ provider: 'the-odds-api' })
  })

  it('IMP-03-3 is "no result source" only 48 h after kick-off (or after the slate day when the time is not stated)', () => {
    expect(NO_SOURCE_HOURS).toBe(48)
    /** @type {import('../../shared/coverage.mjs').CovMatch} */
    const m = partial({ kickoffUtc: '2026-12-07T20:00:00.000Z', resultSource: { provider: null, competition: null } })
    expect(isNoResultSource(m, '2026-12-07', new Date('2026-12-09T19:59:00Z'))).toBe(false)
    expect(isNoResultSource(m, '2026-12-07', new Date('2026-12-09T20:00:00Z'))).toBe(true)
    /** @type {import('../../shared/coverage.mjs').CovMatch} */
    const tbd = partial({ kickoff: 'TBD', resultSource: { provider: null, competition: null } })
    expect(isNoResultSource(tbd, '2026-12-07', new Date('2026-12-09T23:00:00Z'))).toBe(false)
    expect(isNoResultSource(tbd, '2026-12-07', new Date('2026-12-10T00:00:00Z'))).toBe(true)
    expect(isNoResultSource({ ...m, resultSource: { provider: 'football-data.org', competition: null } }, '2026-12-07', new Date('2027-01-01'))).toBe(false)
    expect(isNoResultSource({ ...m, result: { status: 'won' } }, '2026-12-07', new Date('2027-01-01'))).toBe(false)
    expect(isNoResultSource(partial({ kickoffUtc: m.kickoffUtc }), '2026-12-07', new Date('2027-01-01'))).toBe(false) // never checked
  })

  it('IMP-03-4 counts the gaps per competition, each fixture once, worst first', () => {
    const s = testSlate()
    markResultSources(s, { fixtures: FIXTURES, fdChecked: true, oddsApi: false })
    const copy = JSON.parse(JSON.stringify(s))
    copy.slateDate = '2026-12-06' // the same fixtures previewed a day earlier
    const cov = settlementCoverage([s, copy], new Date('2026-12-12T00:00:00Z'))
    expect(cov.totals).toMatchObject({ tipped: 4, settled: 1, listed: 1, noSource: 2, noSourceFinal: 2, unchecked: 0 })
    const row = (c, sport = 'football') => cov.rows.find((r) => r.competition === c && r.sport === sport)
    expect(row('Scottish Premiership')).toMatchObject({ sport: 'football', tipped: 1, noSource: 1, noSourceFinal: 1 })
    expect(row('Competition not stated', 'basketball')).toMatchObject({ noSource: 1 })
    expect(row('Competition not stated')).toMatchObject({ settled: 1, noSource: 0 })
    expect(row('Championship')).toMatchObject({ listed: 1, noSource: 0 })
    expect(cov.rows[0].noSource).toBeGreaterThanOrEqual(cov.rows.at(-1).noSource)
  })
})

describe('I-03 in the statistics', () => {
  it('IMP-03-6 a match with no result source 48 h on is not pending in computeStats, the per-date summary or Results; coverage is served', async () => {
    const { computeStats, summariseSlate } = await import('../../scripts/lib/stats.mjs')
    const s = testSlate()
    markResultSources(s, { fixtures: FIXTURES, fdChecked: true, oddsApi: false })
    const before = new Date('2026-12-07T12:00:00Z')
    const after = new Date('2026-12-12T00:00:00Z')
    expect(summariseSlate(s, before)).toMatchObject({ pending: 3, noSource: 0 })
    expect(summariseSlate(s, after)).toMatchObject({ pending: 1, noSource: 2 })
    const st = computeStats([s], after)
    expect(st.noSource).toBe(2)
    expect(st.pending).toBe(computeStats([s], before).pending - 2)
    expect(st.daily[0]).toMatchObject({ noSource: 2 })
    expect(st.coverage.totals).toMatchObject({ noSource: 2, noSourceFinal: 2, listed: 1 })
  })
})

// I-16: a football match football-data.org does not list, but that has a SoccerVital match
// page, has a result source: settlement reads the final score there (I-15).
describe('IMP-16 SoccerVital counts as a result source', () => {
  it('IMP-16-1 marks such a match SoccerVital (also when football-data.org was not reachable), so it is never "no result source"', async () => {
    const { markResultSources, isNoResultSource } = await import('../../shared/coverage.mjs')
    const { tip, match, slate } = await import('../fixtures.mjs')
    const page = 'https://www.soccervital.com/real-cartagena-vs-envigado-soccer-prediction-jggaag5gg.html'
    const sv = match({ id: 'rc', home: 'Real Cartagena', away: 'Envigado', league: 'Colombia Primera B', kickoffUtc: '2026-12-05T22:45:00.000Z', tips: [{ ...tip('sv', 'Match Result', 'Real Cartagena to win'), sourceUrl: page }] })
    // a tip from a source with no result pages (Sportskeeda); Statarea became one in I-24
    const none = match({ id: 'x', home: 'X', away: 'Y', kickoffUtc: '2026-12-05T12:00:00.000Z', tips: [tip('sk', 'Match Result', 'X to win')] })
    const s = slate('2026-12-05', [{ key: 'football', matches: [sv, none] }])
    const now = new Date('2026-12-08T09:00:00Z')
    expect(markResultSources(s, { fixtures: [], fdChecked: true, fdTo: '2026-12-08' }, now)).toBe(2)
    expect(sv.resultSource).toMatchObject({ provider: 'SoccerVital', competition: 'Colombia Primera B' })
    expect(none.resultSource).toMatchObject({ provider: null })
    expect(isNoResultSource(sv, '2026-12-05', now)).toBe(false)
    expect(isNoResultSource(none, '2026-12-05', now)).toBe(true)
    const s2 = slate('2026-12-05', [{ key: 'football', matches: [structuredClone({ ...sv, resultSource: undefined })] }])
    markResultSources(s2, { fdChecked: false }, now)
    expect(s2.sports[0].matches[0].resultSource).toMatchObject({ provider: 'SoccerVital' })
  })

  it('IMP-24-6 a match with a Statarea tip is listed by Statarea, except in a competition where extra time is possible', () => {
    const sa = (league) => match({ id: league, league, kickoffUtc: '2026-12-08T20:00:00.000Z', tips: [{ ...tip('sa', 'Match Result', 'Arsenal to win'), sourceUrl: 'https://www.statarea.com/predictions/date/2026-12-08' }] })
    const s = slate('2026-12-08', [{ key: 'football', matches: [sa('EGYPT - PREMIER LEAGUE'), sa('POLAND - FA CUP')] }])
    markResultSources(s, { fixtures: [], fdChecked: true, fdTo: '2026-12-10', statarea: true }, new Date('2026-12-09T08:00:00Z'))
    const [league, cup] = s.sports[0].matches
    expect(league.resultSource).toMatchObject({ provider: 'Statarea', competition: 'EGYPT - PREMIER LEAGUE' })
    expect(cup.resultSource).toMatchObject({ provider: null })
  })

  it('IMP-24-14 Statarea is a result source only when enabled (it states no match status), off by default', () => {
    const m = match({ id: 'eg', league: 'EGYPT - PREMIER LEAGUE', kickoffUtc: '2026-12-08T20:00:00.000Z', tips: [tip('sa', 'Match Result', 'Arsenal to win')] })
    const s = slate('2026-12-08', [{ key: 'football', matches: [m] }])
    markResultSources(s, { fixtures: [], fdChecked: true, fdTo: '2026-12-10' }, new Date('2026-12-09T08:00:00Z'))
    expect(s.sports[0].matches[0].resultSource).toMatchObject({ provider: null })
    const s2 = slate('2026-12-08', [{ key: 'football', matches: [structuredClone({ ...m, resultSource: undefined })] }])
    expect(markResultSources(s2, { fdChecked: false }, new Date('2026-12-09T08:00:00Z'))).toBe(0) // nothing checked it
  })
})

// 2026-12-14: legs on Sportskeeda-only games no source lists (Al Nassr v Al Shabab, Anderlecht
// v Charleroi) kept about one published ticket a day pending for ever.
describe('mayHaveResultSource', () => {
  const sv = tip('sv', 'Match Result', 'Arsenal to win', { sourceUrl: 'https://www.soccervital.com/arsenal-vs-chelsea-soccer-prediction-abc.html' })
  const sa = tip('sa', 'Match Result', 'Arsenal to win')
  const sk = tip('sk', 'Match Result', 'Arsenal to win')
  it('football: football-data statistics, a SoccerVital page, or a Statarea tip outside cups', async () => {
    const { mayHaveResultSource } = await import('../../shared/coverage.mjs')
    expect(mayHaveResultSource(match({ tips: [sk] }), 'football')).toBe(false)
    expect(mayHaveResultSource(match({ tips: [sk], stats: { provider: 'football-data.org' } }), 'football')).toBe(true)
    expect(mayHaveResultSource(match({ tips: [sk, sv] }), 'football')).toBe(true)
    expect(mayHaveResultSource(match({ tips: [sa] }), 'football')).toBe(false) // Statarea results off
    expect(mayHaveResultSource(match({ tips: [sa] }), 'football', { statarea: true })).toBe(true)
    expect(mayHaveResultSource(match({ tips: [sa], league: 'ENGLAND - FA TROPHY' }), 'football', { statarea: true })).toBe(false)
    expect(mayHaveResultSource(match({ tips: [sk] }), 'basketball')).toBe(true) // not judged
  })
})
