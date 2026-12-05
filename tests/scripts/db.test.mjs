// B1: persistence layer contract (TEST.md DB-01..08). The same contract runs against the
// in-memory double and against the Redis adapter over a fake node-redis client (which is
// itself backed by the double), so both adapters honour one behaviour.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createDb, memoryKv, redisKv, SETTINGS, MAX_MESSAGES, SESSION_TTL_SECONDS, hashToken } from '../../scripts/lib/db.mjs'
import { migrate, MIGRATIONS } from '../../scripts/migrate.mjs'

/** A minimal node-redis v4 lookalike over the in-memory kv, to exercise redisKv's mapping. */
function fakeRedisClient() {
  const m = memoryKv()
  return {
    get: (k) => m.get(k),
    set: async (k, v, o = {}) => (o.NX ? ((await m.setNX(k, v, { ttlSec: o.EX })) ? 'OK' : null) : (await m.set(k, v, { ttlSec: o.EX }), 'OK')),
    del: (k) => m.del(k),
    zAdd: (k, [{ score, value }]) => m.zAdd(k, score, value),
    zRem: (k, v) => m.zRem(k, v),
    zRange: (k, a, b, o) => { if (!o?.REV) throw new Error('only REV is used'); return m.zRangeRev(k, a, b) },
    zCard: (k) => m.zCard(k),
  }
}

const ADAPTERS = [['memory', () => memoryKv()], ['redis adapter', () => redisKv(fakeRedisClient())]]

