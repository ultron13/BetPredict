// V-12: dump and restore against a real Redis. Runs only with REDIS_TEST_URL, e.g.
//   REDIS_TEST_URL=redis://127.0.0.1:6379/15 npx vitest run tests/scripts/redis-dump-redis.integration.test.mjs
// Uses its own key prefix and never flushes, so it can run beside the other integration files.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createClient } from 'redis'
import { dumpRedis, restoreRedis } from '../../scripts/redis-dump.mjs'

const URL = process.env.REDIS_TEST_URL
const P = `dumptest:${process.pid}:`

describe.skipIf(!URL)('V-12 redis-dump over real Redis', () => {
  let c
  const clean = async () => { for await (const k of c.scanIterator({ MATCH: `${P}*` })) for (const key of Array.isArray(k) ? k : [k]) await c.del(key) }
  beforeAll(async () => {
    c = await createClient({ url: URL }).connect()
    if (!(Number(new globalThis.URL(URL).pathname.slice(1)) >= 1)) throw new Error('REDIS_TEST_URL must select a database other than 0')
    await clean()
  })
  afterAll(async () => { await clean(); await c.quit() })

  it('round-trips strings, sorted sets, hashes, sets, lists and TTLs', async () => {
    await c.set(`${P}s`, '{"a":1}', { PX: 600_000 })
    await c.zAdd(`${P}z`, [{ value: 'b', score: 2 }, { value: 'a', score: 1.5 }])
    await c.hSet(`${P}h`, { x: '1', y: '2' })
    await c.sAdd(`${P}set`, ['m', 'n'])
    await c.rPush(`${P}l`, ['1', '2', '1'])
    const before = await dumpRedis(c, { match: `${P}*` })
    expect(before).toHaveLength(5)

    for (const r of before) await c.del(r.k)
    // Other tests share this database, so replace=true: only the dumped keys are written.
    await restoreRedis(c, before, { replace: true })
    const after = await dumpRedis(c, { match: `${P}*` })
    const norm = (rs) => rs.map((r) => ({ ...r, ttl: r.ttl > 0 ? 'set' : r.ttl, v: r.t === 'set' ? [...r.v].sort() : r.v })).sort((a, b) => a.k.localeCompare(b.k))
    expect(norm(after)).toEqual(norm(before))
    const ttl = await c.pTTL(`${P}s`)
    expect(ttl).toBeGreaterThan(590_000)
    expect(ttl).toBeLessThanOrEqual(600_000)
  })
})
