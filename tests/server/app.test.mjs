import { describe, it, expect, vi } from 'vitest'
import request from 'supertest'
import { ClientClosedError, ClientOfflineError, ConnectionTimeoutError, DisconnectsClientError, SocketClosedUnexpectedlyError } from 'redis'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp, parseDateParam, withTimeout, parseTrustProxy, storeUnavailable } from '../../server/app.mjs'
import { createAuth } from '../../server/auth.mjs'
import { slate, match, partial } from '../fixtures.mjs'
import { problemType } from '../../shared/problem.mjs'

function fakeStore(slates = {}, over = {}) {
  return {
    listDates: vi.fn(async () => Object.keys(slates).sort().reverse()),
    getSlate: vi.fn(async (d) => slates[d] ?? null),
    getSlates: vi.fn(async (ds) => ds.map((d) => slates[d]).filter(Boolean)),
    ping: vi.fn(async () => true),
    ...over,
  }
}
const won = match({ id: 'w', result: { status: 'won', score: '1-0', tip: { source: 'model', market: 'Match Result' } } })
const data = {
  '2026-12-02': slate('2026-12-02', [{ key: 'football', name: 'Football', icon: '⚽', count: 2, matches: [won, match({ id: 'p', home: 'Leeds', away: 'Everton' })] }]),
  // distinct teams on each day: the same teams on adjacent slates are one fixture (I-01)
  '2026-12-01': slate('2026-12-01', [{ key: 'football', name: 'Football', icon: '⚽', count: 1, matches: [match({ id: 'f', home: 'Fulham', away: 'Brentford' })] }]),
}
const silent = () => {}

describe('parseDateParam', () => {
  it('accepts absent or real calendar dates only', () => {
    expect(parseDateParam(undefined)).toEqual({ date: undefined })
    expect(parseDateParam('2026-12-01')).toEqual({ date: '2026-12-01' })
    expect(parseDateParam('2026-02-30').error).toBe('invalid_date')
    expect(parseDateParam('slate:*').error).toBe('invalid_date')
    expect(parseDateParam(['2026-12-01']).error).toBe('invalid_date')
  })
  it('times out slow promises', async () => {
    await expect(withTimeout(new Promise(() => {}), 5)).rejects.toThrow('timeout')
    await expect(withTimeout(Promise.resolve(1), 50)).resolves.toBe(1)
  })
})

