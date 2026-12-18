// bettingexpert's community tipsters as an expert source (`bet`), user request 2026-12-18:
// "let's also use it as an expert, scrape all the experts' predictions", then "also add the
// Asian handicap and all other markets". Checked 2026-12-18: robots.txt allows match pages for
// all user agents; the terms of use were not reviewed (shared/sources.mjs says so).
// The pages embed their data as an escaped JSON string (Next.js), as the fixtures below do.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { parseTipCounts, parseTipRecords, marketOf, tipsFromPage, scrapeBettingexpertTips, BET_MAX_PAGES } from '../../scripts/lib/bettingexpert-tips.mjs'
import { sourceById } from '../../shared/sources.mjs'
import { SOURCES as SLATE_SOURCES, buildSportMatches } from '../../scripts/lib/slate.mjs'
import { PROVIDERS } from '../../src/lib/catalog.js'
import { validateEntries } from '../../scripts/lib/feed-validation.mjs'

afterEach(() => { vi.restoreAllMocks() })

/** The page's JSON as the site embeds it: inside a JS string, quotes escaped. */
const embed = (obj) => `<script>self.__next_f.push([1,"${JSON.stringify(obj).replace(/"/g, '\\"')}"])</script>`

let n = 0
/** One community tip record as the site publishes it. */
function tip({ slug = 'football/arsenal-vs-chelsea', home = 'Arsenal', away = 'Chelsea', oneliner, odds = 2, handicap = null, user = 'ann', yieldPct = 5.24, deleted = false, approved = true }) {
  n++
  return {
    _id: `id${n}`, guid: `g${n}`, tipId: 1000 + n, status: 'pending', isWin: null, isApproved: approved, isDeleted: deleted,
    oneliner, bet: { stake: 5, handicap, odds }, event: { id: 7, slug }, match: { home: { name: home }, away: { name: away }, time: '2026-12-18T20:00:00Z' },
    bookmaker: { name: 'Book' }, user: { username: user, stats: { rating: 3, yield: yieldPct, profit: 12 } },
  }
}
const page = (...tips) => `<html>${embed({ tips })}</html>`

