// I-17 (user request 2026-12-08: "add predictions from
// sportskeeda.com/football/barcelona-vs-manchester-city-prediction-betting-tips-december-8th-2026").
// Sportskeeda was already a source, yet that article never reached the slate:
//   1) discovery: the /football landing page no longer links prediction articles (0 links on
//      2026-12-08), so only 2 were found; the predictions tag page (/football/prediction,
//      newest 10) and the news sitemap robots.txt points to (/news-sitemap.xml, 38 football
//      prediction articles, 17 for 8 Dec) list them;
//   2) the tip lines changed format: "Tip 1 - Result: Barcelona to win" (was
//      "Tip 1: Result - Barcelona to win"), and the scoreline is "<strong>Prediction</strong>:
//      Barcelona 2-1 Manchester City".
import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { extractTipLines, sportskeedaFootballLinks, scrapeSportskeeda, tipsFromProvider, sportskeedaSlugDate } from '../../scripts/lib/providers.mjs'
import { mergeFootballExtras, buildSportMatches } from '../../scripts/lib/slate.mjs'
import { dropOtherDayMatches, nextDaySlate } from '../../scripts/lib/exclusions.mjs'
import { canonicalMarket } from '../../shared/identity.mjs'
import { stubNetwork } from './net.mjs'

const ARTICLE = readFileSync(new URL('./fixtures/sportskeeda-barcelona-man-city.html', import.meta.url), 'utf8')
const URL_BARCA = 'https://www.sportskeeda.com/football/barcelona-vs-manchester-city-prediction-betting-tips-december-8th-2026'
const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?><urlset><url><loc>https://www.sportskeeda.com/esports/genshin-impact-7-4-xiao-buffs-leaked</loc></url>
<url><loc>${URL_BARCA}</loc></url>
<url><loc>https://www.sportskeeda.com/football/west-brom-vs-cardiff-city-prediction-betting-tips-8th-december-2026</loc></url></urlset>`
const TAG = '<a href="/football/liverpool-vs-fc-porto-prediction-betting-tips-december-9th-2026">Liverpool vs FC Porto</a><a href="/football/barcelona-vs-manchester-city-prediction-betting-tips-december-8th-2026">dup</a>'

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })
const quiet = () => { vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {}) }

describe('I-17 Sportskeeda football predictions', () => {
  it('IMP-17-1 reads the current tip format: "Tip N - Market: Pick" and "Tip N - Goals - Over/Under 2.5 - Over 2.5 goals"', () => {
    const tips = extractTipLines(ARTICLE)
    expect(tips).toEqual([
      { market: 'Result', pick: 'Barcelona to win', odds: null, oddsKind: null, confidence: null },
      { market: 'Total Goals', pick: 'Over 2.5', odds: null, oddsKind: null, confidence: null },
      { market: 'Both Teams To Score', pick: 'Yes', odds: null, oddsKind: null, confidence: null },
    ])
    expect(tips.map((t) => canonicalMarket(t.market))).toEqual(['Match Result', 'Total Goals', 'Both Teams To Score'])
    // the older format still reads
    expect(extractTipLines('<p>Tip 1: Match Result - Roma to win.</p>')).toEqual([{ market: 'Match Result', pick: 'Roma to win', odds: null, oddsKind: null, confidence: null }])
  })

  it('IMP-17-2 finds articles in the news sitemap and the predictions tag page, once each, absolute or relative', () => {
    const links = sportskeedaFootballLinks([SITEMAP, TAG, '<a href="/football/news">no</a>'])
    expect(links.map((l) => [l.path, l.home, l.away])).toEqual([
      ['/football/barcelona-vs-manchester-city-prediction-betting-tips-december-8th-2026', 'barcelona', 'manchester-city'],
      ['/football/west-brom-vs-cardiff-city-prediction-betting-tips-8th-december-2026', 'west-brom', 'cardiff-city'],
      ['/football/liverpool-vs-fc-porto-prediction-betting-tips-december-9th-2026', 'liverpool', 'fc-porto'],
    ])
  })

  it('IMP-17-3 scrapes the Barcelona v Manchester City article found through the sitemap: scoreline and three stated tips', async () => {
    quiet()
    const f = stubNetwork([
      [/barcelona-vs-manchester-city/, ARTICLE],
      ['https://www.sportskeeda.com/news-sitemap.xml', SITEMAP],
      ['https://www.sportskeeda.com/football/prediction', '<p>no links today</p>'],
      ['https://www.sportskeeda.com/football', '<p>landing page without prediction links</p>'],
    ])
    const { map, report } = await scrapeSportskeeda()
    const e = map.get('barcelona|manchestercity')
    expect(e).toMatchObject({ source: 'sk', hg: 2, ag: 1, home: 'Barcelona', away: 'Manchester City', link: URL_BARCA, matchDate: '2026-12-08' })
    expect(e.kickoffUtc).toBeUndefined() // a date, never a guessed time
    expect(tipsFromProvider(e, 'Barcelona', 'Manchester City').map((t) => [t.market, t.pick])).toEqual([
      ['Result', 'Barcelona to win'], ['Total Goals', 'Over 2.5'], ['Both Teams To Score', 'Yes'], ['Correct Score', '2-1'],
    ])
    expect(report).toMatchObject({ status: 'ok', count: 1 }) // West Brom's page answered 404: skipped
    expect(f.mock.calls.map(([u]) => String(u))).toContain('https://www.sportskeeda.com/news-sitemap.xml')
  })

  it('IMP-17-4 one listing failing is fine; all of them failing is an error', async () => {
    quiet()
    stubNetwork([
      [/barcelona-vs-manchester-city/, ARTICLE],
      ['https://www.sportskeeda.com/news-sitemap.xml', SITEMAP],
      ['https://www.sportskeeda.com/football', new Error('dns')],
    ])
    expect((await scrapeSportskeeda()).report).toMatchObject({ status: 'ok', count: 1 })
    stubNetwork([[/sportskeeda/, new Error('dns')]])
    expect((await scrapeSportskeeda()).report).toMatchObject({ status: 'error' })
  }, 20000)
})

