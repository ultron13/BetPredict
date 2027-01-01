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

describe.skipIf(!URL)('the record of posted accumulators over real Redis (iteration 195)', () => {
  it('two runs adding at once leave one chain, and a file comes back exactly', async () => {
    process.env.REDIS_URL = URL
    const store = await import('../../scripts/lib/store.mjs')
    const { recordPosted, fingerprint } = await import('../../scripts/lib/posted-record.mjs')
    const c = await store.getClient()
    if (await c.exists(store.POSTED_LOG)) throw new Error('this database already holds a record; use an empty one')
    const day = (/** @type {string} */ home) => ({ slateDate: '2026-12-05', accumulatorsMeta: {}, accumulators: [{ status: 'built', size: 2, ticket: 1, legs: [{ home, away: 'B', market: 'Match Result', pick: 'Draw' }] }] })
    await Promise.all(['Atlético', 'Porto', 'Celta'].map((h) => recordPosted(store, day(h))))
    const log = await store.listPosted()
    expect(log.map((e) => e.n)).toEqual(log.map((_, i) => i + 1))
    expect(log.length).toBe(3)
    for (const [i, e] of log.entries()) {
      expect(e.previous).toBe(log[i - 1]?.hash ?? null)
      expect(fingerprint(await store.getPostedFile(e.hash) ?? '')).toBe(e.hash)
      expect(await c.ttl(store.POSTED_FILE(e.hash))).toBeGreaterThan(0)
      expect(await store.getPosted(e.hash)).toEqual(e)
    }
    // Entries from before the index: the first look-up fills it. An entry added between two pages moves nothing.
    await c.del(store.POSTED_INDEX)
    expect(await store.getPosted('0'.repeat(64))).toBeNull()
    expect(await c.hLen(store.POSTED_INDEX)).toBe(3)
    await c.zAdd(store.POSTED_LOG, Array.from({ length: 600 }, (_, i) => ({ score: i + 4, value: JSON.stringify({ ...log[0], n: i + 4, hash: `x${i}` }) })))
    expect((await store.listPosted()).map((e) => e.n)).toEqual(Array.from({ length: 603 }, (_, i) => i + 1))
    expect((await store.listPosted('2030-01-01')).map((e) => e.n)).toEqual(Array.from({ length: store.POSTED_PAGE }, (_, i) => i + 604 - store.POSTED_PAGE))
    await c.del([store.POSTED_LOG, store.POSTED_INDEX, ...log.map((e) => store.POSTED_FILE(e.hash))])
    await store.close()
  })
})
