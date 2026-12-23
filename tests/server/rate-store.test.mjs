// B-29: rate limits were counted per process, so N API replicas allowed N times every limit
// (sign-in guesses included). A Redis-backed store shares the counts; if Redis fails, each
// process falls back to its own in-memory count rather than failing requests.
import { describe, it, expect, vi } from 'vitest'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'
import { loginLimitKey } from '../../server/auth.mjs'
import { redisRateStore, HIT_LUA, DECR_LUA } from '../../server/rate-store.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'

const dataStore = () => ({
  listDates: vi.fn(async () => []),
  getSlate: vi.fn(async () => null),
  getSlates: vi.fn(async () => []),
  ping: vi.fn(async () => true),
})

/** A stand-in for one Redis shared by several processes: the scripts as Redis runs them. */
function fakeRedis() {
  const kv = new Map() // key -> { n, expiresAt }
  const live = (k) => { const e = kv.get(k); if (e && e.expiresAt <= Date.now()) { kv.delete(k); return undefined } return e }
  const client = {
    calls: 0,
    async eval(script, { keys: [k], arguments: args }) {
      client.calls++
      if (script === HIT_LUA) {
        const e = live(k) ?? { n: 0, expiresAt: Infinity }
        e.n++
        if (e.expiresAt === Infinity) e.expiresAt = Date.now() + Number(args[0])
        kv.set(k, e)
        return [e.n, e.expiresAt - Date.now()]
      }
      if (script === DECR_LUA) { const e = live(k); if (e && e.n > 0) e.n--; return e ? e.n : 0 }
      throw new Error('unknown script')
    },
    async get(k) { const e = live(k); return e ? String(e.n) : null },
    async pTTL(k) { const e = live(k); return e ? e.expiresAt - Date.now() : -2 },
    async del(k) { return kv.delete(k) ? 1 : 0 },
  }
  return { client, kv }
}

const factory = (getClient, log = () => {}) => (name) => redisRateStore({ getClient, prefix: `rl:${name}:`, log })