describe('API', () => {
  it('GET /api/health reports Redis status (503 when down or hanging)', async () => {
    const ok = await request(createApp({ store: fakeStore(data) })).get('/api/health')
    expect(ok.status).toBe(200)
    expect(ok.body).toMatchObject({ status: 'ok', redis: true })
    expect(ok.headers['cache-control']).toBe('no-store')

    const down = await request(createApp({ store: fakeStore(data, { ping: async () => { throw new Error('x') } }) })).get('/api/health')
    expect(down.status).toBe(503)
    expect(down.body).toMatchObject({ status: 'degraded', redis: false })

    const hang = await request(createApp({ store: fakeStore(data, { ping: () => new Promise(() => {}) }), healthTimeoutMs: 20 })).get('/api/health')
    expect(hang.status).toBe(503)
  })

  it('GET /api/slate defaults to the latest date and validates ?date', async () => {
    const app = createApp({ store: fakeStore(data) })
    const latest = await request(app).get('/api/slate')
    expect(latest.status).toBe(200)
    expect(latest.body.slateDate).toBe('2026-12-02')
    expect(latest.headers['cache-control']).toBe('public, max-age=30')
    expect((await request(app).get('/api/slate?date=2026-12-01')).body.slateDate).toBe('2026-12-01')
    expect((await request(app).get('/api/slate?date=2026-11-01')).body).toMatchObject({ type: problemType('not_found'), date: '2026-11-01' })
    const bad = await request(app).get('/api/slate?date=../../etc')
    expect(bad.status).toBe(400)
    expect(bad.body.type).toBe(problemType('invalid_date'))
    expect((await request(app).get('/api/slate?date=a&date=b')).status).toBe(400)
  })

  // 2026-12-12: with only `public, max-age=30` the Vercel CDN never cached these (x-vercel-cache:
  // MISS on every request), so each visitor waited for the function and Redis: /api/slate took
  // 0.4 s warm and 5 s cold. CDN-Cache-Control lets the CDN keep them a minute and serve the
  // last copy while it refreshes; browsers keep their 30 s. Errors carry neither.
  it('public data routes may be cached by the CDN for 60 s (stale up to 5 min while it refreshes); errors may not', async () => {
    const app = createApp({ store: fakeStore(data) })
    for (const path of ['/api/slate', '/api/slate?date=2026-12-01&tickets=count', '/api/dates', '/api/sports', '/api/stats', '/api/accumulators/history']) {
      const r = await request(app).get(path)
      expect(r.status, path).toBe(200)
      expect(r.headers['cache-control'], path).toBe('public, max-age=30')
      expect(r.headers['cdn-cache-control'], path).toBe('max-age=60, stale-while-revalidate=300')
      expect(r.headers['set-cookie'], path).toBeUndefined() // a cookie would make the CDN bypass
    }
    for (const path of ['/api/slate?date=2026-11-01', '/api/slate?date=../x', '/api/stats?days=2', '/api/health']) {
      expect((await request(app).get(path)).headers['cdn-cache-control'], path).toBeUndefined()
    }
  })

  it('serves stored slates normalised: seeded placeholder numbers never leave the server', async () => {
    const legacy = match({
      id: 'old', probs: { home: 0.6, draw: 0.2, away: 0.2 }, probsSource: 'model', modelVersion: undefined,
      tips: [{ source: 'model', market: 'Match Result', pick: 'Arsenal to win', odds: 1.7, oddsKind: 'model-fair', confidence: 4, prob: 0.6 }],
    })
    const stored = { '2026-12-03': slate('2026-12-03', [{ key: 'football', name: 'Football', count: 1, matches: [legacy] }], { accumulators: [{ size: 6, status: 'built', combinedProb: 0.02, legs: [] }] }) }
    const app = createApp({ store: fakeStore(stored) })
    const body = (await request(app).get('/api/slate')).body
    const m = body.sports[0].matches[0]
    expect(m).toMatchObject({ probs: null, probsSource: 'unavailable' })
    expect(m.tips[0]).toMatchObject({ retired: true, odds: null, prob: null, confidence: null })
    expect(body).toMatchObject({ legacyModel: true, accumulators: [{ legacy: true }] })
    expect(stored['2026-12-03'].sports[0].matches[0].probs).toEqual({ home: 0.6, draw: 0.2, away: 0.2 }) // the store copy is untouched
  })

  it('404s when no slates exist', async () => {
    const app = createApp({ store: fakeStore({}) })
    expect((await request(app).get('/api/slate')).body).toMatchObject({ type: problemType('no_slates') })
    expect((await request(app).get('/api/sports')).status).toBe(404)
  })

  it('GET /api/dates returns the index newest first, with void/pending', async () => {
    const res = await request(createApp({ store: fakeStore(data) })).get('/api/dates')
    expect(res.body.map((d) => d.date)).toEqual(['2026-12-02', '2026-12-01'])
    expect(res.body[0]).toEqual({ date: '2026-12-02', total: 2, settled: 1, won: 1, lost: 0, void: 0, pending: 1, postponed: 0, untipped: 0, noSource: 0, duplicates: 0, duplicateIds: [] })
  })

  it('GET /api/sports lists sports for a date', async () => {
    const app = createApp({ store: fakeStore(data) })
    expect((await request(app).get('/api/sports')).body).toEqual([{ key: 'football', name: 'Football', icon: '⚽', count: 2 }])
    expect((await request(app).get('/api/sports?date=2026-01-01')).status).toBe(404)
    expect((await request(app).get('/api/sports?date=nope')).status).toBe(400)
  })

  it('GET /api/stats aggregates the retained window (backward compatible shape)', async () => {
    const res = await request(createApp({ store: fakeStore(data) })).get('/api/stats')
    expect(res.body).toMatchObject({ windowDays: 31, totalMatches: 3, pending: 2, overall: { won: 1, settled: 1, accuracy: 100 } })
    expect(res.body.bySource.model.won).toBe(1)
    expect(res.body).toHaveProperty('predictions')
    expect(res.body.daily).toHaveLength(2)
  })

  it('GET /api/backtest reports the filtered track record and rejects bad filters (Phase 3)', async () => {
    const priced = match({ id: 'bt', home: 'Lyon', away: 'Nice', league: 'Ligue 1', tips: [{ source: 'oddsapi', market: 'Match Result', pick: 'Lyon to win', odds: 2.5, oddsKind: 'bookmaker' }], result: { status: 'won', score: '1-0', tip: { source: 'oddsapi', market: 'Match Result' }, tipResults: ['won'] } })
    const store = fakeStore({ '2026-12-03': slate('2026-12-03', [{ key: 'football', name: 'Football', icon: '⚽', count: 1, matches: [priced] }]) })
    const app = createApp({ store })
    const all = await request(app).get('/api/backtest')
    expect(all.status).toBe(200)
    expect(all.body).toMatchObject({ windowDays: 31, overall: { won: 1, n: 1, staked: 1, profit: 1.5, yield: 1.5 }, facets: { leagues: ['Ligue 1'], sources: ['oddsapi'], from: '2026-12-03', to: '2026-12-03' } })
    expect(all.headers['cache-control']).toMatch(/max-age/)
    const none = await request(app).get('/api/backtest?league=Serie%20A&from=2026-12-01')
    expect(none.body.overall.n).toBe(0)
    expect(none.body.filters).toEqual({ league: 'Serie A', from: '2026-12-01' })
    for (const [q, code] of [['from=2026-02-30x', 'invalid_date'], ['from=2026-12-05&to=2026-12-01', 'invalid_date_range']]) {
      const res = await request(app).get(`/api/backtest?${q}`)
      expect(res.status).toBe(400)
      expect(res.headers['content-type']).toMatch(/problem\+json/)
      expect(res.body).toMatchObject({ type: problemType(code), status: 400 })
    }
    expect(store.getSlates).toHaveBeenCalledTimes(1) // the retained slates and the ledger are cached
  })

  it('GET /api/backtest adds the archived days before the window, each fixture once (iteration 50)', async () => {
    const priced = match({ id: 'bt', home: 'Lyon', away: 'Nice', league: 'Ligue 1', tips: [{ source: 'oddsapi', market: 'Match Result', pick: 'Lyon to win', odds: 2.5, oddsKind: 'bookmaker' }], result: { status: 'won', score: '1-0', tip: { source: 'oddsapi', market: 'Match Result' }, tipResults: ['won'] } })
    const row = (date, extra = {}) => ({ date, sport: 'football', league: 'Serie A', source: 'oddsapi', market: 'Match Result', grade: 'lost', odds: 2, fixture: `football|x|y|${date}`, ...extra })
    const getLedgerArchive = vi.fn(async ({ before } = {}) => [
      { date: '2026-11-20', rows: [row('2026-11-20'), { junk: true }] },
      { date: '2026-12-03', rows: [row('2026-12-03')] }, // inside the window: ignored even if returned
    ].filter((d) => !before || d.date < before))
    const lines = []
    const app = createApp({ store: fakeStore({ '2026-12-03': slate('2026-12-03', [{ key: 'football', name: 'Football', icon: '⚽', count: 1, matches: [priced] }]) }, { getLedgerArchive }), log: (level, event, fields) => lines.push({ level, event, ...fields }) })
    const res = await request(app).get('/api/backtest')
    expect(res.status).toBe(200)
    expect(getLedgerArchive).toHaveBeenCalledWith({ before: '2026-12-03' })
    expect(res.body.history).toEqual({ archive: 'ok', archivedDays: 1, windowFrom: '2026-12-03' })
    expect(res.body.overall).toMatchObject({ won: 1, lost: 1, n: 2, staked: 2, profit: 0.5 })
    expect(res.body.facets).toMatchObject({ from: '2026-11-20', to: '2026-12-03', leagues: ['Ligue 1', 'Serie A'] })
    expect(lines).toContainEqual(expect.objectContaining({ event: 'ledger_archive_rows_dropped', dropped: 1 }))

    const failing = createApp({ store: fakeStore({ '2026-12-03': slate('2026-12-03', [{ key: 'football', name: 'Football', icon: '⚽', count: 1, matches: [priced] }]) }, { getLedgerArchive: async () => { throw new Error('down') } }), log: silent })
    const partial = await request(failing).get('/api/backtest')
    expect(partial.status).toBe(200)
    expect(partial.body.history).toMatchObject({ archive: 'unavailable', archivedDays: 0 })
    expect(partial.body.overall).toMatchObject({ won: 1, n: 1 })

    const plain = await request(createApp({ store: fakeStore(data) })).get('/api/backtest')
    expect(plain.body.history).toMatchObject({ archive: 'none', archivedDays: 0, windowFrom: '2026-12-01' })
  })

  it('GET /api/source-record gives one source’s record and latest picks, and knows its sources (iteration 131)', async () => {
    const tips = [
      { source: 'sa', market: 'Match Result', pick: 'Lyon to win', firstSeenAt: '2026-12-02T06:00:00Z', statedChance: 0.61 },
      { source: 'oddsapi', market: 'Match Result', pick: 'Lyon to win', odds: 2.5, oddsKind: 'bookmaker' },
    ]
    const m = match({ id: 'bt', home: 'Lyon', away: 'Nice', league: 'Ligue 1', tips, result: { status: 'won', score: '1-0', tip: { source: 'sa', market: 'Match Result', pick: 'Lyon to win' }, tipResults: ['won', 'won'] } })
    const row = { date: '2026-11-20', sport: 'football', league: 'Serie A', source: 'sa', market: 'Match Result', grade: 'lost', odds: null, fixture: 'f' }
    const store = fakeStore({ '2026-12-03': slate('2026-12-03', [{ key: 'football', name: 'Football', icon: '⚽', count: 1, matches: [m] }]) }, { getLedgerArchive: async () => [{ date: '2026-11-20', rows: [row] }] })
    const app = createApp({ store })
    const res = await request(app).get('/api/source-record?source=sa')
    expect(res.status).toBe(200)
    expect(res.headers['cache-control']).toMatch(/max-age/)
    expect(res.body).toMatchObject({ source: 'sa', windowDays: 31, overall: { won: 1, lost: 1, n: 2, staked: 0 }, history: { archivedDays: 1 }, facets: { from: '2026-11-20', to: '2026-12-03', sources: ['sa'] } })
    expect(res.body.recent).toEqual([expect.objectContaining({ home: 'Lyon', away: 'Nice', pick: 'Lyon to win', grade: 'won', score: '1-0', firstSeenAt: '2026-12-02T06:00:00Z' })])
    // The source's own percentage is checked in total, never published for a match (iteration 147).
    expect(res.body.chances).toMatchObject({ statesChance: true, overall: { n: 1, won: 1, stated: 0.61 }, bands: [{ from: 60, n: 1 }] })
    for (const q of ['', '&legs=packed', '&tickets=count']) {
      const s = await request(app).get(`/api/slate?date=2026-12-03${q}`)
      expect(s.status).toBe(200)
      expect(s.text).toContain('Lyon to win')
      expect(s.text).not.toContain('statedChance')
    }
    // The same numbers as the backtest filtered to the source.
    expect((await request(app).get('/api/backtest?source=sa')).body.overall).toEqual(res.body.overall)
    // A source that never had a graded pick is a real page with an empty record.
    const empty = await request(app).get('/api/source-record?source=model')
    expect(empty.body).toMatchObject({ source: 'model', overall: { n: 0 }, recent: [] })
    expect((await request(app).get('/api/source-record?source=nope')).status).toBe(404)
    expect((await request(app).get('/api/source-record')).status).toBe(404)
    expect((await request(app).get('/api/source-record?source=sa&source=sm')).status).toBe(404)
  })

  it('GET /api/stats?days= limits the window and rejects other periods', async () => {
    const app = createApp({ store: fakeStore(data) })
    const week = await request(app).get('/api/stats?days=7')
    expect(week.status).toBe(200)
    expect(week.body.windowDays).toBe(7)
    for (const bad of ['3', 'abc', '31.5', '']) {
      const res = await request(app).get(`/api/stats?days=${bad}`)
      expect(res.status).toBe(400)
      expect(res.body.type).toBe(problemType('invalid_days'))
    }
    expect((await request(app).get('/api/stats?days=31')).body.windowDays).toBe(31)
  })

  it('falls back to per-slate reads when the store has no getSlates', async () => {
    const store = fakeStore(data)
    delete store.getSlates
    expect((await request(createApp({ store })).get('/api/dates')).body).toHaveLength(2)
  })

  it('caches reads and can clear the cache', async () => {
    const store = fakeStore(data)
    const app = createApp({ store })
    await request(app).get('/api/stats')
    await request(app).get('/api/dates')
    expect(store.listDates).toHaveBeenCalledTimes(1)
    app.locals.clearCache()
    await request(app).get('/api/stats')
    expect(store.listDates).toHaveBeenCalledTimes(2)
  })

  it('returns a stable 500 and logs when the store fails', async () => {
    const log = vi.fn()
    const store = fakeStore(data, { listDates: async () => { throw new Error('ECONNREFUSED') } })
    const res = await request(createApp({ store, log })).get('/api/stats')
    expect(res.status).toBe(500)
    expect(res.body).toMatchObject({ type: problemType('internal_error'), requestId: res.headers['x-request-id'] })
    expect(log).toHaveBeenCalledWith('error', 'request_failed', expect.objectContaining({ path: '/api/stats', error: 'ECONNREFUSED', requestId: res.headers['x-request-id'] }))
  })

  it('B-05-1 every response carries a request id; a well-formed incoming one is kept, anything else replaced', async () => {
    const app = createApp({ store: fakeStore(data) })
    const a = await request(app).get('/api/health')
    const b = await request(app).get('/api/health')
    expect(a.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/)
    expect(b.headers['x-request-id']).not.toBe(a.headers['x-request-id'])
    const kept = await request(app).get('/api/health').set('X-Request-Id', 'lb-7f3a9c21.req_01')
    expect(kept.headers['x-request-id']).toBe('lb-7f3a9c21.req_01')
    for (const bad of ['short', 'x'.repeat(65), 'has space in it', 'inject"quote"here']) {
      const r = await request(app).get('/api/health').set('X-Request-Id', bad)
      expect(r.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/)
    }
  })

  it('uses the default JSON logger', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(silent)
    const store = fakeStore(data, { getSlate: async () => { throw new Error('boom') } })
    await request(createApp({ store })).get('/api/slate?date=2026-12-01')
    expect(JSON.parse(spy.mock.calls[0][0])).toMatchObject({ level: 'error', msg: 'request_failed' })
    spy.mockRestore()
  })

  it('JSON 404 for unknown API routes; security headers; GET-only CORS', async () => {
    const app = createApp({ store: fakeStore(data), corsOrigin: ['https://app.example'] })
    const res = await request(app).get('/api/unknown').set('Origin', 'https://app.example')
    expect(res.status).toBe(404)
    expect(res.body).toMatchObject({ type: problemType('not_found') })
    expect(res.headers['x-powered-by']).toBeUndefined()
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['access-control-allow-origin']).toBe('https://app.example')
    const other = await request(app).get('/api/dates').set('Origin', 'https://evil.example')
    expect(other.headers['access-control-allow-origin']).toBeUndefined()
  })

  it('rate limits the API', async () => {
    const app = createApp({ store: fakeStore(data), rateLimitPerMin: 2 })
    await request(app).get('/api/dates')
    await request(app).get('/api/dates')
    expect((await request(app).get('/api/dates')).status).toBe(429)
  })

  it('ignores a client-supplied X-Forwarded-For unless a proxy is configured', async () => {
    const hit = (app, ip) => request(app).get('/api/dates').set('X-Forwarded-For', ip)
    // Default: the header is not trusted, so made-up IPs cannot reset the limit.
    const direct = createApp({ store: fakeStore(data), rateLimitPerMin: 2 })
    await hit(direct, '10.0.0.1')
    await hit(direct, '10.0.0.2')
    expect((await hit(direct, '10.0.0.3')).status).toBe(429)
    // Behind one proxy: the proxy's header identifies each client.
    const proxied = createApp({ store: fakeStore(data), rateLimitPerMin: 2, trustProxy: 1 })
    await hit(proxied, '10.0.0.1')
    await hit(proxied, '10.0.0.1')
    expect((await hit(proxied, '10.0.0.1')).status).toBe(429)
    expect((await hit(proxied, '10.0.0.2')).status).toBe(200)
  })

  it('parses TRUST_PROXY safely', () => {
    for (const off of [undefined, '', 'false', '0', 'off', 'no', ' FALSE ']) expect(parseTrustProxy(off)).toBe(false)
    expect(parseTrustProxy('true')).toBe(1)
    expect(parseTrustProxy('2')).toBe(2)
    expect(parseTrustProxy('99')).toBe(10)
    expect(parseTrustProxy('loopback, 10.0.0.0/8')).toEqual(['loopback', '10.0.0.0/8'])
  })

  it('serves the SPA with a history fallback when dist exists', async () => {
    const dist = await mkdtemp(join(tmpdir(), 'dist-'))
    await writeFile(join(dist, 'index.html'), '<!doctype html><div id="root"></div>')
    await writeFile(join(dist, 'app.js'), 'console.log(1)')
    const app = createApp({ store: fakeStore(data), distDir: dist })
    expect((await request(app).get('/app.js')).text).toContain('console.log')
    const deep = await request(app).get('/predictions?sport=football')
    expect(deep.status).toBe(200)
    expect(deep.text).toContain('id="root"')
    // Not a page: the same shell, with a real 404 (live 2026-12-14 these were 200).
    for (const p of ['/nope', '/predictions/extra']) {
      const miss = await request(app).get(p)
      expect(miss.status).toBe(404)
      expect(miss.text).toContain('id="root"')
    }
    expect((await request(app).post('/predictions')).status).toBe(404)
    expect((await request(createApp({ store: fakeStore(data), distDir: join(dist, 'missing') })).get('/x')).status).toBe(404)
  })

  it('B-44 a missing asset is a 404 that is never cached (Vercel rewrites it to /api/missing-asset)', async () => {
    const app = createApp({ store: fakeStore(data) })
    for (const method of ['get', 'head']) {
      const res = await request(app)[method]('/api/missing-asset')
      expect(res.status).toBe(404)
      expect(res.headers['cache-control']).toBe('no-store')
      expect(res.headers['content-type']).toMatch(/text\/plain/)
    }
    const dist = await mkdtemp(join(tmpdir(), 'dist-'))
    await writeFile(join(dist, 'index.html'), '<!doctype html><div id="root"></div>')
    const res = await request(createApp({ store: fakeStore(data), distDir: dist })).get('/assets/index-OLD.js')
    expect(res.status).toBe(404)
    expect(res.headers['cache-control']).toBe('no-store')
  })

  it('serves the fallback snapshots the scripts write, not the copies frozen into the build (B-27)', async () => {
    const dist = await mkdtemp(join(tmpdir(), 'dist-'))
    const live = await mkdtemp(join(tmpdir(), 'data-'))
    await mkdir(join(dist, 'data'))
    await writeFile(join(dist, 'index.html'), '<!doctype html><div id="root"></div>')
    await writeFile(join(dist, 'data', 'predictions.json'), '{"slateDate":"2026-11-01"}')
    await writeFile(join(dist, 'data', 'only-in-build.json'), '{"old":true}')
    await writeFile(join(live, 'predictions.json'), '{"slateDate":"2026-12-09"}')
    const app = createApp({ store: fakeStore(data), distDir: dist, dataDir: live })
    const res = await request(app).get('/data/predictions.json')
    expect(res.body.slateDate).toBe('2026-12-09')
    expect(res.headers['cache-control']).toBe('no-cache')
    // A file the scripts have not written (yet) still comes from the build.
    expect((await request(app).get('/data/only-in-build.json')).body.old).toBe(true)
    // A missing snapshot is a 404, never index.html parsed as JSON by the fallback loader.
    const missing = await request(app).get('/data/history/1999-01-01.json')
    expect(missing.status).toBe(404)
    expect(missing.text).not.toContain('id="root"')
    // Without dataDir the build's copy is served, as before.
    expect((await request(createApp({ store: fakeStore(data), distDir: dist })).get('/data/predictions.json')).body.slateDate).toBe('2026-11-01')
  })

  it('caches hashed assets for good, revalidates index.html, and 404s missing assets', async () => {
    const dist = await mkdtemp(join(tmpdir(), 'dist-'))
    await mkdir(join(dist, 'assets'))
    await writeFile(join(dist, 'index.html'), '<!doctype html><div id="root"></div>')
    await writeFile(join(dist, 'assets', 'index-abc123.js'), 'console.log(1)')
    await writeFile(join(dist, 'favicon.svg'), '<svg/>')
    const app = createApp({ store: fakeStore(data), distDir: dist })
    const asset = await request(app).get('/assets/index-abc123.js')
    expect(asset.headers['cache-control']).toBe('public, max-age=31536000, immutable')
    expect((await request(app).get('/favicon.svg')).headers['cache-control']).toBe('public, max-age=3600')
    const page = await request(app).get('/tracker')
    expect(page.headers['cache-control']).toBe('no-cache')
    const head = await request(app).head('/tracker') // uptime monitors use HEAD
    expect(head.status).toBe(200)
    expect(head.headers['cache-control']).toBe('no-cache')
    // A stale bundle name after a deploy must not get index.html served as JavaScript.
    const stale = await request(app).get('/assets/index-old999.js')
    expect(stale.status).toBe(404)
    expect(stale.text).not.toContain('id="root"')
  })

  it('GET /api/accumulators/history lists graded BetPredict accumulators and validates status', async () => {
    const withAcca = slate('2026-12-02', [{ key: 'football', name: 'Football', matches: [match({ id: 'a', home: 'A', away: 'B', tips: [] })] }])
    withAcca.accumulators = [{ id: 'acca-6', size: 1, status: 'built', combinedProb: 0.5, fairOdds: 2, legs: [{ sport: 'football', matchId: 'a', home: 'A', away: 'B', market: 'Match Result', pick: 'A to win', prob: 0.5 }] }]
    const app = createApp({ store: fakeStore({ '2026-12-02': withAcca }), log: silent })
    const res = await request(app).get('/api/accumulators/history')
    expect(res.status).toBe(200)
    expect(res.body).toEqual([expect.objectContaining({ date: '2026-12-02', size: 1, status: 'pending', pending: 1 })])
    expect((await request(app).get('/api/accumulators/history?status=won')).body).toEqual([])
    expect((await request(app).get('/api/accumulators/history?kind=mixed')).body).toEqual([])
    expect((await request(app).get('/api/accumulators/history?kind=combos')).body).toEqual([])
    expect((await request(app).get('/api/accumulators/history?kind=mixed&date=2026-12-01&batch=1')).status).toBe(200)
    for (const q of ['kind=weekly', 'kind=mixed&batch=1', 'kind=mixed&date=2026-12-01', 'kind=mixed&date=2026-12-01&batch=99', 'kind=mixed&date=2026-12-01&batch=1.5', 'date=2026-12-01&batch=1', 'kind=mixed&date=x&batch=1']) {
      expect((await request(app).get(`/api/accumulators/history?${q}`)).status, q).toBe(400)
    }
    const bad = await request(app).get('/api/accumulators/history?status=banker')
    expect(bad.status).toBe(400)
    expect(bad.body.type).toBe(problemType('invalid_status'))
  })
})

