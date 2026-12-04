import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  parseFixtures, decode, hashSeed, modelPredict, fairOdds, titleCase, scorelineTips, americanToDecimal,
  extractTipLines, parseTeamsFromSlug, tipsFromProvider, scrapeSportsMole, scrapeSportskeeda,
  scrapeSportskeedaSport, parseSportskeedaArticle, SPORTS, providerReport,
} from '../../scripts/lib/providers.mjs'
import { fetchWithRetry, getHtml, getJson, pool } from '../../scripts/lib/http.mjs'
import { stubNetwork, bettingexpertHtml, sportsMoleIndex, sportsMoleArticle, sportskeedaIndex } from './net.mjs'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })
const quiet = () => { vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {}) }

describe('http helpers', () => {
  it('returns 2xx responses and sends a user agent', async () => {
    const f = stubNetwork([['https://ok', 'hello'], ['https://json', { a: 1 }]])
    expect(await getHtml('https://ok')).toBe('hello')
    expect(await getJson('https://json')).toEqual({ a: 1 })
    expect(f.mock.calls[0][1].headers['User-Agent']).toMatch(/Mozilla/)
  })
  it('retries failures with backoff then throws', async () => {
    let n = 0
    stubNetwork([['https://flaky', () => (++n < 2 ? new Error('reset') : 'ok')], ['https://down', { status: 503, body: 'x' }]])
    expect(await getHtml('https://flaky', { backoffMs: 1 })).toBe('ok')
    await expect(fetchWithRetry('https://down', { retries: 1, backoffMs: 1 })).rejects.toThrow('HTTP 503')
  })
  it('aborts slow requests at the timeout', async () => {
    vi.stubGlobal('fetch', (_u, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('aborted')))))
    await expect(fetchWithRetry('https://slow', { retries: 0, timeoutMs: 10 })).rejects.toThrow('aborted')
  })
  it('pools work with a concurrency cap and drops failures', async () => {
    let active = 0
    let peak = 0
    const out = await pool([1, 2, 3, 4, 5], 2, async (x) => {
      active++; peak = Math.max(peak, active)
      await new Promise((r) => setTimeout(r, 2))
      active--
      if (x === 3) throw new Error('bad')
      return x * 10
    })
    expect(out).toEqual([10, 20, 40, 50])
    expect(peak).toBeLessThanOrEqual(2)
    expect(await pool([], 3, async () => 1)).toEqual([])
  })
})

describe('bettingexpert fixtures', () => {
  it('parses fixtures, decodes entities, de-duplicates and caps', () => {
    const html = bettingexpertHtml('football', [
      ['arsenal-vs-chelsea', '15:00', 'Arsenal', 'Chelsea'],
      ['arsenal-vs-chelsea', '15:00', 'Arsenal', 'Chelsea'],
      ['brighton-vs-hove', 'Live', 'Brighton &amp; Hove', 'Nott&#x27;m Forest'],
    ]) + '<a href="/football/x-vs-y"><div class="font-ms truncate">Only one</div></a>'
    const fx = parseFixtures(html, 'football')
    expect(fx).toHaveLength(2)
    expect(fx[0]).toEqual({ slug: 'arsenal-vs-chelsea', home: 'Arsenal', away: 'Chelsea', kickoff: '15:00', link: 'https://www.bettingexpert.com/football/arsenal-vs-chelsea' })
    expect(fx[1]).toMatchObject({ home: 'Brighton & Hove', away: "Nott'm Forest", kickoff: 'TBD' })
    expect(parseFixtures(html, 'football', 1)).toHaveLength(1)
    expect(parseFixtures('<a href="/football/a-vs-b"><div class="font-ms truncate">A</div><div class="font-ms truncate">B</div></a>', 'football')[0].kickoff).toBe('TBD')
  })
  it('decodes the supported entities', () => {
    expect(decode(' &quot;a&quot; &lt;b&gt; &#39;c&#39; ')).toBe(`"a" <b> 'c'`)
  })
})

