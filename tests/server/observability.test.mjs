import { describe, it, expect, vi, afterEach } from 'vitest'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'
import { createMetrics, routeLabel, BUCKETS } from '../../server/metrics.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { loadServerConfig } from '../../server/config.mjs'
import { slate, match } from '../fixtures.mjs'

const TOKEN = 'x'.repeat(32)
const day = '2026-12-02'
const generatedAt = new Date(Date.now() - 600_000).toISOString()
const store = (over = {}) => ({
  listDates: vi.fn(async () => [day]),
  getSlate: vi.fn(async () => ({ ...slate(day, [{ key: 'football', name: 'Football', icon: '⚽', count: 1, matches: [match({ id: 'a' })] }]), generatedAt })),
  getSlates: vi.fn(async () => [{ ...slate(day, [{ key: 'football', name: 'Football', icon: '⚽', count: 1, matches: [match({ id: 'a' })] }]), generatedAt }]),
  ping: vi.fn(async () => true),
  ...over,
})

const apps = []
function make(opts = {}) {
  const metrics = createMetrics()
  const app = createApp({ store: store(), db: createDb(memoryKv(), { log: { warn: () => {} } }), log: () => {}, metrics, ...opts })
  apps.push(metrics)
  return app
}
afterEach(() => { while (apps.length) apps.pop().stop() })

describe('GET /api/live', () => {
  it('answers 200 even when Redis is down (liveness is not readiness)', async () => {
    const app = make({ store: store({ ping: vi.fn(async () => { throw new Error('down') }) }) })
    const live = await request(app).get('/api/live')
    expect(live.status).toBe(200)
    expect(live.body.status).toBe('ok')
    expect(live.headers['cache-control']).toBe('no-store')
    expect((await request(app).get('/api/health')).status).toBe(503)
  })
})

describe('GET /api/metrics', () => {
  it('does not exist without a token', async () => {
    expect((await request(make()).get('/api/metrics')).status).toBe(404)
  })

  it('needs the bearer token', async () => {
    const app = make({ metricsToken: TOKEN })
    expect((await request(app).get('/api/metrics')).status).toBe(401)
    expect((await request(app).get('/api/metrics').set('Authorization', `Bearer ${'y'.repeat(32)}`)).status).toBe(401)
    expect((await request(app).get('/api/metrics').set('Authorization', `Bearer ${TOKEN}x`)).status).toBe(401)
  })

  it('counts requests by route template, not raw path, and reports freshness', async () => {
    const autoUpdater = { status: () => ({ enabled: true, lastTick: { at: '2026-12-09T10:00:00.000Z', ran: true, exitCode: 2 } }) }
    const app = make({ metricsToken: TOKEN, autoUpdater })
    await request(app).get('/api/slate?date=2026-12-02')
    await request(app).get('/api/slate?date=2026-12-02')
    await request(app).get('/api/accumulators/abc123')
    await request(app).get('/api/nope')
    const res = await request(app).get('/api/metrics').set('Authorization', `Bearer ${TOKEN}`)
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toMatch(/^text\/plain/)
    const text = res.text
    expect(text).toContain('bp_http_requests_total{method="GET",route="/api/slate",status="200"} 2')
    expect(text).toContain('bp_http_requests_total{method="GET",route="/api/accumulators/*",status="401"} 1')
    expect(text).toContain('route="/api/other",status="404"')
    expect(text).not.toContain('abc123')
    expect(text).toMatch(/bp_http_request_duration_seconds_bucket\{method="GET",route="\/api\/slate",status="200",le="\+Inf"\} 2/)
    const age = Number(/^bp_slate_age_seconds (\S+)$/m.exec(text)[1])
    expect(age).toBeGreaterThan(590)
    expect(age).toBeLessThan(700)
    expect(text).toMatch(/^bp_store_up 1$/m)
    expect(text).toMatch(/^bp_auto_update_last_failed 1$/m)
    expect(text).toMatch(/^bp_auto_update_last_tick_timestamp_seconds 1796810400$/m)
    expect(text).toMatch(/^bp_process_resident_memory_bytes \d+$/m)
  })

  it('reports the store as down instead of failing the scrape', async () => {
    const app = make({ metricsToken: TOKEN, store: store({ listDates: vi.fn(async () => { throw new Error('down') }) }) })
    const res = await request(app).get('/api/metrics').set('Authorization', `Bearer ${TOKEN}`)
    expect(res.status).toBe(200)
    expect(res.text).toMatch(/^bp_store_up 0$/m)
  })
})

describe('access log', () => {
  it('logs one line per API request, without the query string, and skips health checks', async () => {
    const lines = []
    const app = make({ accessLog: true, log: (level, msg, extra) => lines.push({ level, msg, ...extra }) })
    await request(app).get('/api/slate?date=2026-12-02&secret=1')
    await request(app).get('/api/health')
    await request(app).get('/api/live')
    const reqs = lines.filter((l) => l.msg === 'request')
    expect(reqs).toHaveLength(1)
    expect(reqs[0]).toMatchObject({ level: 'info', method: 'GET', path: '/api/slate', route: '/api/slate', status: 200 })
    expect(reqs[0].requestId).toMatch(/^[0-9a-f-]{36}$/)
    expect(typeof reqs[0].ms).toBe('number')
    expect(JSON.stringify(reqs[0])).not.toContain('secret')
  })

  it('is off unless asked for', async () => {
    const lines = []
    const app = make({ log: (level, msg) => lines.push(msg) })
    await request(app).get('/api/slate')
    expect(lines).not.toContain('request')
  })
})

describe('metrics primitives', () => {
  it('fills cumulative buckets and escapes label values', () => {
    const m = createMetrics()
    m.observe('GET', '/a"b', 200, 0.03)
    m.observe('GET', '/a"b', 200, 20)
    const text = m.render([['bp_x', 'x', null], ['bp_y', 'y', 3]])
    m.stop()
    expect(text).toContain('route="/a\\"b"')
    expect(text).toContain(`le="${BUCKETS[2]}"} 0`)
    expect(text).toContain(`le="${BUCKETS[3]}"} 1`)
    expect(text).toContain('le="+Inf"} 2')
    expect(text).not.toContain('bp_x')
    expect(text).toContain('bp_y 3')
  })
  it('labels unrouted requests by area', () => {
    expect(routeLabel({ originalUrl: '/api/x' })).toBe('/api/other')
    expect(routeLabel({ originalUrl: '/assets/a.js' })).toBe('static')
    expect(routeLabel({ baseUrl: '/api/accumulators', route: { path: '/:id' } })).toBe('/api/accumulators/:id')
    expect(routeLabel({ baseUrl: '/api/accumulators', originalUrl: '/api/accumulators/x' })).toBe('/api/accumulators/*')
    expect(routeLabel({ baseUrl: '/api', originalUrl: '/api/x' })).toBe('/api/other')
  })
  it('the config refuses a short metrics token', () => {
    expect(loadServerConfig({ METRICS_TOKEN: 'short' }).errors[0]).toMatch(/METRICS_TOKEN/)
    expect(loadServerConfig({ METRICS_TOKEN: TOKEN }).config.metricsToken).toBe(TOKEN)
  })
})
