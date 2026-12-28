import * as providers from '../../scripts/lib/providers.mjs'
import { demargin } from '../../shared/odds.mjs'
import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  parseFixtures, decode, modelPredict, titleCase, scorelineTips, americanToDecimal,
  extractTipLines, parseTeamsFromSlug, tipsFromProvider, scrapeSportsMole, scrapeSportskeeda,
  scrapeSportskeedaSport, parseSportskeedaArticle, SPORTS, providerReport,
} from '../../scripts/lib/providers.mjs'
import { fetchWithRetry, getHtml, getJson, pool, retryable, takeRetries, readCapped, MAX_BODY_BYTES } from '../../scripts/lib/http.mjs'
import http from 'node:http'
import { stubNetwork, bettingexpertHtml, sportsMoleIndex, sportsMoleArticle, sportskeedaIndex } from './net.mjs'
import { partial } from '../fixtures.mjs'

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
  it('ING-04 retries 5xx, 408, 429 and network errors with growing backoff; never other 4xx; counts retries per host', async () => {
    takeRetries()
    const fn = stubNetwork([['https://www.a.test/5', { status: 503, body: 'x' }], ['https://b.test/404', { status: 404, body: 'x' }], ['https://c.test/429', { status: 429, body: 'x' }]])
    const err = await fetchWithRetry('https://www.a.test/5', { retries: 3, backoffMs: 1 }).catch((e) => e)
    expect(err).toMatchObject({ message: 'HTTP 503', status: 503 })
    expect(fn.mock.calls.filter(([u]) => String(u).includes('a.test'))).toHaveLength(4) // 1 + 3 retries
    await expect(fetchWithRetry('https://b.test/404', { retries: 3, backoffMs: 1 })).rejects.toMatchObject({ status: 404 })
    expect(fn.mock.calls.filter(([u]) => String(u).includes('b.test'))).toHaveLength(1) // not retried
    await expect(fetchWithRetry('https://c.test/429', { retries: 1, backoffMs: 1 })).rejects.toMatchObject({ status: 429 })
    expect(takeRetries()).toEqual({ 'a.test': 3, 'c.test': 1 })
    expect(takeRetries()).toEqual({})
    expect([retryable(partial(new Error('reset'))), retryable({ status: 500 }), retryable({ status: 408 }), retryable({ status: 403 }), retryable({ status: 410 })]).toEqual([true, true, true, false, false])
  })
  it('waits longer before each retry', async () => {
    const waits = []
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(partial((f, ms) => { if (ms !== 20000) waits.push(ms); f(); return 0 }))
    stubNetwork([['https://d.test', { status: 500, body: 'x' }]])
    await expect(fetchWithRetry('https://d.test', { retries: 3, backoffMs: 100 })).rejects.toThrow('HTTP 500')
    expect(waits).toEqual([100, 200, 300])
    takeRetries()
  })
  it('aborts slow requests at the timeout', async () => {
    vi.stubGlobal('fetch', (_u, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('aborted')))))
    await expect(fetchWithRetry('https://slow', { retries: 0, timeoutMs: 10 })).rejects.toThrow('aborted')
  })
  // Iteration 82 (code review F5): a real local server, since the bug was in reading the body.
  /** @param {(res: import('node:http').ServerResponse) => void} handler */
  const serve = async (handler) => {
    const srv = http.createServer((_req, res) => handler(res))
    await new Promise((r) => srv.listen(0, '127.0.0.1', () => r(undefined)))
    const addr = /** @type {import('node:net').AddressInfo} */ (srv.address())
    return { url: `http://127.0.0.1:${addr.port}/`, close: () => new Promise((r) => { srv.closeAllConnections(); srv.close(() => r(undefined)) }) }
  }
  it('iteration 82: a body that drips in after the headers is cut off at the timeout, and retried', async () => {
    /** @type {ReturnType<typeof setInterval>[]} */
    const timers = []
    let hits = 0
    const s = await serve((res) => { hits++; res.writeHead(200, { 'content-type': 'text/html' }); res.write('a'); timers.push(setInterval(() => res.write('b'), 50)) })
    try {
      const t0 = Date.now()
      await expect(getHtml(s.url, { timeoutMs: 300, retries: 1, backoffMs: 1 })).rejects.toThrow()
      expect(Date.now() - t0).toBeLessThan(2000)
      expect(hits).toBe(2)
    } finally { timers.forEach(clearInterval); await s.close() }
  })
  it('iteration 82: a body over the size cap is refused, whether declared or streamed, and not retried', async () => {
    let hits = 0
    const s = await serve((res) => { hits++; res.writeHead(200, { 'content-type': 'text/html' }); res.end('x'.repeat(5000)) })
    try {
      await expect(getHtml(s.url, { maxBytes: 4096, retries: 2, backoffMs: 1 })).rejects.toMatchObject({ status: 413, message: 'response larger than 4096 bytes' })
      expect(hits).toBe(1)
      expect(await getHtml(s.url, { maxBytes: 5000 })).toHaveLength(5000)
    } finally { await s.close() }
    const chunked = await serve((res) => { res.writeHead(200); for (let i = 0; i < 10; i++) res.write('y'.repeat(1000)); res.end() })
    try {
      await expect(getHtml(chunked.url, { maxBytes: 4096, retries: 0 })).rejects.toMatchObject({ status: 413 })
    } finally { await chunked.close() }
    // Responses with no stream (test doubles) are measured from their text.
    await expect(readCapped({ text: async () => 'é'.repeat(3) }, 5)).rejects.toMatchObject({ status: 413 })
    expect(await readCapped({ text: async () => 'ok' }, 5)).toBe('ok')
    expect(MAX_BODY_BYTES).toBe(8 * 1024 * 1024)
  })
  it('iteration 82: getJson parses the capped text; malformed JSON is not retried', async () => {
    let hits = 0
    const s = await serve((res) => { hits++; res.writeHead(200, { 'content-type': 'application/json' }); res.end(hits === 1 ? '{"a":1}' : '{nope') })
    try {
      expect(await getJson(s.url)).toEqual({ a: 1 })
      await expect(getJson(s.url, { retries: 2, backoffMs: 1 })).rejects.toThrow(SyntaxError)
      expect(hits).toBe(2)
    } finally { await s.close() }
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

describe('model (A3: the seeded placeholder is retired)', () => {
  it('ALG-INT-01: without a fitted model it reports unavailable and invents nothing', () => {
    for (const sport of SPORTS) {
      const r = modelPredict(partial({ slug: 'a-vs-b', home: 'A', away: 'B' }), sport, '2026-12-04')
      expect(r).toEqual({ probs: null, tips: [], status: 'unavailable', reason: expect.stringMatching(/still being tested/i) })
    }
  })
  it('ALG-INT-02: the output does not depend on the date or a hash seed', () => {
    const fix = { slug: 'a-vs-b', home: 'A', away: 'B' }
    expect(modelPredict(fix, SPORTS[0], '2026-12-04')).toEqual(modelPredict(fix, SPORTS[0], '2027-03-01'))
    expect(/** @type {Record<string, unknown>} */ (providers).hashSeed).toBeUndefined()
    expect(/** @type {Record<string, unknown>} */ (providers).fairOdds).toBeUndefined() // the 7 % margin baked into model prices is gone
  })
})


describe('scraped verdict helpers', () => {
  it('title-cases slugs keeping known acronyms', () => {
    expect(titleCase('psg-fc-nantes')).toBe('PSG FC Nantes')
  })
  it('keeps club prefixes and abbreviations in capitals (or their own mixed case)', () => {
    expect(titleCase('psv-eindhoven')).toBe('PSV Eindhoven')
    expect(titleCase('kf-egnatia')).toBe('KF Egnatia')
    expect(titleCase('fk-kauno-zalgiris')).toBe('FK Kauno Zalgiris')
    expect(titleCase('az-alkmaar')).toBe('AZ Alkmaar')
    expect(titleCase('as-monaco')).toBe('AS Monaco')
    expect(titleCase('nec-nijmegen')).toBe('NEC Nijmegen')
    expect(titleCase('agf')).toBe('AGF')
    expect(titleCase('vfb-stuttgart')).toBe('VfB Stuttgart')
    expect(titleCase('vfl-wolfsburg')).toBe('VfL Wolfsburg')
    expect(titleCase('las-palmas')).toBe('Las Palmas')
    expect(titleCase('telstar')).toBe('Telstar')
    expect(titleCase('willem-ii')).toBe('Willem II')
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
    const tips = tipsFromProvider({ source: 'sk', hg: 2, ag: 0, extra: [partial({ market: 'Total Goals', pick: 'Under 2.5' })] }, 'A', 'B')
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
    // -200 / +150 are exactly 1.5 / 2.5: π = 0.6667 + 0.4 = 1.0667; the power method gives the
    // full-precision, margin-free pair (proportional would give 0.625 / 0.375).
    const [ph, pa] = demargin([1.5, 2.5]).probs
    expect(r.probs).toEqual({ home: ph, draw: 0, away: pa })
    expect(ph).toBeGreaterThan(0.625)
    expect(ph + pa).toBeCloseTo(1, 12)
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
  it('Sportskeeda other sports: the slug\'s date goes with the verdict, so a past preview can leave the slate (2026-12-13)', async () => {
    quiet()
    const old = '/basketball/okc-thunder-vs-brooklyn-nets-preview-betting-tips-game-prediction-mar-18-2025-26-nba-season'
    stubNetwork([
      ['https://www.sportskeeda.com/basketball/okc-thunder-vs-brooklyn-nets', 'Moneyline: Thunder (-900), Nets (+600)'],
      ['https://www.sportskeeda.com/basketball/celtics-vs-knicks', 'Moneyline: Celtics (-200), Knicks (+150)'],
      ['https://www.sportskeeda.com/basketball', `<a href="${old}">x</a><a href="/basketball/celtics-vs-knicks-prediction-odds">y</a>`],
    ])
    const { map } = await scrapeSportskeedaSport('basketball', ['https://www.sportskeeda.com/basketball'])
    expect(map.get('okc thunder|brooklyn nets')?.matchDate ?? [...map.values()].find((v) => v.link.endsWith(old))?.matchDate).toBe('2026-03-18')
    expect(map.get('celtics|knicks')).not.toHaveProperty('matchDate')
  })
  it('Sportskeeda other sports: unreachable sections are an error', async () => {
    quiet()
    stubNetwork([])
    expect((await scrapeSportskeedaSport('cricket', ['https://www.sportskeeda.com/cricket'])).report).toMatchObject({ status: 'error', error: 'section pages unreachable' })
  }, 10000)
})