describe('B-29 shared rate limits', () => {
  it('two API processes on one Redis share the general limit', async () => {
    const { client } = fakeRedis()
    const opts = { store: dataStore(), log: () => {}, rateLimitPerMin: 4, rateLimitStore: factory(async () => client) }
    const a = createApp(opts)
    const b = createApp(opts)
    const codes = []
    for (let i = 0; i < 6; i++) codes.push((await request(i % 2 ? b : a).get('/api/dates')).status)
    expect(codes).toEqual([200, 200, 200, 200, 429, 429])
  })

  it('two processes share the sign-in limit for one address and email', async () => {
    const { client } = fakeRedis()
    // One in-memory user database for both processes: without `db` the app opens the real Redis on
    // the default port, which CI does not run (the test hung there for 20 s).
    const db = createDb(memoryKv(), { log: { warn: () => {} } })
    const opts = { store: dataStore(), db, log: () => {}, loginLimitPerWindow: 2, rateLimitStore: factory(async () => client) }
    const apps = [createApp(opts), createApp(opts)]
    const codes = []
    for (let i = 0; i < 4; i++) {
      codes.push((await request(apps[i % 2]).post('/api/auth/login').set('X-Requested-With', 'BetPredict').send({ email: 'a@example.com', password: 'wrong-password' })).status)
    }
    expect(codes.slice(0, 2).every((c) => c !== 429)).toBe(true)
    expect(codes.slice(2)).toEqual([429, 429])
  })

  it('the sign-in limiter keeps neither the address nor the network in Redis (iteration 95)', async () => {
    for (const mfaKey of [null, Buffer.alloc(32, 7)]) {
      const { client, kv } = fakeRedis()
      const db = createDb(memoryKv(), { log: { warn: () => {} } })
      const app = createApp({ store: dataStore(), db, mfaKey, log: () => {}, loginLimitPerWindow: 2, rateLimitStore: factory(async () => client) })
      const login = async (/** @type {string} */ email) => (await request(app).post('/api/auth/login').set('X-Requested-With', 'BetPredict').send({ email, password: 'wrong-password' })).status
      // One address however it is typed, and another one counted on its own.
      expect([await login('Ann@Example.com'), await login(' ann@example.com '), await login('ann@example.com')]).toEqual([401, 401, 429])
      expect(await login('bob@example.com')).toBe(401)
      const keys = [...kv.keys()].filter((k) => k.startsWith('rl:login:'))
      expect(keys).toHaveLength(2)
      for (const k of keys) expect(k).toMatch(/^rl:login:[\w-]{43}$/)
      expect([...kv.keys()].join(' ')).not.toMatch(/example|ann|bob/i)
    }
  })
  it('the sign-in key depends on the network, the address and the secret', () => {
    const a = Buffer.alloc(32, 1)
    const keys = [loginLimitKey('1.1.1.1', 'a@b.co', null), loginLimitKey('1.1.1.2', 'a@b.co', null), loginLimitKey('1.1.1.1', 'c@b.co', null), loginLimitKey('1.1.1.1', 'a@b.co', a), loginLimitKey('1.1.1.1', 'a@b.co', Buffer.alloc(32, 2))]
    expect(new Set(keys).size).toBe(5)
    expect(loginLimitKey('1.1.1.1', ' A@b.co', a)).toBe(keys[3])
    expect(loginLimitKey('1.1.1.1', undefined, a)).toMatch(/^[\w-]{43}$/)
  })

  it('each limiter counts under its own prefix, with the window as the expiry', async () => {
    const { client, kv } = fakeRedis()
    const app = createApp({ store: dataStore(), log: () => {}, rateLimitStore: factory(async () => client) })
    await request(app).get('/api/dates')
    const keys = [...kv.keys()]
    expect(keys.some((k) => k.startsWith('rl:api:'))).toBe(true)
    const ttl = await client.pTTL(keys.find((k) => k.startsWith('rl:api:')))
    expect(ttl).toBeGreaterThan(55_000)
    expect(ttl).toBeLessThanOrEqual(60_000)
  })

  it('when Redis fails, requests are still limited per process and not failed; one warning', async () => {
    const warnings = []
    const log = (level, msg, meta) => { if (level === 'warn') warnings.push([msg, meta]) }
    const app = createApp({ store: dataStore(), log: () => {}, rateLimitPerMin: 2, rateLimitStore: factory(async () => { throw new Error('ECONNREFUSED') }, log) })
    const codes = []
    for (let i = 0; i < 4; i++) codes.push((await request(app).get('/api/dates')).status)
    expect(codes).toEqual([200, 200, 429, 429])
    expect(warnings).toHaveLength(1)
    expect(warnings[0][0]).toBe('rate_limit_store_fallback')
    expect(JSON.stringify(warnings)).not.toMatch(/a@example|password/)
  })

  it('without a store factory the limits stay in memory, as before', async () => {
    const app = createApp({ store: dataStore(), log: () => {}, rateLimitPerMin: 2 })
    const codes = []
    for (let i = 0; i < 3; i++) codes.push((await request(app).get('/api/dates')).status)
    expect(codes).toEqual([200, 200, 429])
  })
})

describe('B-29 redisRateStore', () => {
  const make = (client) => {
    const s = redisRateStore({ getClient: async () => client, prefix: 'rl:t:', log: () => {} })
    s.init({ windowMs: 60_000 })
    return s
  }

  it('counts hits with a reset time, decrements and resets', async () => {
    const { client, kv } = fakeRedis()
    const s = make(client)
    expect(s.localKeys).toBe(false)
    expect(s.prefix).toBe('rl:t:')
    const first = await s.increment('k')
    expect(first.totalHits).toBe(1)
    expect(first.resetTime.getTime()).toBeGreaterThan(Date.now() + 55_000)
    expect((await s.increment('k')).totalHits).toBe(2)
    await s.decrement('k')
    expect((await s.get('k')).totalHits).toBe(1)
    await s.resetKey('k')
    expect(await s.get('k')).toBeUndefined()
    expect(kv.size).toBe(0)
  })

  it('a decrement of a key that expired does not create one', async () => {
    const { client, kv } = fakeRedis()
    const s = make(client)
    await s.decrement('gone')
    expect(kv.size).toBe(0)
  })
})