// 2026-12-12: the news sitemap keeps listing past previews, and with no kick-off time they sat
// on today's slate ("TBD"): Hajduk Split v Nordsjaelland (played 10 Dec) and Auxerre v Toulouse
// (11 Dec) were graded on the 12 Dec slate. The article slug states the match date.
describe('Sportskeeda match date from the article slug (2026-12-12)', () => {
  it('reads both slug orders, with and without ordinal suffixes; null when absent or invalid', () => {
    expect(sportskeedaSlugDate('/football/hajduk-split-vs-fc-nordsjaelland-prediction-betting-tips-december-10th-2026')).toBe('2026-12-10')
    expect(sportskeedaSlugDate('/football/west-brom-vs-cardiff-city-prediction-betting-tips-8th-december-2026')).toBe('2026-12-08')
    expect(sportskeedaSlugDate('/football/a-vs-b-prediction-betting-tips-january-1-2027')).toBe('2027-01-01')
    expect(sportskeedaSlugDate('/football/a-vs-b-prediction-betting-tips-1-jan')).toBeNull() // no year
    expect(sportskeedaSlugDate('/football/a-vs-b-prediction-betting-tips')).toBeNull()
    expect(sportskeedaSlugDate('/football/a-vs-b-prediction-betting-tips-february-30th-2026')).toBeNull()
  })

  // 2026-12-13: an NBA preview from March ("…-mar-18-2025-26-nba-season") sat on every day's
  // slate: the short month and the season form were not read, so it had no date at all.
  it('reads short month names and the season form; a season month from July is the first year', () => {
    expect(sportskeedaSlugDate('/basketball/okc-thunder-vs-brooklyn-nets-preview-starting-lineups-tonight-betting-tips-game-prediction-mar-18-2025-26-nba-season')).toBe('2026-03-18')
    expect(sportskeedaSlugDate('/basketball/a-vs-b-prediction-dec-13-2026-27-nba-season')).toBe('2026-12-13')
    expect(sportskeedaSlugDate('/basketball/a-vs-b-prediction-sept-30-2026-27-season')).toBe('2026-09-30')
    expect(sportskeedaSlugDate('/cricket/a-vs-b-prediction-dec-14-2026')).toBe('2026-12-14')
    expect(sportskeedaSlugDate('/cricket/a-vs-b-prediction-14th-dec-2026')).toBe('2026-12-14')
    expect(sportskeedaSlugDate('/football/a-vs-b-prediction-march-18-2026')).toBe('2026-03-18')
    expect(sportskeedaSlugDate('/basketball/a-vs-b-prediction-mar-18-2025-27-nba-season')).toBeNull() // not one season
    expect(sportskeedaSlugDate('/basketball/a-vs-b-prediction-feb-30-2025-26-nba-season')).toBeNull()
    expect(sportskeedaSlugDate('/basketball/maryland-vs-decatur-prediction')).toBeNull() // team names are not months
  })

  it('a dated basketball preview from another day leaves the slate (2026-12-13)', () => {
    const bball = { key: 'basketball', name: 'Basketball', icon: '🏀', draws: false }
    const tip = { source: 'sk', market: 'Moneyline', pick: 'OKC Thunder to win', odds: 1.11, oddsKind: 'quoted', confidence: null }
    const extras = new Map([
      ['okcthunder|brooklynnets', { home: 'OKC Thunder', away: 'Brooklyn Nets', link: 'https://x/okc', tips: [tip], probs: { home: 0.9, draw: 0, away: 0.1 }, matchDate: '2026-03-18' }],
      ['celtics|knicks', { home: 'Celtics', away: 'Knicks', link: 'https://x/ck', tips: [{ ...tip, pick: 'Celtics to win' }], probs: { home: 0.6, draw: 0, away: 0.4 } }],
    ])
    const matches = buildSportMatches(bball, [], extras, '2026-12-13', '2026-12-13T06:00:00Z')
    expect(matches.find((m) => m.home === 'OKC Thunder')).toMatchObject({ matchDate: '2026-03-18' })
    const slate = { slateDate: '2026-12-13', sports: [{ ...bball, count: matches.length, matches }] }
    dropOtherDayMatches(slate, '2026-12-13')
    expect(slate.sports[0].matches.map((m) => m.home)).toEqual(['Celtics'])
  })

  it('question-style tip lines come out in the app\'s markets (2026-12-13)', () => {
    const html = '<p>Tip 1 - Over 2.5 goals: Yes</p><p>Tip 2 - Both sides to score: No</p><p>Tip 3 - Hibernian to score: Yes</p>'
    expect(extractTipLines(html).map((t) => [t.market, t.pick])).toEqual([
      ['Total Goals', 'Over 2.5'], ['Both Teams To Score', 'No'], ['Hibernian to score', 'Yes'],
    ])
  })

  const sk = (key, home, away, matchDate, extra = {}) => [key, { source: 'sk', hg: 1, ag: 0, extra: [], home, away, link: `https://x/${key}`, ...(matchDate ? { matchDate } : {}), ...extra }]
  const merge = (entries, date = '2026-12-12', more = []) => mergeFootballExtras([new Map(entries), ...more], tipsFromProvider, date)
  const sport = { key: 'football', name: 'Football', icon: '⚽', draws: true }

  it('the date reaches the match; past ones leave the slate, tomorrow\'s move to tomorrow\'s slate, undated stay', () => {
    const extras = merge([
      sk('hajduksplit|fcnordsjaelland', 'Hajduk Split', 'Fc Nordsjaelland', '2026-12-10'),
      sk('auxerre|toulouse', 'Auxerre', 'Toulouse', '2026-12-11'),
      sk('como|bologna', 'Como', 'Bologna', '2026-12-12'),
      sk('a|b', 'A', 'B', '2026-12-13'),
      sk('c|d', 'C', 'D', null),
    ])
    const matches = buildSportMatches(sport, [], extras, '2026-12-12', '2026-12-12T10:00:00Z')
    expect(matches.find((m) => m.home === 'Auxerre')).toMatchObject({ kickoff: 'TBD', matchDate: '2026-12-11' })
    expect(matches.find((m) => m.home === 'Auxerre').kickoffUtc).toBeUndefined()
    const slate = { slateDate: '2026-12-12', sports: [{ ...sport, count: matches.length, matches }] }
    const out = dropOtherDayMatches(slate, '2026-12-12', 'Africa/Johannesburg')
    expect(slate.sports[0].matches.map((m) => m.home).sort()).toEqual(['C', 'Como'])
    expect(out.removed).toHaveLength(3)
    const next = nextDaySlate(slate, out.taken, '2026-12-13', 'Africa/Johannesburg')
    expect(next.sports[0].matches.map((m) => m.home)).toEqual(['A'])
  })

  it('a stated kick-off from any source wins over the slug date', () => {
    const sm = new Map([['auxerre|toulouse', { source: 'sm', hg: 1, ag: 1, extra: [], home: 'Auxerre', away: 'Toulouse', link: 'https://sm/x', kickoffUtc: '2026-12-12T19:45:00.000Z' }]])
    const extras = merge([sk('auxerre|toulouse', 'Auxerre', 'Toulouse', '2026-12-11')], '2026-12-12', [sm])
    const [m] = buildSportMatches(sport, [], extras, '2026-12-12', '2026-12-12T10:00:00Z')
    expect(m.kickoffUtc).toBe('2026-12-12T19:45:00.000Z')
    expect(m.matchDate).toBeUndefined()
    const slate = { slateDate: '2026-12-12', sports: [{ ...sport, count: 1, matches: [m] }] }
    expect(dropOtherDayMatches(slate, '2026-12-12', 'Africa/Johannesburg').removed).toHaveLength(0)
  })
})
