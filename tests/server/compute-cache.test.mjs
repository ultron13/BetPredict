// B-32: /api/stats, /api/accumulators/history and /api/dates computed their answer from the
// retained slates on every request (~0.5 s of CPU for /api/stats on live data), so one client
// inside the rate limit could saturate the API. The computed answers are now cached like the
// slates: same TTL, cleared by clearCache() when a refresh finishes.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import request from 'supertest'
import { slate, match } from '../fixtures.mjs'

vi.mock('../../scripts/lib/stats.mjs', async (importOriginal) => {
  const real = /** @type {typeof import('../../scripts/lib/stats.mjs')} */ (await importOriginal())
  return {
    ...real,
    computeStats: vi.fn(real.computeStats),
    accumulatorHistory: vi.fn(real.accumulatorHistory),
    summariseSlates: vi.fn(real.summariseSlates),
  }
})
const stats = await import('../../scripts/lib/stats.mjs')
const { createApp, CACHE_SWEEP_AT, CACHE_MAX } = await import('../../server/app.mjs')

const D = '2026-12-02'
const day = slate(D, [{ key: 'football', name: 'Football', icon: '⚽', count: 1, matches: [match({ id: 'a' })] }])
const store = () => ({
  listDates: vi.fn(async () => [D]),
  getSlate: vi.fn(async () => day),
  getSlates: vi.fn(async () => [day]),
  ping: vi.fn(async () => true),
})

beforeEach(() => vi.clearAllMocks())

describe('B-32 computed answers are cached with the slates', () => {
  it('/api/stats computes once per period within the TTL', async () => {
    const app = createApp({ store: store(), log: () => {} })
    const a = await request(app).get('/api/stats')
    const b = await request(app).get('/api/stats')
    expect(b.body).toEqual(a.body)
    expect(stats.computeStats).toHaveBeenCalledTimes(1)
    await request(app).get('/api/stats?days=7')
    await request(app).get('/api/stats?days=7')
    expect(stats.computeStats).toHaveBeenCalledTimes(2)
  })

  it('/api/accumulators/history computes once per status filter', async () => {
    const app = createApp({ store: store(), log: () => {} })
    await request(app).get('/api/accumulators/history')
    await request(app).get('/api/accumulators/history')
    await request(app).get('/api/accumulators/history?status=won')
    await request(app).get('/api/accumulators/history?status=won')
    expect(stats.accumulatorHistory).toHaveBeenCalledTimes(2)
  })

  it('/api/dates computes once', async () => {
    const app = createApp({ store: store(), log: () => {} })
    await request(app).get('/api/dates')
    await request(app).get('/api/dates')
    expect(stats.summariseSlates).toHaveBeenCalledTimes(1)
  })

  it('a finished refresh (clearCache) makes the next request recompute', async () => {
    const app = createApp({ store: store(), log: () => {} })
    await request(app).get('/api/stats')
    app.locals.clearCache()
    await request(app).get('/api/stats')
    expect(stats.computeStats).toHaveBeenCalledTimes(2)
  })

  it('concurrent requests on an empty cache share one computation', async () => {
    // A slow store keeps all eight requests in flight before the first answer is cached.
    const slow = { ...store(), getSlates: vi.fn(() => new Promise((r) => setTimeout(() => r([day]), 50))) }
    const app = createApp({ store: slow, log: () => {} })
    await Promise.all(Array.from({ length: 8 }, () => request(app).get('/api/stats')))
    expect(slow.getSlates).toHaveBeenCalledTimes(1)
    expect(stats.computeStats).toHaveBeenCalledTimes(1)
  })

  it('a failed computation is not cached', async () => {
    let fail = true
    const s = { ...store(), getSlates: vi.fn(async () => { if (fail) throw new Error('redis down'); return [day] }) }
    const app = createApp({ store: s, log: () => {} })
    expect((await request(app).get('/api/stats')).status).toBe(500)
    fail = false
    expect((await request(app).get('/api/stats')).status).toBe(200)
  })

  it('recomputes after the TTL', async () => {
    const app = createApp({ store: store(), log: () => {}, cacheTtlMs: 0 })
    await request(app).get('/api/stats')
    await request(app).get('/api/stats')
    expect(stats.computeStats).toHaveBeenCalledTimes(2)
  })
})

// B-38: a slate entry was kept for every date ever asked for, including dates with no slate.
describe('B-38 the in-process cache is bounded', () => {
  const dates = (n, from = 0) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2020, 0, 1) + (from + i) * 86_400_000).toISOString().slice(0, 10))

  it('drops expired entries once it passes the sweep size', async () => {
    const app = createApp({ store: store(), log: () => {}, cacheTtlMs: 1, rateLimitPerMin: 100_000 })
    for (const d of dates(CACHE_SWEEP_AT + 50)) await request(app).get(`/api/slate?date=${d}`)
    expect(app.locals.cacheSize()).toBeGreaterThan(0)
    expect(app.locals.cacheSize()).toBeLessThanOrEqual(CACHE_SWEEP_AT + 1)
  })

  it('never holds more than the cap while entries are fresh, and still serves', async () => {
    const app = createApp({ store: store(), log: () => {}, cacheTtlMs: 60_000, rateLimitPerMin: 100_000 })
    for (const d of dates(CACHE_MAX + 40)) await request(app).get(`/api/slate?date=${d}`)
    expect(app.locals.cacheSize()).toBeGreaterThanOrEqual(CACHE_MAX - 1)
    expect(app.locals.cacheSize()).toBeLessThanOrEqual(CACHE_MAX)
    const r = await request(app).get(`/api/slate?date=${D}`)
    expect(r.status).toBe(200)
  })
})