describe('FRESH-05 a refresh shows at once, without a restart', () => {
  it('serves the new slate and its results after the cache is cleared', async () => {
    const slates = { '2026-12-05': slate('2026-12-05') }
    const app = createApp({ store: fakeStore(slates), log: silent, cacheTtlMs: 60_000 })
    expect((await request(app).get('/api/slate')).body.slateDate).toBe('2026-12-05')
    // the refresher writes today's slate and settles the old one …
    slates['2026-12-07'] = slate('2026-12-07')
    slates['2026-12-05'] = slate('2026-12-05', [{ key: 'football', matches: [won] }])
    expect((await request(app).get('/api/slate')).body.slateDate).toBe('2026-12-05') // still cached
    app.locals.clearCache() // … and its onDone clears the cache
    expect((await request(app).get('/api/slate')).body.slateDate).toBe('2026-12-07')
    const dates = (await request(app).get('/api/dates')).body
    expect(dates.map((d) => d.date)).toEqual(['2026-12-07', '2026-12-05'])
    expect(dates[1]).toMatchObject({ won: 1 })
  })
})

describe('V-17 an unreachable store answers 503, not 500', () => {
  const failing = (err) => fakeStore(data, { listDates: vi.fn(async () => { throw err }) })
  /** @type {Array<[string, Error]>} */
  const cases = [
    ['the store client giving up', new Error('redis: unreachable')],
    ['a refused connection', Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:6379'), { code: 'ECONNREFUSED' })],
    // The library's own errors (iteration 201): a made-up `name` here hid that it sets none.
    ['a closed client', new ClientClosedError()],
    ['a client that lost its connection', new ClientOfflineError()],
    ['a command cut off', new SocketClosedUnexpectedlyError()],
    ['a slow connect', new ConnectionTimeoutError()],
    ['a Redis still reading its data after a start', new Error('LOADING Redis is loading the dataset in memory')],
    ['a client being shut', new DisconnectsClientError()],
  ]
  for (const [what, err] of cases) {
    it(`${what}: 503 service_unavailable with Retry-After, logged as request_failed`, async () => {
      const log = vi.fn()
      const res = await request(createApp({ store: failing(err), log })).get('/api/dates')
      expect(res.status).toBe(503)
      expect(res.body).toMatchObject({ type: problemType('service_unavailable') })
      expect(res.body.requestId).toBeTruthy()
      expect(res.headers['retry-after']).toBe('30')
      expect(res.headers['cache-control']).toBe('no-store')
      expect(log).toHaveBeenCalledWith('error', 'request_failed', expect.objectContaining({ path: '/api/dates', error: err.message }))
    })
  }

  it('a signed-in browser too: 503 from the data and the session check, while the service checks answer', async () => {
    const down = partial({ getSession: async () => { throw new ClientOfflineError() } })
    const app = createApp({ store: fakeStore(data, { ping: vi.fn(async () => { throw new ClientOfflineError() }) }), db: down, log: silent })
    const get = (/** @type {string} */ path) => request(app).get(path).set('Cookie', 'bp_session=some-session-token')
    const status = async (/** @type {string} */ path) => (await get(path)).status
    expect(await Promise.all(['/api/auth/session', '/api/slate', '/api/accumulators', '/api/live', '/api/health'].map(status))).toEqual([503, 503, 503, 200, 503])
    expect((await get('/api/health')).body).toMatchObject({ status: 'degraded', redis: false })
    expect((await get('/api/auth/session')).body.detail).toMatch(/database/)
  })

  it('a database that holds the connection but never answers does not keep a signed-in request waiting (iteration 204)', async () => {
    const auth = createAuth({ getDb: async () => partial({ getSession: () => new Promise(() => {}) }), accountTimeoutMs: 20 })
    /** @type {unknown} */
    const err = await new Promise((next) => { auth.attachUser(partial({ headers: { cookie: 'bp_session=some-session-token' } }), partial({}), next) })
    expect(storeUnavailable(err)).toBe(true)
  })

  it('any other error is still a 500 internal_error', async () => {
    const res = await request(createApp({ store: failing(new TypeError('x is undefined')), log: silent })).get('/api/dates')
    expect(res.status).toBe(500)
    expect(res.body).toMatchObject({ type: problemType('internal_error') })
  })
})
