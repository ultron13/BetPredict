import { describe, it, expect, vi } from 'vitest'
import request from 'supertest'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp, parseDateParam, withTimeout } from '../../server/app.mjs'
import { slate, match } from '../fixtures.mjs'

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
  '2026-12-02': slate('2026-12-02', [{ key: 'football', name: 'Football', icon: '⚽', count: 2, matches: [won, match({ id: 'p' })] }]),
  '2026-12-01': slate('2026-12-01'),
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
    expect((await request(app).get('/api/slate?date=2026-11-01')).body).toEqual({ error: 'not_found', date: '2026-11-01' })
    const bad = await request(app).get('/api/slate?date=../../etc')
    expect(bad.status).toBe(400)
    expect(bad.body.error).toBe('invalid_date')
    expect((await request(app).get('/api/slate?date=a&date=b')).status).toBe(400)
  })

  it('404s when no slates exist', async () => {
    const app = createApp({ store: fakeStore({}) })
    expect((await request(app).get('/api/slate')).body).toEqual({ error: 'no_slates' })
    expect((await request(app).get('/api/sports')).status).toBe(404)
  })

  it('GET /api/dates returns the index newest first, with void/pending', async () => {
    const res = await request(createApp({ store: fakeStore(data) })).get('/api/dates')
    expect(res.body.map((d) => d.date)).toEqual(['2026-12-02', '2026-12-01'])
    expect(res.body[0]).toEqual({ date: '2026-12-02', total: 2, settled: 1, won: 1, lost: 0, void: 0, pending: 1 })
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
    expect(res.body).toEqual({ error: 'internal_error' })
    expect(log).toHaveBeenCalledWith('error', 'request_failed', expect.objectContaining({ path: '/api/stats', error: 'ECONNREFUSED' }))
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
    expect(res.body).toEqual({ error: 'not_found' })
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

  it('serves the SPA with a history fallback when dist exists', async () => {
    const dist = await mkdtemp(join(tmpdir(), 'dist-'))
    await writeFile(join(dist, 'index.html'), '<!doctype html><div id="root"></div>')
    await writeFile(join(dist, 'app.js'), 'console.log(1)')
    const app = createApp({ store: fakeStore(data), distDir: dist })
    expect((await request(app).get('/app.js')).text).toContain('console.log')
    const deep = await request(app).get('/predictions?sport=football')
    expect(deep.status).toBe(200)
    expect(deep.text).toContain('id="root"')
    expect((await request(app).post('/predictions')).status).toBe(404)
    expect((await request(createApp({ store: fakeStore(data), distDir: join(dist, 'missing') })).get('/x')).status).toBe(404)
  })
})