describe('bettingexpert tipsters (bet)', () => {
  it('reads the tip count of each match on a sport list page', () => {
    const html = embed({ events: [
      { slug: 'football/arsenal-vs-chelsea', name: 'x', tipCount: 7 },
      { slug: 'football/leeds-vs-hull', tipCount: 0 },
      { slug: 'basketball/a-vs-b', tipCount: 3 },
    ] })
    const counts = parseTipCounts(html, 'football')
    expect([...counts]).toEqual([['arsenal-vs-chelsea', 7], ['leeds-vs-hull', 0]])
  })

  it('parses each tip once, skipping deleted and unapproved ones, and keeps unrealistic prices out', () => {
    const a = tip({ oneliner: 'Arsenal to win', odds: 1.8 })
    const records = parseTipRecords(page(a, a, tip({ oneliner: 'Draw', deleted: true }), tip({ oneliner: 'Draw', approved: false }), tip({ oneliner: 'Over 2.5', odds: 5000 })))
    expect(records).toHaveLength(2)
    expect(records[0]).toMatchObject({ label: 'Arsenal to win', code: '', odds: 1.8, home: 'Arsenal', away: 'Chelsea', tipster: 'ann', tipsterYield: 5.24, slug: 'football/arsenal-vs-chelsea' })
    expect(records[1].odds).toBeNull()
  })

  it('writes every market in the app vocabulary, keeping unknown markets under Other', () => {
    const of = (oneliner, extra = {}, sport = 'football') => marketOf(parseTipRecords(page(tip({ oneliner, ...extra })))[0], sport)
    expect(of('Chelsea -0.75 (AH)', { handicap: -0.75 })).toEqual({ market: 'Asian Handicap', pick: 'Chelsea -0.75' })
    expect(of('Arsenal +1.5 (AH)', { handicap: 1.5 })).toEqual({ market: 'Asian Handicap', pick: 'Arsenal +1.5' })
    expect(of('Chelsea (+2) (EH)')).toEqual({ market: 'European Handicap', pick: 'Chelsea (+2)' })
    expect(of('Arsenal draw no bet')).toEqual({ market: 'Draw No Bet', pick: 'Arsenal' })
    expect(of('Arsenal (DNB)')).toEqual({ market: 'Draw No Bet', pick: 'Arsenal' })
    expect(of('Arsenal or draw (DC)')).toEqual({ market: 'Double Chance', pick: 'Arsenal or draw' })
    expect(of('Draw')).toEqual({ market: 'Match Result', pick: 'Draw' })
    expect(of('Chelsea to win (1X2)')).toEqual({ market: 'Match Result', pick: 'Chelsea to win' })
    expect(of('Over 2.5')).toEqual({ market: 'Total Goals', pick: 'Over 2.5' })
    expect(of('under 210.5 points in ordinary time (OU)', {}, 'basketball')).toEqual({ market: 'Total Points', pick: 'Under 210.5' })
    expect(of('Over 8.5', {}, 'baseball')).toEqual({ market: 'Total Runs', pick: 'Over 8.5' })
    expect(of('Both teams to score: yes')).toEqual({ market: 'Both Teams To Score', pick: 'Yes' })
    expect(of('Under 2 goals in 1st half (FHOU)')).toEqual({ market: 'Other (FHOU)', pick: 'Under 2 goals in 1st half' })
    expect(of('Saka anytime scorer')).toEqual({ market: 'Other', pick: 'Saka anytime scorer' })
  })

  it('keeps one pick per market: the majority, with the median quoted price; a tie keeps none', () => {
    const html = page(
      tip({ oneliner: 'Arsenal to win', odds: 1.8, user: 'a' }),
      tip({ oneliner: 'Arsenal to win', odds: 2.0, user: 'b' }),
      tip({ oneliner: 'Draw', odds: 3.4, user: 'c' }),
      tip({ oneliner: 'Over 2.5', odds: 1.9, user: 'd' }),
      tip({ oneliner: 'Under 2.5', odds: 1.9, user: 'e' }),
      tip({ oneliner: 'Chelsea +0.5 (AH)', handicap: 0.5, odds: 1.95, user: 'f', yieldPct: null }),
      // another match's tip shown on the same page
      tip({ slug: 'football/leeds-vs-hull', home: 'Leeds', away: 'Hull', oneliner: 'Hull to win' }),
    )
    const out = tipsFromPage(html, 'football', 'arsenal-vs-chelsea')
    expect(out.home).toBe('Arsenal')
    expect(out.tips.map((t) => [t.market, t.pick, t.odds])).toEqual([
      ['Match Result', 'Arsenal to win', 1.9],
      ['Asian Handicap', 'Chelsea +0.5', 1.95],
    ])
    const result = out.tips[0]
    expect(result).toMatchObject({ source: 'bet', oddsKind: 'quoted', confidence: null, sourceUrl: 'https://www.bettingexpert.com/football/arsenal-vs-chelsea' })
    expect(result.note).toMatch(/^2 tipsters: a \(yield \+5\.2 %\), b \(yield \+5\.2 %\); median quoted price; 1 other tipster picked otherwise in this market$/)
    expect(out.tips[1].note).toBe('Tipster: f')
    expect(tipsFromPage(html, 'football', 'nobody-vs-noone')).toBeNull()
  })

  it('reads the busiest pages first, up to the cap, and reports what it found', async () => {
    const fetchHtml = vi.fn(async (url) => {
      if (url.endsWith('/leeds-vs-hull')) throw new Error('HTTP 503')
      return page(tip({ oneliner: 'Arsenal to win' }))
    })
    const counts = { football: new Map([['leeds-vs-hull', 9], ['arsenal-vs-chelsea', 4], ['quiet-vs-match', 0]]) }
    const { map, report } = await scrapeBettingexpertTips(counts, { fetchHtml })
    expect(fetchHtml.mock.calls.map((c) => c[0])).toEqual([
      'https://www.bettingexpert.com/football/leeds-vs-hull', 'https://www.bettingexpert.com/football/arsenal-vs-chelsea',
    ])
    expect([...map.keys()]).toEqual(['football|arsenal|chelsea'])
    expect(report).toMatchObject({ status: 'ok', count: 1, listed: 2 })
    // The entries pass feed validation unchanged.
    expect(validateEntries('bet', map).check).toMatchObject({ accepted: 1, rejected: 0, pruned: 0 })

    const capped = await scrapeBettingexpertTips(counts, { fetchHtml, max: 1 })
    expect(capped.report.listed).toBe(1)
    expect(BET_MAX_PAGES).toBeGreaterThan(0)
  })

  it('reports an error only when every page failed', async () => {
    const { report } = await scrapeBettingexpertTips({ football: new Map([['a-vs-b', 2]]) }, { fetchHtml: async () => { throw new Error('HTTP 403') } })
    expect(report).toMatchObject({ status: 'error', count: 0, error: 'HTTP 403' })
    const empty = await scrapeBettingexpertTips({}, { fetchHtml: async () => '' })
    expect(empty.report.status).toBe('empty')
  })

  it('is registered as an expert source in the registry, the slate and the Data Sources page', () => {
    expect(sourceById('bet')).toMatchObject({ role: 'expert', kind: 'scrape', tipSources: ['bet'] })
    expect(SLATE_SOURCES.bet).toMatchObject({ name: 'bettingexpert tipsters', short: 'BT' })
    expect(PROVIDERS.find((p) => p.id === 'bet')).toMatchObject({ kind: 'expert', reportKey: 'bet' })
  })

  it('a tipster entry joins its fixture on the slate beside the model', () => {
    const fixture = { slug: 'arsenal-vs-chelsea', home: 'Arsenal', away: 'Chelsea', kickoff: '20:00', link: 'https://www.bettingexpert.com/football/arsenal-vs-chelsea' }
    const tips = tipsFromPage(page(tip({ oneliner: 'Chelsea -0.25 (AH)', handicap: -0.25 })), 'football', 'arsenal-vs-chelsea').tips
    const extras = new Map([['bet|arsenal|chelsea', { home: 'Arsenal', away: 'Chelsea', link: fixture.link, tips }]])
    const [match] = buildSportMatches({ key: 'football', name: 'Football', icon: '', draws: true }, [fixture], extras, '2026-12-18')
    expect(match.hasExpert).toBe(true)
    expect(match.tips.find((t) => t.source === 'bet')).toMatchObject({ market: 'Asian Handicap', pick: 'Chelsea -0.25' })
  })
})