describe('model', () => {
  it('is deterministic per matchup and date', () => {
    const a = hashSeed('x|2026-01-01')
    const b = hashSeed('x|2026-01-01')
    expect(a()).toBe(b())
    const fix = { slug: 'a-vs-b', home: 'A', away: 'B' }
    expect(modelPredict(fix, SPORTS[0], '2026-01-01')).toEqual(modelPredict(fix, SPORTS[0], '2026-01-01'))
  })
  it('produces sport-appropriate markets with labelled fair odds', () => {
    for (const sport of SPORTS) {
      for (const slug of ['a-vs-b', 'c-vs-d', 'e-vs-f', 'g-vs-h', 'i-vs-j', 'k-vs-l']) {
        const { probs, tips } = modelPredict({ slug, home: 'H', away: 'A' }, sport, '2026-12-04')
        expect(probs.home + probs.draw + probs.away).toBeCloseTo(1, 1)
        if (!sport.draws) expect(probs.draw).toBe(0)
        expect(tips.every((t) => t.source === 'model' && t.oddsKind === 'model-fair' && t.odds >= 1.05)).toBe(true)
        const markets = tips.map((t) => t.market)
        if (['football', 'ice-hockey', 'handball'].includes(sport.key)) expect(markets).toContain('Total Goals')
        else expect(markets).toContain('Total Points')
        if (sport.draws) expect(markets).toContain('Both Teams To Score')
      }
    }
  })
  it('bounds fair odds', () => {
    expect(fairOdds(0.99)).toBeGreaterThanOrEqual(1.05)
    expect(fairOdds(0.0001)).toBe(31)
  })
})

describe('scraped verdict helpers', () => {
  it('title-cases slugs keeping known acronyms', () => {
    expect(titleCase('psg-fc-nantes')).toBe('PSG FC Nantes')
  })
  it('derives tips from a scoreline without inventing prices', () => {
    const t = scorelineTips(2, 1, 'A', 'B')
    expect(t.map((x) => x.pick)).toEqual(['A to win', '2-1', 'Over 2.5', 'Yes'])
    expect(t.every((x) => x.odds === null && x.confidence === null)).toBe(true)
    expect(scorelineTips(0, 0, 'A', 'B').map((x) => x.pick)).toEqual(['Draw', '0-0', 'Under 2.5', 'No'])
    expect(scorelineTips(0, 1, 'A', 'B')[0].pick).toBe('B to win')
  })
  it('converts American odds', () => {
    expect(americanToDecimal(-200)).toBe(1.5)
    expect(americanToDecimal(150)).toBe(2.5)
  })
  it('extracts "Tip N" lines', () => {
    const html = 'x Tip 1: Match Result - Arsenal to win (odds). more Tip 2: <b>Both Teams To Score</b> - Yes. Tip 3: no separator here Tip 4: ' + 'M'.repeat(50) + ' - x'
    expect(extractTipLines(html)).toEqual([
      { market: 'Match Result', pick: 'Arsenal to win', odds: null, oddsKind: null, confidence: null },
      { market: 'Both Teams To Score', pick: 'Yes', odds: null, oddsKind: null, confidence: null },
    ])
  })
  it('splits Sportskeeda slugs into teams', () => {
    expect(parseTeamsFromSlug('boston-celtics-vs-new-york-knicks-prediction-odds')).toEqual({ home: 'Boston Celtics', away: 'New York Knicks', awaySlug: 'new-york-knicks' })
    expect(parseTeamsFromSlug('solo')).toMatchObject({ home: 'Solo', away: '' })
  })
  it('orders explicit tips before scoreline-derived ones', () => {
    const tips = tipsFromProvider({ source: 'sk', hg: 2, ag: 0, extra: [{ market: 'Total Goals', pick: 'Under 2.5' }] }, 'A', 'B')
    expect(tips.map((t) => t.market)).toEqual(['Total Goals', 'Correct Score'])
    expect(tipsFromProvider({ source: 'sm', hg: 1, ag: 1 }, 'A', 'B')).toHaveLength(4)
    expect(tipsFromProvider({ source: 'sk', hg: null, ag: null, extra: [] }, 'A', 'B')).toEqual([])
  })
  it('reports provider status truthfully', () => {
    expect(providerReport(3)).toMatchObject({ status: 'ok', count: 3 })
    expect(providerReport(0)).toMatchObject({ status: 'empty', count: 0 })
    expect(providerReport(0, 'boom')).toMatchObject({ status: 'error', error: 'boom' })
  })
})

describe('Sportskeeda article parsing', () => {
  it('reads a quoted moneyline and orients implied probabilities', () => {
    const html = '<script>x</script><p>Moneyline: Celtics (-200), Knicks (+150)</p>'
    const r = parseSportskeedaArticle(html, 'Celtics', 'Knicks')
    expect(r.tips[0]).toMatchObject({ market: 'Moneyline', pick: 'Celtics to win', odds: 1.5, oddsKind: 'quoted', confidence: null })
    expect(r.probs.home).toBeGreaterThan(r.probs.away)
    const flipped = parseSportskeedaArticle('Moneyline: Knicks (+150), Celtics (-200)', 'Celtics', 'Knicks')
    expect(flipped.probs.home).toBeGreaterThan(flipped.probs.away)
    expect(flipped.tips[0].pick).toBe('Celtics to win')
    const unknown = parseSportskeedaArticle('Moneyline: Foo (-200), Bar (+150)', 'Celtics', 'Knicks')
    expect(unknown.probs.home).toBeGreaterThan(unknown.probs.away) // unmatched names: listed order kept
  })
  it('falls back to stated favourites, else nothing', () => {
    expect(parseSportskeedaArticle('<p>The Lakers are favored tonight.</p>', 'Lakers', 'Suns').tips[0]).toMatchObject({ pick: 'The Lakers to win', odds: null })
    expect(parseSportskeedaArticle('<p>Nothing useful.</p>', 'A', 'B').tips).toEqual([])
    expect(parseSportskeedaArticle('Tip 1: Moneyline - Suns to win.', 'A', 'B').tips).toHaveLength(1)
  })
})