describe.each(ADAPTERS)('db over %s', (_name, makeKv) => {
  let kv
  let db
  const warn = vi.fn()
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-05T10:00:00Z'))
    kv = makeKv()
    warn.mockClear()
    db = createDb(kv, { log: { warn } })
  })
  afterEach(() => vi.useRealTimers())

  describe('DB-01 users', () => {
    it('creates, reads, updates and deletes; email is unique ignoring case', async () => {
      const u = await db.createUser({ email: 'Ann@Example.com', passwordHash: 'h1' })
      expect(u).toMatchObject({ email: 'ann@example.com', role: 'user', createdAt: '2026-12-05T10:00:00.000Z' })
      expect(u.id).toMatch(/^[0-9a-f-]{36}$/)
      expect(await db.getUser(u.id)).toEqual(u)
      expect(await db.getUserByEmail('  ANN@example.COM ')).toEqual(u)
      await expect(db.createUser({ email: 'ann@EXAMPLE.com', passwordHash: 'h2' })).rejects.toMatchObject({ code: 'email_taken' })

      const v = await db.updateUser(u.id, { role: 'admin', email: 'ann2@example.com' })
      expect(v).toMatchObject({ role: 'admin', email: 'ann2@example.com' })
      expect(await db.getUserByEmail('ann@example.com')).toBeNull() // the old address is released
      expect(await db.createUser({ email: 'ann@example.com', passwordHash: 'h3' })).toMatchObject({ email: 'ann@example.com' })
      const other = await db.getUserByEmail('ann@example.com')
      await expect(db.updateUser(u.id, { email: 'ANN@example.com' })).rejects.toMatchObject({ code: 'email_taken' })
      expect(await db.getUserByEmail('ann@example.com')).toEqual(other) // a refused change keeps both users intact
      expect(await db.getUserByEmail('ann2@example.com')).toMatchObject({ id: u.id })
      expect(await db.updateUser('nope', { role: 'admin' })).toBeNull()

      expect((await db.listUsers()).map((x) => x.email)).toEqual(['ann@example.com', 'ann2@example.com'])
      expect(await db.deleteUser(u.id)).toBe(true)
      expect(await db.getUser(u.id)).toBeNull()
      expect(await db.getUserByEmail('ann2@example.com')).toBeNull()
      expect(await db.deleteUser(u.id)).toBe(false)
    })
    it('validates email, role and password hash', async () => {
      await expect(db.createUser({ email: 'not-an-email', passwordHash: 'h' })).rejects.toMatchObject({ code: 'invalid' })
      await expect(db.createUser({ email: 'a@b.co', passwordHash: '' })).rejects.toMatchObject({ code: 'invalid' })
      await expect(db.createUser({ email: 'a@b.co', passwordHash: 'h', role: 'root' })).rejects.toMatchObject({ code: 'invalid' })
      const u = await db.createUser({ email: 'a@b.co', passwordHash: 'h' })
      await expect(db.updateUser(u.id, { role: 'root' })).rejects.toMatchObject({ code: 'invalid' })
      await expect(db.updateUser(u.id, { id: 'other' })).rejects.toMatchObject({ code: 'invalid' }) // ids never change
      await expect(db.updateUser(u.id, { passwordHash: '' })).rejects.toMatchObject({ code: 'invalid' })
      await expect(db.updateUser(u.id, { email: 'bad' })).rejects.toMatchObject({ code: 'invalid' })
      expect(await db.updateUser(u.id, { passwordHash: 'h2', email: 'A@B.co' })).toMatchObject({ passwordHash: 'h2', email: 'a@b.co' }) // same address: no re-index
      expect(await db.getUser('')).toBeNull()
    })
  })

  describe('DB-02 sessions', () => {
    it('creates with a TTL, looks up, revokes; expired sessions are null; tokens are stored hashed', async () => {
      const u = await db.createUser({ email: 'a@b.co', passwordHash: 'h' })
      const s = await db.createSession(u.id, { ttlSec: 60 })
      expect(s.token).toMatch(/^[A-Za-z0-9_-]{43}$/) // 32 random bytes, base64url
      expect(s.expiresAt).toBe('2026-12-05T10:01:00.000Z')
      expect(await db.getSession(s.token)).toMatchObject({ userId: u.id })
      expect(await kv.get(`session:${s.token}`)).toBeNull() // never stored in the clear
      expect(await kv.get(`session:${hashToken(s.token)}`)).not.toBeNull()

      vi.setSystemTime(new Date('2026-12-05T10:01:01Z'))
      expect(await db.getSession(s.token)).toBeNull()

      const t = await db.createSession(u.id)
      expect(Date.parse(t.expiresAt) - Date.now()).toBe(SESSION_TTL_SECONDS * 1000)
      expect(await db.revokeSession(t.token)).toBe(true)
      expect(await db.getSession(t.token)).toBeNull()
      expect(await db.getSession('')).toBeNull()
      expect(await db.revokeSession('')).toBe(false)
      expect(await db.revokeSession('never-issued')).toBe(false)
      expect(await db.getSession(undefined)).toBeNull()
    })
    it('revokes every session of a user, and deleting the user ends them', async () => {
      const u = await db.createUser({ email: 'a@b.co', passwordHash: 'h' })
      const a = await db.createSession(u.id)
      const b = await db.createSession(u.id)
      expect(await db.revokeUserSessions(u.id)).toBe(2)
      expect(await db.getSession(a.token)).toBeNull()
      expect(await db.getSession(b.token)).toBeNull()
      const c = await db.createSession(u.id)
      await db.deleteUser(u.id)
      expect(await db.getSession(c.token)).toBeNull()
      await expect(db.createSession('ghost')).rejects.toMatchObject({ code: 'not_found' })
    })
  })

  describe('DB-03 saved accumulators', () => {
    const slip = { name: 'Saturday', stake: 50, currency: 'R', legs: [{ date: '2026-12-05', sport: 'football', matchId: 'm', home: 'A', away: 'B', market: 'Match Result', pick: 'A to win', odds: 2, oddsKind: 'bookmaker', prob: 0.5 }] }
    it('are owner-scoped: list returns only the owner\'s; get across owners is null', async () => {
      const ann = await db.createUser({ email: 'ann@x.io', passwordHash: 'h' })
      const bob = await db.createUser({ email: 'bob@x.io', passwordHash: 'h' })
      const a1 = await db.saveAccumulator(ann.id, slip)
      vi.advanceTimersByTime(1000)
      const a2 = await db.saveAccumulator(ann.id, { ...slip, name: 'Sunday', placedAt: '2026-12-05T10:00:00.000Z' })
      const b1 = await db.saveAccumulator(bob.id, slip)
      expect(a1).toMatchObject({ ownerId: ann.id, name: 'Saturday', stake: 50, currency: 'R', placedAt: null })
      expect(a1.legs[0].key).toBe('2026-12-05|football|m|Match Result|A to win') // sanitised like a browser slip
      expect((await db.listAccumulators(ann.id)).map((a) => a.id)).toEqual([a2.id, a1.id]) // newest first
      expect((await db.listAccumulators(bob.id)).map((a) => a.id)).toEqual([b1.id])
      expect(await db.getAccumulator(bob.id, a1.id)).toBeNull()
      expect(await db.getAccumulator(ann.id, a1.id)).toEqual(a1)
      expect(await db.updateAccumulator(bob.id, a1.id, { name: 'stolen' })).toBeNull()
      expect(await db.deleteAccumulator(bob.id, a1.id)).toBe(false)
      const up = await db.updateAccumulator(ann.id, a1.id, { name: 'Sat 2', legs: [], ownerId: bob.id, id: 'x' })
      expect(up).toMatchObject({ id: a1.id, ownerId: ann.id, name: 'Sat 2', legs: [] }) // owner and id cannot be changed
      expect(await db.deleteAccumulator(ann.id, a1.id)).toBe(true)
      expect((await db.listAccumulators(ann.id)).map((a) => a.id)).toEqual([a2.id])
      await db.deleteUser(ann.id)
      expect(await db.getAccumulator(ann.id, a2.id)).toBeNull() // the user's data goes with the user
    })
    it('bounds names and refuses a missing owner', async () => {
      const u = await db.createUser({ email: 'a@b.co', passwordHash: 'h' })
      expect((await db.saveAccumulator(u.id, { ...slip, name: 'x'.repeat(500) })).name).toHaveLength(60)
      expect((await db.saveAccumulator(u.id, { legs: [] })).name).toBe('')
      await expect(db.saveAccumulator('ghost', slip)).rejects.toMatchObject({ code: 'not_found' })
    })
  })

  describe('DB-04 conversations', () => {
    it('append in order, cap stored messages, and keep the slip as state', async () => {
      const u = await db.createUser({ email: 'a@b.co', passwordHash: 'h' })
      const c = await db.createConversation(u.id)
      expect(c).toMatchObject({ ownerId: u.id, messages: [], slip: null })
      await db.appendMessages(u.id, c.id, [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }])
      await db.appendMessages(u.id, c.id, [{ role: 'user', content: 'build' }], { slip: { legs: [], stake: 10 } })
      const got = await db.getConversation(u.id, c.id)
      expect(got.messages.map((m) => m.content)).toEqual(['hi', 'hello', 'build'])
      expect(got.slip).toMatchObject({ stake: 10 })
      const many = Array.from({ length: MAX_MESSAGES + 5 }, (_, i) => ({ role: 'user', content: `m${i}` }))
      const capped = await db.appendMessages(u.id, c.id, many)
      expect(capped.messages).toHaveLength(MAX_MESSAGES)
      expect(capped.messages.at(-1).content).toBe(`m${MAX_MESSAGES + 4}`) // the oldest are dropped
      await expect(db.appendMessages(u.id, c.id, [{ role: 'system', content: 'x' }])).rejects.toMatchObject({ code: 'invalid' })
      await expect(db.appendMessages(u.id, c.id, [{ role: 'user', content: 5 }])).rejects.toMatchObject({ code: 'invalid' })
      const other = await db.createUser({ email: 'o@b.co', passwordHash: 'h' })
      expect(await db.getConversation(other.id, c.id)).toBeNull()
      expect(await db.appendMessages(other.id, c.id, [{ role: 'user', content: 'x' }])).toBeNull()
      expect((await db.listConversations(u.id)).map((x) => x.id)).toEqual([c.id])
      expect(await db.deleteConversation(other.id, c.id)).toBe(false)
      expect((await db.appendMessages(u.id, c.id, [], { slip: null })).slip).toBeNull()
      await expect(db.createConversation('ghost')).rejects.toMatchObject({ code: 'not_found' })
      expect(await db.deleteConversation(u.id, c.id)).toBe(true)
      expect(await db.getConversation(u.id, c.id)).toBeNull()
    })
    it('carry a title, renamed owner-only without reordering the list', async () => {
      const u = await db.createUser({ email: 'a@b.co', passwordHash: 'h' })
      const a = await db.createConversation(u.id, { title: '  First\n question ' })
      expect(a.title).toBe('First question')
      const b = await db.createConversation(u.id)
      expect(b.title).toBe('')
      await db.appendMessages(u.id, b.id, [{ role: 'user', content: 'later' }])
      const order = (await db.listConversations(u.id)).map((x) => x.id)
      expect((await db.renameConversation(u.id, a.id, 'x'.repeat(100))).title).toHaveLength(80)
      expect((await db.listConversations(u.id)).map((x) => x.id)).toEqual(order)
      await expect(db.renameConversation(u.id, a.id, ' \t ')).rejects.toMatchObject({ code: 'invalid' })
      const other = await db.createUser({ email: 'o@b.co', passwordHash: 'h' })
      expect(await db.renameConversation(other.id, a.id, 'mine')).toBeNull()
    })
  })

  describe('DB-05 jobs', () => {
    it('create, update status, list the latest N, keep failures', async () => {
      const j = await db.createJob('fetch', { date: '2026-12-05' })
      expect(j).toMatchObject({ type: 'fetch', status: 'running', meta: { date: '2026-12-05' }, finishedAt: null, error: null })
      vi.advanceTimersByTime(5000)
      const done = await db.finishJob(j.id, { status: 'error', error: 'HTTP 500', meta: { count: 0 } })
      expect(done).toMatchObject({ status: 'error', error: 'HTTP 500', durationMs: 5000, meta: { date: '2026-12-05', count: 0 } })
      for (let i = 0; i < 6; i++) { vi.advanceTimersByTime(1000); await db.finishJob((await db.createJob('settle')).id, { status: 'ok' }) }
      expect((await db.listJobs(3)).map((x) => x.type)).toEqual(['settle', 'settle', 'settle'])
      expect((await db.listJobs(3, { failures: true })).map((x) => x.id)).toEqual([j.id])
      await expect(db.finishJob(j.id, { status: 'weird' })).rejects.toMatchObject({ code: 'invalid' })
      await expect(db.createJob('')).rejects.toMatchObject({ code: 'invalid' })
      expect(await db.finishJob('nope', { status: 'ok' })).toBeNull()
    })
    it('trims old successes but keeps failures', async () => {
      const small = createDb(kv, { log: { warn }, jobKeep: 3 })
      const bad = await small.createJob('fetch')
      await small.finishJob(bad.id, { status: 'error', error: 'x' })
      for (let i = 0; i < 5; i++) { vi.advanceTimersByTime(1000); await small.createJob('settle') }
      expect(await small.listJobs(10)).toHaveLength(3)
      expect(await small.getJob(bad.id)).toMatchObject({ status: 'error' })
      expect((await small.listJobs(10, { failures: true })).map((x) => x.id)).toEqual([bad.id])
    })
    it('caps the failure index too, dropping the oldest failures no longer listed as recent', async () => {
      const small = createDb(kv, { log: { warn }, jobKeep: 2, failureKeep: 2 })
      const ids = []
      for (let i = 0; i < 4; i++) {
        vi.advanceTimersByTime(1000)
        const j = await small.createJob('fetch')
        await small.finishJob(j.id, { status: 'error', error: `e${i}` })
        ids.push(j.id)
      }
      expect((await small.listJobs(10, { failures: true })).map((x) => x.id)).toEqual([ids[3], ids[2]])
      expect(await small.getJob(ids[0])).toBeNull()
      expect((await small.listJobs(10)).map((x) => x.id)).toEqual([ids[3], ids[2]])
    })
  })

  describe('DB-06 settings', () => {
    it('get with defaults, set, validate types', async () => {
      const all = await db.getSettings()
      expect(all).toEqual(Object.fromEntries(Object.entries(SETTINGS).map(([k, d]) => [k, d.default])))
      expect(await db.getSetting('assistant.enabled')).toBe(true)
      await db.setSetting('assistant.enabled', false)
      await db.setSetting('sources.disabled', ['sm'])
      expect(await db.getSettings()).toMatchObject({ 'assistant.enabled': false, 'sources.disabled': ['sm'] })
      await expect(db.setSetting('assistant.enabled', 'no')).rejects.toMatchObject({ code: 'invalid' })
      await expect(db.setSetting('sources.disabled', [1])).rejects.toMatchObject({ code: 'invalid' })
      await expect(db.setSetting('accumulators.minLegProb', 1.5)).rejects.toMatchObject({ code: 'invalid' })
      await expect(db.setSetting('nope', 1)).rejects.toMatchObject({ code: 'invalid' })
      await expect(db.getSetting('nope')).rejects.toMatchObject({ code: 'invalid' })
      // A stored value that no longer validates falls back to the default.
      await kv.set('settings', JSON.stringify({ 'assistant.enabled': 'yes', 'stale.key': 1 }))
      expect(await db.getSetting('assistant.enabled')).toBe(true)
    })
  })

  describe('DB-08 corrupt data', () => {
    it('is logged and skipped without crashing a list', async () => {
      const u = await db.createUser({ email: 'a@b.co', passwordHash: 'h' })
      const a = await db.saveAccumulator(u.id, { legs: [] })
      const b = await db.saveAccumulator(u.id, { legs: [] })
      await kv.set(`acca:${a.id}`, '{not json')
      expect((await db.listAccumulators(u.id)).map((x) => x.id)).toEqual([b.id])
      expect(warn).toHaveBeenCalledWith(expect.stringContaining(`acca:${a.id}`))
      expect(await db.getAccumulator(u.id, a.id)).toBeNull()
      await kv.set('settings', '[')
      expect(await db.getSetting('assistant.enabled')).toBe(true)
      // An index entry whose record expired or vanished is skipped too.
      await kv.del(`acca:${b.id}`)
      expect(await db.listAccumulators(u.id)).toEqual([])
    })
  })

  describe('DB-07 migrations', () => {
    it('are idempotent and raise schema:version', async () => {
      expect(await db.schemaVersion()).toBe(0)
      const first = await migrate(kv, { log: { info: () => {} } })
      expect(first).toEqual({ from: 0, to: MIGRATIONS.at(-1).version, applied: MIGRATIONS.map((m) => m.version) })
      const snapshot = await kv.get('settings')
      const second = await migrate(kv, { log: { info: () => {} } })
      expect(second).toEqual({ from: first.to, to: first.to, applied: [] })
      expect(await kv.get('settings')).toBe(snapshot)
      expect(await db.schemaVersion()).toBe(first.to)
    })
  })
})

