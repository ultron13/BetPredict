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
import { extractTipLines, sportskeedaFootballLinks, scrapeSportskeeda, tipsFromProvider } from '../../scripts/lib/providers.mjs'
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
      { market: 'Both teams to score', pick: 'Yes', odds: null, oddsKind: null, confidence: null },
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
    expect(e).toMatchObject({ source: 'sk', hg: 2, ag: 1, home: 'Barcelona', away: 'Manchester City', link: URL_BARCA })
    expect(tipsFromProvider(e, 'Barcelona', 'Manchester City').map((t) => [t.market, t.pick])).toEqual([
      ['Result', 'Barcelona to win'], ['Total Goals', 'Over 2.5'], ['Both teams to score', 'Yes'], ['Correct Score', '2-1'],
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