describe('scrapers (mocked network)', () => {
  it('SportsMole: collects verdicts and reports ok', async () => {
    quiet()
    stubNetwork([
      ['https://www.sportsmole.co.uk/football/preview/', sportsMoleIndex([['arsenal', 'chelsea'], ['arsenal', 'chelsea'], ['leeds', 'hull']])],
      [/arsenal-vs-chelsea/, sportsMoleArticle('Arsenal', 2, 1, 'Chelsea')],
      [/leeds-vs-hull/, '<p>No verdict yet</p>'],
    ])
    const { map, report } = await scrapeSportsMole()
    expect([...map.keys()]).toEqual(['arsenal|chelsea'])
    expect(map.get('arsenal|chelsea')).toMatchObject({ source: 'sm', hg: 2, ag: 1, home: 'Arsenal', away: 'Chelsea' })
    expect(report).toMatchObject({ status: 'ok', count: 1 })
  })
  it('SportsMole: index failure becomes an error report', async () => {
    quiet()
    stubNetwork([['https://www.sportsmole.co.uk', { status: 500, body: '' }]])
    const { map, report } = await scrapeSportsMole()
    expect(map.size).toBe(0)
    expect(report.status).toBe('error')
  }, 10000)
  it('Sportskeeda football: scorelines and tip lines', async () => {
    quiet()
    stubNetwork([
      [/inter-vs-milan/, '<p>Prediction: Inter 2-2 Milan</p>'],
      [/roma-vs-lazio/, '<p>Tip 1: Match Result - Roma to win.</p>'],
      [/napoli-vs-genoa/, '<p>Nothing</p>'],
      ['https://www.sportskeeda.com/football', sportskeedaIndex([['inter', 'milan'], ['roma', 'lazio'], ['napoli', 'genoa']])],
    ])
    const { map, report } = await scrapeSportskeeda()
    expect(map.get('inter|milan')).toMatchObject({ hg: 2, ag: 2, extra: [] })
    expect(map.get('roma|lazio')).toMatchObject({ hg: null, extra: [{ pick: 'Roma to win' }] })
    expect(map.has('napoli|genoa')).toBe(false)
    expect(report.count).toBe(2)
  })
  it('Sportskeeda football: failure is reported', async () => {
    quiet()
    stubNetwork([['https://www.sportskeeda.com/football', new Error('dns')]])
    expect((await scrapeSportskeeda()).report).toMatchObject({ status: 'error' })
  }, 10000)
  it('Sportskeeda other sports: finds articles across section pages', async () => {
    quiet()
    stubNetwork([
      ['https://www.sportskeeda.com/basketball/nba', '<a href="https://www.sportskeeda.com/basketball/celtics-vs-knicks-prediction-odds">x</a><a href="/basketball/celtics-vs-knicks-prediction-odds">dup</a>'],
      ['https://www.sportskeeda.com/basketball/celtics-vs-knicks', 'Moneyline: Celtics (-200), Knicks (+150)'],
      ['https://www.sportskeeda.com/basketball/heat-vs-magic', '<p>no tips</p>'],
      ['https://www.sportskeeda.com/basketball', '<a href="/basketball/lakers-vs-suns-news">x</a><a href="/basketball/heat-vs-magic-preview">y</a><a href="/basketball/x-vs-prediction">z</a>'],
    ])
    const { map, report } = await scrapeSportskeedaSport('basketball', ['https://www.sportskeeda.com/basketball', 'https://www.sportskeeda.com/basketball/nba', 'https://www.sportskeeda.com/missing'])
    expect([...map.keys()]).toEqual(['celtics|knicks'])
    expect(map.get('celtics|knicks').probs).toBeTruthy()
    expect(report).toMatchObject({ status: 'ok', count: 1 })
  })
  it('Sportskeeda other sports: unreachable sections are an error', async () => {
    quiet()
    stubNetwork([])
    expect((await scrapeSportskeedaSport('cricket', ['https://www.sportskeeda.com/cricket'])).report).toMatchObject({ status: 'error', error: 'section pages unreachable' })
  }, 10000)
})