describe('migration list', () => {
  it('is numbered 1..n without gaps', () => {
    expect(MIGRATIONS.map((m) => m.version)).toEqual(MIGRATIONS.map((_, i) => i + 1))
    for (const m of MIGRATIONS) expect(typeof m.name).toBe('string')
  })
  it('stops at the first failing migration and keeps the version of the last good one', async () => {
    const kv = memoryKv()
    const list = [{ version: 1, name: 'a', up: async () => {} }, { version: 2, name: 'b', up: async () => { throw new Error('boom') } }]
    await expect(migrate(kv, { migrations: list, log: { info: () => {} } })).rejects.toThrow('boom')
    expect(await createDb(kv).schemaVersion()).toBe(1)
  })
})

describe('memoryKv TTL', () => {
  it('expires keys and set members by time', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-05T10:00:00Z'))
    const kv = memoryKv()
    await kv.set('a', '1', { ttlSec: 1 })
    expect(await kv.setNX('a', '2')).toBe(false)
    vi.advanceTimersByTime(1001)
    expect(await kv.get('a')).toBeNull()
    expect(await kv.setNX('a', '2')).toBe(true)
    expect(await kv.del('missing')).toBe(0)
    expect(await kv.zRangeRev('none', 0, -1)).toEqual([])
    vi.useRealTimers()
  })
})

describe('tool usage counters (AI-TOOL-10)', () => {
  it('count calls and errors per tool, most used first, and ignore malformed names', async () => {
    const db = createDb(memoryKv())
    expect(await db.toolUsage()).toEqual([])
    await db.recordToolUse('find_selections', true)
    await db.recordToolUse('get_fixtures', true)
    await db.recordToolUse('get_fixtures', false)
    await db.recordToolUse('Bad Name!', true)
    await db.recordToolUse(42, true)
    expect(await db.toolUsage()).toEqual([
      { tool: 'get_fixtures', calls: 2, errors: 1 },
      { tool: 'find_selections', calls: 1, errors: 0 },
    ])
  })
})
