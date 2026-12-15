// I-18 (user request 2026-12-08: "add predictions from sportsmole.co.uk/football/barcelona/
// champions-league/preview/barcelona-vs-man-city-prediction-team-news-lineups_610623.html").
// Sports Mole was already a source, but its link pattern took only /football/<club>/preview/…;
// 24 of the 42 previews on the index on 8 Dec sit under /football/<club>/<competition>/preview/…
// (every Champions League preview), so none of them reached the slate. robots.txt allows them.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { scrapeSportsMole, sportsMoleLinks } from '../../scripts/lib/providers.mjs'
import { stubNetwork } from './net.mjs'

const ARTICLE = readFileSync(new URL('./fixtures/sportsmole-barcelona-man-city.html', import.meta.url), 'utf8')
const BARCA = '/football/barcelona/champions-league/preview/barcelona-vs-man-city-prediction-team-news-lineups_610623.html'
const INDEX = `<a href="${BARCA}">Barcelona vs Man City</a>
<a href="/football/leeds-united/preview/leeds-vs-hull-prediction-team-news-lineups_610001.html">Leeds vs Hull</a>
<a href="/football/man-utd/champions-league/preview/man-utd-vs-rb-leipzig-prediction-team-news-lineups_610649.html">x</a>
<a href="${BARCA}">dup</a><a href="/football/barcelona/news/some-story_1.html">news</a>`
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('I-18 Sports Mole previews under a competition path', () => {
  it('IMP-18-1 takes preview links with or without a competition segment, once each', () => {
    expect(sportsMoleLinks(INDEX).map((l) => [l.path, l.home, l.away])).toEqual([
      [BARCA, 'barcelona', 'man-city'],
      ['/football/leeds-united/preview/leeds-vs-hull-prediction-team-news-lineups_610001.html', 'leeds', 'hull'],
      ['/football/man-utd/champions-league/preview/man-utd-vs-rb-leipzig-prediction-team-news-lineups_610649.html', 'man-utd', 'rb-leipzig'],
    ])
  })

  it('IMP-18-2 scrapes the Barcelona v Man City preview: "We say: Barcelona 3-2 Manchester City", kick-off and competition', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubNetwork([[/barcelona-vs-man-city/, ARTICLE], ['https://www.sportsmole.co.uk/football/preview/', INDEX]])
    const { map, report } = await scrapeSportsMole()
    expect(map.get('barcelona|mancity')).toMatchObject({
      source: 'sm', hg: 3, ag: 2, home: 'Barcelona', away: 'Man City', league: 'Champions League',
      kickoffUtc: '2026-12-08T20:00:00.000Z', link: `https://www.sportsmole.co.uk${BARCA}`,
    })
    expect(report).toMatchObject({ status: 'ok', count: 1 }) // the other two answered 404: skipped
  })
})

// Live 2026-12-16 slate: SportsMole names women's teams from the preview URL without "Women"
// ("Inter Milan v Arsenal", "Man City v Austria Wien W"), and its header "Women&#039;s Champions
// League" kept the entity. Sportskeeda's "Inter Milan Women v Arsenal Women" was then a second
// match, and seven provisional tickets carried the same game twice.
describe("SportsMole women's previews", () => {
  const women = (path, header) => [path, `<div class="eventBlock"><div class="header"><span>${header}</span></div><div class="date">Dec 16, 2026 8.00pm</div></div><h2>We say: X 1-2 Y</h2>`]
  it('names the teams as women\'s sides, decodes the competition, and keys them like the other sources', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const INTER = '/football/inter-milano-w/women-champions-league/preview/inter-milan-vs-arsenal-prediction-team-news-lineups_611200.html'
    const CITY = '/football/manchester-city-women/women-champions-league/preview/man-city-vs-austria-wien-w-prediction-team-news-lineups_611201.html'
    const LEEDS = '/football/leeds-united/preview/leeds-vs-hull-prediction-team-news-lineups_610001.html'
    stubNetwork([
      [/inter-milan-vs-arsenal/, women(INTER, 'Women&#039;s Champions League')[1]],
      [/man-city-vs-austria-wien-w/, women(CITY, 'Women&#039;s Champions League')[1]],
      [/leeds-vs-hull/, women(LEEDS, 'Championship')[1]],
      ['https://www.sportsmole.co.uk/football/preview/', `<a href="${INTER}">a</a><a href="${CITY}">b</a><a href="${LEEDS}">c</a>`],
    ])
    const { map } = await scrapeSportsMole()
    expect(map.get('intermilanwomen|arsenalwomen')).toMatchObject({ home: 'Inter Milan Women', away: 'Arsenal Women', league: "Women's Champions League" })
    expect(map.get('mancitywomen|austriawienwomen')).toMatchObject({ home: 'Man City Women', away: 'Austria Wien Women' })
    expect(map.get('leeds|hull')).toMatchObject({ home: 'Leeds', away: 'Hull', league: 'Championship' }) // men's games unchanged
    expect(map.has('intermilan|arsenal')).toBe(false)
  })
})

