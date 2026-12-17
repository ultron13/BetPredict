// B-30: the refresh lock against a real Redis. Runs only with REDIS_TEST_URL set to a
// separate, disposable database (its lock key is deleted), e.g.
//   REDIS_TEST_URL=redis://127.0.0.1:6379/15 npx vitest run tests/scripts/store-redis.integration.test.mjs
// Database 0 is refused.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'

const URL = process.env.REDIS_TEST_URL
const dbIndex = URL ? Number(new globalThis.URL(URL).pathname.slice(1) || 0) : 0

describe.skipIf(!URL)('B-30 refresh lock over real Redis', () => {
  let store
  let c
  beforeAll(async () => {
    if (!(dbIndex >= 1)) throw new Error('REDIS_TEST_URL must select a database other than 0')
    process.env.REDIS_URL = URL
    store = await import('../../scripts/lib/store.mjs')
    c = await store.getClient()
  })
  afterAll(async () => { await c.del('lock:refresh'); await store.close() })
  beforeEach(async () => { await c.del('lock:refresh') })

  it('only the holder releases it, and the lock carries its expiry', async () => {
    expect(await store.acquireLock('refresh', 'a', 60_000)).toBe(true)
    expect(await c.pTTL('lock:refresh')).toBeGreaterThan(59_000)
    expect(await store.acquireLock('refresh', 'b', 60_000)).toBe(false)
    expect(await store.releaseLock('refresh', 'b')).toBe(false)
    expect(await store.releaseLock('refresh', 'a')).toBe(true)
    expect(await c.exists('lock:refresh')).toBe(0)
  })

  it('a lock that expires and is re-taken while the holder releases it is never deleted', async () => {
    expect(await store.acquireLock('refresh', 'a', 60_000)).toBe(true)
    // After the first command the release sends, a's lock expires and b takes it.
    let raced = false
    for (const m of ['get', 'eval']) {
      const orig = c[m].bind(c)
      c[m] = async (...args) => {
        const v = await orig(...args)
        if (!raced) { raced = true; delete c.get; delete c.eval; await c.del('lock:refresh'); await store.acquireLock('refresh', 'b', 60_000) }
        return v
      }
    }
    try {
      await store.releaseLock('refresh', 'a')
    } finally {
      delete c.get
      delete c.eval
    }
    expect(raced).toBe(true)
    expect(await c.get('lock:refresh')).toBe('b')
  })

  it('a lock that simply expired is not released, and reports false', async () => {
    expect(await store.acquireLock('refresh', 'a', 50)).toBe(true)
    await new Promise((r) => setTimeout(r, 120))
    expect(await store.releaseLock('refresh', 'a')).toBe(false)
  })
})

describe.skipIf(!URL)('B-14 replaceSlate over real Redis keeps the expiry', () => {
  let store
  let c
  const key = 'slate:2000-01-01'
  beforeAll(async () => {
    if (!(dbIndex >= 1)) throw new Error('REDIS_TEST_URL must select a database other than 0')
    process.env.REDIS_URL = URL
    store = await import('../../scripts/lib/store.mjs')
    c = await store.getClient()
  })
  afterAll(async () => { await c.del(key); await store.close() })

  it('KEEPTTL keeps the remaining lifetime; XX refuses a missing key', async () => {
    await c.set(key, '{}', { EX: 1000 })
    expect(await store.replaceSlate('2000-01-01', { slateDate: '2000-01-01', n: 2 })).toBe(true)
    const ttl = await c.ttl(key)
    expect(ttl).toBeGreaterThan(990)
    expect(ttl).toBeLessThanOrEqual(1000)
    expect(JSON.parse(await c.get(key))).toEqual({ slateDate: '2000-01-01', n: 2 })
    await c.del(key)
    expect(await store.replaceSlate('2000-01-01', { slateDate: '2000-01-01' })).toBe(false)
    expect(await c.exists(key)).toBe(0)
  })
})
