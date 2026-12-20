// bettingexpert's community tipsters as an expert source (`bet`), user request 2026-12-18:
// "let's also use it as an expert, scrape all the experts' predictions", then "also add the
// Asian handicap and all other markets". Checked 2026-12-18: robots.txt allows match pages for
// all user agents; the terms of use were not reviewed (shared/sources.mjs says so).
// The pages embed their data as an escaped JSON string (Next.js), as the fixtures below do.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { parseTipCounts, parseTipRecords, marketOf, periodOf, tipsFromPage, scrapeBettingexpertTips, BET_MAX_PAGES } from '../../scripts/lib/bettingexpert-tips.mjs'
import { gradeTip, settleTip } from '../../shared/predictions.mjs'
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

  // Iteration 66+1: "in ordinary time" and ice-hockey results are regulation-time bets, and the
  // results feeds give final scores with overtime included.
  describe('regulation-time tips', () => {
    const recOf = (oneliner, slug = 'basketball/lakers-vs-celtics', home = 'Lakers', away = 'Celtics') => parseTipRecords(page(tip({ oneliner, slug, home, away })))[0]

    it('marks ordinary-time totals and ice-hockey or three-way results', () => {
      const of = (label, sport, slug, home, away) => { const r = recOf(label, slug, home, away); return periodOf(r, sport, marketOf(r, sport).market) }
      expect(of('under 210.5 points in ordinary time (OU)', 'basketball')).toEqual({ period: 'regulation' })
      expect(of('Over 210.5 points in full event (OU)', 'basketball')).toEqual({})
      expect(of('Lakers to win', 'basketball')).toEqual({})
      expect(of('Lakers to win (1X2)', 'basketball')).toEqual({ period: 'regulation' })
      const h = ['ice-hockey', 'ice-hockey/rangers-vs-bruins', 'Rangers', 'Bruins']
      expect(of('Rangers to win', ...h)).toEqual({ period: 'regulation', overtimeMargin: 1 })
      expect(of('Over 5.5 in ordinary time', ...h)).toEqual({ period: 'regulation', overtimeMargin: 1 })
      expect(of('Over 2.5', 'football', 'football/arsenal-vs-chelsea', 'Arsenal', 'Chelsea')).toEqual({})
    })

    it('keeps a regulation pick apart from the full-event pick of the same market, and says so', () => {
      const t = (oneliner) => tip({ oneliner, slug: 'basketball/lakers-vs-celtics', home: 'Lakers', away: 'Celtics' })
      const { tips } = tipsFromPage(page(t('Under 210.5 points in ordinary time (OU)'), t('Under 210.5 points in full event (OU)')), 'basketball', 'lakers-vs-celtics')
      expect(tips).toHaveLength(2)
      const reg = tips.find((x) => x.period === 'regulation')
      expect(reg).toMatchObject({ market: 'Total Points', pick: 'Under 210.5' })
      expect(reg.note).toMatch(/Regulation time only/)
      expect(tips.find((x) => !x.period).note).not.toMatch(/Regulation/)
    })

    it('grades only what the final score settles either way', () => {
      const reg = (market, pick, extra = {}) => ({ source: 'bet', market, pick, period: 'regulation', ...extra })
      for (const grade of [gradeTip, settleTip]) {
        const g = (t, hg, ag) => grade(t, hg, ag, 'Lakers', 'Celtics')
        // Under: under the line at the end means under it after regulation; over it, not known.
        expect(g(reg('Total Points', 'Under 210.5'), 100, 100)).toBe('won')
        expect(g(reg('Total Points', 'Under 210.5'), 110, 105)).toBe('void')
        // Over: under the line at the end means it lost; over it, overtime may have done it.
        expect(g(reg('Total Points', 'Over 210.5'), 100, 100)).toBe('lost')
        expect(g(reg('Total Points', 'Over 210.5'), 110, 105)).toBe('void')
        // Basketball's overtime ends by any margin: a regulation result is never known.
        expect(g(reg('Match Result', 'Lakers to win'), 120, 100)).toBe('void')
        // A full-event tip is graded as before.
        expect(g({ source: 'bet', market: 'Total Points', pick: 'Over 210.5' }, 110, 105)).toBe('won')
      }
      // Ice hockey: overtime or a shootout wins by one goal, so a wider margin came in regulation.
      const h = (pick, hg, ag) => gradeTip(reg('Match Result', pick, { overtimeMargin: 1 }), hg, ag, 'Rangers', 'Bruins')
      expect(h('Rangers to win', 4, 2)).toBe('won')
      expect(h('Bruins to win', 4, 2)).toBe('lost')
      expect(h('Draw', 4, 2)).toBe('lost')
      expect(h('Rangers to win', 3, 2)).toBe('void') // perhaps in overtime
      expect(h('Draw', 3, 2)).toBe('void')
      expect(settleTip(reg('Match Result', 'Rangers to win', { overtimeMargin: 1 }), 5, 1, 'Rangers', 'Bruins')).toBe('won')
      // Quarter-line totals: only a full win of an under, or a full loss of an over, is certain.
      expect(gradeTip(reg('Total Goals', 'Under 5.25', { overtimeMargin: 1 }), 2, 2, 'Rangers', 'Bruins')).toBe('won')
      expect(gradeTip(reg('Total Goals', 'Under 5.25', { overtimeMargin: 1 }), 3, 2, 'Rangers', 'Bruins')).toBe('void')
    })
  })
})
