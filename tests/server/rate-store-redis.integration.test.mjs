// B-29: the rate-limit store's scripts against a real Redis, with two clients standing in for
// two API processes. Runs only with REDIS_TEST_URL set to a separate database (its rl:test:*
// keys are deleted), e.g.
//   REDIS_TEST_URL=redis://127.0.0.1:6379/15 npx vitest run tests/server/rate-store-redis.integration.test.mjs
// Database 0 is refused.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { createClient } from 'redis'
import { redisRateStore } from '../../server/rate-store.mjs'

const URL = process.env.REDIS_TEST_URL
const dbIndex = URL ? Number(new globalThis.URL(URL).pathname.slice(1) || 0) : 0

describe.skipIf(!URL)('B-29 rate-limit store over real Redis, two processes', () => {
  const clients = []
  const cleanup = async () => { const keys = await clients[0].keys('rl:test:*'); if (keys.length) await clients[0].del(keys) }
  const store = (c, windowMs = 60_000) => {
    const s = redisRateStore({ getClient: async () => c, prefix: 'rl:test:', log: () => {} })
    s.init({ windowMs })
    return s
  }
  beforeAll(async () => {
    if (!(dbIndex >= 1)) throw new Error('REDIS_TEST_URL must select a database other than 0')
    for (let i = 0; i < 2; i++) clients.push(await createClient({ url: URL }).connect())
  })
  afterAll(async () => { await cleanup(); for (const c of clients) await c.quit() })
  beforeEach(cleanup)

  it('hits from two processes add up in one counter that expires with the window', async () => {
    const [a, b] = [store(clients[0]), store(clients[1])]
    expect((await a.increment('ip')).totalHits).toBe(1)
    expect((await b.increment('ip')).totalHits).toBe(2)
    const third = await a.increment('ip')
    expect(third.totalHits).toBe(3)
    expect(third.resetTime.getTime() - Date.now()).toBeGreaterThan(55_000)
    const ttl = await clients[0].pTTL('rl:test:ip')
    expect(ttl).toBeGreaterThan(55_000)
    expect(ttl).toBeLessThanOrEqual(60_000)
    expect(await b.get('ip')).toMatchObject({ totalHits: 3 })
  })

  it('later hits do not extend the window', async () => {
    const a = store(clients[0], 1000)
    await a.increment('ip')
    await new Promise((r) => setTimeout(r, 300))
    await a.increment('ip')
    expect(await clients[0].pTTL('rl:test:ip')).toBeLessThanOrEqual(700)
  })

  it('the counter resets after the window', async () => {
    const a = store(clients[0], 100)
    await a.increment('ip')
    await a.increment('ip')
    await new Promise((r) => setTimeout(r, 200))
    expect((await a.increment('ip')).totalHits).toBe(1)
  })

  it('decrement takes one hit back and never creates a key or goes below zero', async () => {
    const a = store(clients[0])
    await a.decrement('none')
    expect(await clients[0].exists('rl:test:none')).toBe(0)
    await a.increment('ip')
    await a.decrement('ip')
    await a.decrement('ip')
    expect(await clients[0].get('rl:test:ip')).toBe('0')
    await a.resetKey('ip')
    expect(await a.get('ip')).toBeUndefined()
  })
})
