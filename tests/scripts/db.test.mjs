// B1: persistence layer contract (TEST.md DB-01..08). The same contract runs against the
// in-memory double and against the Redis adapter over a fake node-redis client (which is
// itself backed by the double), so both adapters honour one behaviour.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createDb, memoryKv, redisKv, SETTINGS, MAX_MESSAGES, SESSION_TTL_SECONDS, hashToken, MAX_SAVED_PER_USER, SET_IF_VER_LUA, COMMIT_IF_VER_LUA } from '../../scripts/lib/db.mjs'
import { migrate, MIGRATIONS } from '../../scripts/migrate.mjs'

/** A minimal node-redis v4 lookalike over the in-memory kv, to exercise redisKv's mapping. */
function fakeRedisClient() {
  const m = memoryKv()
  return {
    get: (k) => m.get(k),
    mGet: (keys) => m.mGet(keys),
    set: async (k, v, o = {}) => (o.NX ? ((await m.setNX(k, v, { ttlSec: o.EX })) ? 'OK' : null) : (await m.set(k, v, { ttlSec: o.EX }), 'OK')),
    del: (k) => m.del(k),
    zAdd: (k, [{ score, value }]) => m.zAdd(k, score, value),
    zRem: (k, v) => m.zRem(k, v),
    zRemRangeByScore: (k, a, b) => m.zRemByScore(k, a, b),
    zRange: (k, a, b, o) => { if (!o?.REV) throw new Error('only REV is used'); return m.zRangeRev(k, a, b) },
    zCard: (k) => m.zCard(k),
    // EVAL of the two scripts, emulated (the real ones run in the Redis integration test).
    eval: async (script, { keys, arguments: a }) => {
      if (script === COMMIT_IF_VER_LUA) {
        const ops = keys.slice(2).map((k, i) => {
          const [op, x, y] = a.slice(2 + i * 3, 5 + i * 3)
          return op === 'set' ? [op, k, x, y ? { ttlSec: Number(y) } : {}] : op === 'zAdd' ? [op, k, Number(x), y] : op === 'zRem' ? [op, k, x] : [op, k]
        })
        const r = await m.commitIfVer(keys[0], Number(a[0]), ops, a[1] ? { key: keys[1], value: a[1] } : undefined)
        return { ok: 1, missing: 0, stale: -1, taken: -2 }[r]
      }
      if (script !== SET_IF_VER_LUA) throw new Error('unexpected script')
      const r = await m.setJsonIfVer(keys[0], Number(a[0]), a[1], keys[1], Number(a[2]), a[3])
      return r === 'ok' ? 1 : r === 'missing' ? 0 : -1
    },
    // MULTI/EXEC: queued commands, applied together by exec().
    multi() {
      const ops = []
      const q = {
        set: (k, v, o = {}) => (ops.push(['set', k, v, { ttlSec: o.EX }]), q),
        del: (k) => (ops.push(['del', k]), q),
        zAdd: (k, [{ score, value }]) => (ops.push(['zAdd', k, score, value]), q),
        zRem: (k, v) => (ops.push(['zRem', k, v]), q),
        exec: () => m.batch(ops),
      }
      return q
    },
  }
}

// The fake has only the calls redisKv makes, so it stands in for the client there.
const asClient = (c) => /** @type {import('../../scripts/lib/store.mjs').RedisClient} */ (/** @type {unknown} */ (c))
/** @type {Array<[string, () => ReturnType<typeof redisKv>]>} */
const ADAPTERS = [['memory', () => memoryKv()], ['redis adapter', () => redisKv(asClient(fakeRedisClient()))]]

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
    // Iteration 135: updateUser wrote back the whole record it had read, with nothing between.
    it('two updates to one account at once both stay, on one server process or two', async () => {
      const db2 = createDb(kv, { log: { warn } })
      const until = new Date(Date.now() + 86_400_000).toISOString()
      for (const [i, second] of [db, db2].entries()) {
        const u = await db.createUser({ email: `r${i}@b.co`, passwordHash: 'h' })
        await Promise.all([db.updateUser(u.id, { email: `new${i}@b.co` }), second.updateUser(u.id, { excludedUntil: until })])
        expect(await db.getUserByEmail(`new${i}@b.co`)).toMatchObject({ id: u.id, email: `new${i}@b.co`, excludedUntil: until })
        // Two addresses at once: one wins, and the other is free again.
        await Promise.all([db.updateUser(u.id, { email: `x${i}@b.co` }), second.updateUser(u.id, { email: `y${i}@b.co` })])
        const { email } = await db.getUser(u.id)
        const lost = [`x${i}@b.co`, `y${i}@b.co`].find((e) => e !== email) ?? ''
        expect((await db.getUserByEmail(email)).id).toBe(u.id)
        expect(await kv.get(`user:email:${lost}`)).toBeNull()
        expect(await kv.get(`user:email:new${i}@b.co`)).toBeNull()
      }
    })
    it('a sign-up that fails half-way does not keep the address (iteration 174, G9)', async () => {
      const kv = makeKv()
      /** Every write that stores the account fails. @param {boolean} released can the claim be given back? */
      const failing = (released) => /** @type {typeof kv} */ (new Proxy(kv, {
        get: (t, k) => {
          const f = /** @type {unknown} */ (Reflect.get(t, k))
          if (k === 'batch' || k === 'zAdd' || (k === 'del' && !released)) return async () => { throw new Error('redis gone') }
          return typeof f === 'function' ? f.bind(t) : f
        },
      }))
      const signUp = (over = kv) => createDb(over, { log: { warn: () => {} } }).createUser({ email: 'c@b.co', passwordHash: 'h' })
      await expect(signUp(failing(true))).rejects.toThrow('redis gone')
      expect(await kv.get('user:email:c@b.co')).toBeNull()
      // The process stopped, or Redis was still away: the address is free again within a minute.
      await expect(signUp(failing(false))).rejects.toThrow('redis gone')
      await expect(signUp()).rejects.toMatchObject({ code: 'email_taken' })
      vi.advanceTimersByTime(61_000)
      const u = await signUp()
      // A finished sign-up keeps its address for good, and is on the list of accounts.
      vi.advanceTimersByTime(24 * 60 * 60 * 1000)
      const db = createDb(kv, { log: { warn: () => {} } })
      expect(await db.getUserByEmail('c@b.co')).toMatchObject({ id: u.id })
      expect((await db.listUsers()).map((x) => x.id)).toEqual([u.id])
      await expect(signUp()).rejects.toMatchObject({ code: 'email_taken' })
    })
    it('an update landing after the account is deleted does not bring it back', async () => {
      const db2 = createDb(kv, { log: { warn } })
      const u = await db.createUser({ email: 'gone@b.co', passwordHash: 'h' })
      await Promise.all([db.deleteUser(u.id), db2.updateUser(u.id, { email: 'late@b.co' })])
      expect(await db.getUser(u.id)).toBeNull()
      expect(await kv.get('user:email:late@b.co')).toBeNull()
    })
    it('a change of address whose write fails holds neither address (iteration 187)', async () => {
      const u = await db.createUser({ email: 'old@b.co', passwordHash: 'h' })
      // Only the claims and reads work: whatever stores the account fails, and so does giving a claim back.
      const broken = /** @type {typeof kv} */ (new Proxy(kv, {
        get: (t, k) => {
          const f = /** @type {unknown} */ (Reflect.get(t, k))
          if (['batch', 'set', 'del', 'zAdd', 'setJsonIfVer', 'commitIfVer'].includes(String(k))) return async () => { throw new Error('redis gone') }
          return typeof f === 'function' ? f.bind(t) : f
        },
      }))
      await expect(createDb(broken, { log: { warn } }).updateUser(u.id, { email: 'new@b.co' })).rejects.toThrow('redis gone')
      expect(await db.getUserByEmail('old@b.co')).toMatchObject({ id: u.id })
      expect(await db.createUser({ email: 'new@b.co', passwordHash: 'h' })).toMatchObject({ email: 'new@b.co' })
    })
    it('an account deleted while its address is being changed leaves neither address held (iteration 187)', async () => {
      const u = await db.createUser({ email: 'old@b.co', passwordHash: 'h' })
      const acca = await db.saveAccumulator(u.id, { name: 'one', legs: [], stake: 10 })
      // Another process changes the address after the deletion has read the account.
      let moved = false
      const slow = /** @type {typeof kv} */ (new Proxy(kv, {
        get: (t, k) => {
          const f = /** @type {unknown} */ (Reflect.get(t, k))
          if (k === 'zRangeRev') return async (/** @type {[string, number, number]} */ ...a) => {
            if (!moved) { moved = true; await db.updateUser(u.id, { email: 'new@b.co', excludedUntil: new Date(Date.now() + 86_400_000).toISOString() }) }
            return t.zRangeRev(...a)
          }
          return typeof f === 'function' ? f.bind(t) : f
        },
      }))
      expect(await createDb(slow, { log: { warn } }).deleteUser(u.id)).toBe(true)
      expect(await db.getUser(u.id)).toBeNull()
      expect(await db.listUsers()).toEqual([])
      expect(await kv.get(`acca:${acca.id}`)).toBeNull()
      for (const e of ['old@b.co', 'new@b.co']) expect(await kv.get(`user:email:${e}`)).toBeNull()
      expect(await db.emailExclusion('new@b.co')).not.toBeNull() // the break started meanwhile is kept
    })
    it('an address its account has left signs nobody in', async () => {
      const u = await db.createUser({ email: 'now@b.co', passwordHash: 'h' })
      await kv.set('user:email:before@b.co', u.id) // a change cut off between its two writes
      expect(await db.getUserByEmail('before@b.co')).toBeNull()
      await expect(db.createUser({ email: 'before@b.co', passwordHash: 'h' })).rejects.toMatchObject({ code: 'email_taken' })
      expect(await db.updateUser(u.id, { email: 'before@b.co' })).toMatchObject({ email: 'before@b.co' }) // its own account may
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
    it('drops expired sessions from the user\'s index when a new one starts (iteration 36 audit)', async () => {
      const u = await db.createUser({ email: 'a@b.co', passwordHash: 'h' })
      for (let i = 0; i < 3; i++) await db.createSession(u.id, { ttlSec: 60 })
      expect(await kv.zCard(`user:${u.id}:sessions`)).toBe(3)
      vi.setSystemTime(new Date('2026-12-05T10:02:00Z')) // all three expired, never signed out
      const live = await db.createSession(u.id, { ttlSec: 60 })
      expect(await kv.zRangeRev(`user:${u.id}:sessions`, 0, -1)).toEqual([hashToken(live.token)])
      expect(await db.getSession(live.token)).toMatchObject({ userId: u.id })
      expect(await kv.zRemByScore('none', 0, Date.now())).toBe(0)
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
    // Iteration 94 (code review F14). A second createDb over the same store is a second server
    // process: it does not share the first one's in-process lock.
    it('two tabs answered at once lose nothing, on one server process or two', async () => {
      const u = await db.createUser({ email: 'a@b.co', passwordHash: 'h' })
      const db2 = createDb(kv, { log: { warn } })
      const pair = (/** @type {string} */ q) => [{ role: 'user', content: q }, { role: 'assistant', content: `re ${q}` }]
      for (const second of [db, db2]) {
        const c = await db.createConversation(u.id)
        await Promise.all([db.appendMessages(u.id, c.id, pair('one')), second.appendMessages(u.id, c.id, pair('two'))])
        const said = (await db.getConversation(u.id, c.id)).messages.map((/** @type {{ content: string }} */ m) => m.content)
        expect([...said].sort()).toEqual(['one', 're one', 're two', 'two'])
        // Each question stays next to its answer.
        for (const q of ['one', 'two']) expect(said[said.indexOf(q) + 1]).toBe(`re ${q}`)
      }
    })
    it('a rename and an answer at once both stay', async () => {
      const u = await db.createUser({ email: 'a@b.co', passwordHash: 'h' })
      const db2 = createDb(kv, { log: { warn } })
      for (const second of [db, db2]) {
        const c = await db.createConversation(u.id, { title: 'Old' })
        await Promise.all([db.appendMessages(u.id, c.id, [{ role: 'user', content: 'hi' }]), second.renameConversation(u.id, c.id, 'New')])
        expect(await db.getConversation(u.id, c.id)).toMatchObject({ title: 'New', messages: [{ content: 'hi' }] })
      }
    })
    it('an answer to a conversation deleted meanwhile does not bring it back', async () => {
      const u = await db.createUser({ email: 'a@b.co', passwordHash: 'h' })
      const db2 = createDb(kv, { log: { warn } })
      for (const second of [db, db2]) {
        const c = await db.createConversation(u.id)
        await Promise.all([second.deleteConversation(u.id, c.id), db.appendMessages(u.id, c.id, [{ role: 'user', content: 'late' }])])
        expect(await db.getConversation(u.id, c.id)).toBeNull()
        expect(await db.listConversations(u.id)).toEqual([])
      }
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
    it('lists jobs with one multi-key read, skipping corrupt records (2026-12-17)', async () => {
      const spy = vi.spyOn(kv, 'get')
      const quiet = createDb(kv, { log: { warn: () => {} } })
      const a = await quiet.createJob('settle')
      vi.advanceTimersByTime(1000)
      const b = await quiet.createJob('fetch')
      await kv.set(`job:${a.id}`, '{not json')
      spy.mockClear()
      expect((await quiet.listJobs(10)).map((x) => x.id)).toEqual([b.id])
      expect(spy).not.toHaveBeenCalled()
    })

    it('S10-2 keeps the last successful job of each type however many newer jobs follow', async () => {
      const small = createDb(kv, { log: { warn }, jobKeep: 5 })
      expect(await small.lastSuccessfulJob('cron:backup')).toBeNull()
      const backup = await small.createJob('cron:backup', { by: 'schedule' })
      vi.advanceTimersByTime(60_000)
      await small.finishJob(backup.id, { status: 'ok', meta: { keys: 87 } })
      vi.advanceTimersByTime(1000)
      const failed = await small.createJob('cron:backup')
      await small.finishJob(failed.id, { status: 'error', error: 'blob down' }) // a failure does not replace it
      for (let i = 0; i < 100; i++) { vi.advanceTimersByTime(1000); await small.finishJob((await small.createJob('cron:settle')).id, { status: 'ok' }) }
      expect(await small.getJob(backup.id)).toBeNull() // trimmed from the recent jobs long ago
      expect(await small.lastSuccessfulJob('cron:backup')).toMatchObject({ id: backup.id, status: 'ok', durationMs: 60_000, meta: { by: 'schedule', keys: 87 } })
      expect((await small.lastSuccessfulJob('cron:settle')).finishedAt).toBe(new Date().toISOString())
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

  describe('B-02 multi-key writes are atomic', () => {
    it('B-02-1 batch applies every op; an unknown op applies none', async () => {
      await kv.batch([['set', 'a', '1'], ['zAdd', 'z', 1, 'm'], ['set', 'b', '2']])
      expect([await kv.get('a'), await kv.get('b'), await kv.zCard('z')]).toEqual(['1', '2', 1])
      await kv.batch([['del', 'a'], ['zRem', 'z', 'm']])
      expect([await kv.get('a'), await kv.zCard('z')]).toEqual([null, 0])
      await expect(kv.batch([['set', 'c', '3'], ['flushall']])).rejects.toThrow(/unknown/)
      expect(await kv.get('c')).toBeNull()
    })

    it('B-02-2 a failed save leaves no record and no index entry', async () => {
      const u = await db.createUser({ email: 'a@example.com', passwordHash: 'h' })
      const written = []
      const failing = { ...kv, set: (k, ...r) => { written.push(k); return kv.set(k, ...r) }, zAdd: () => { throw new Error('connection lost') }, batch: async () => { throw new Error('connection lost') } }
      const fdb = createDb(failing, { log: { warn } })
      await expect(fdb.saveAccumulator(u.id, { name: 'x', legs: [] })).rejects.toThrow('connection lost')
      await expect(fdb.createConversation(u.id, { title: 't' })).rejects.toThrow('connection lost')
      expect(written.filter((k) => /^(acca|conv):/.test(k))).toEqual([])
      expect(await db.listAccumulators(u.id)).toEqual([])
    })

    it('B-02-3 saves racing at the limit never pass it', async () => {
      const u = await db.createUser({ email: 'b@example.com', passwordHash: 'h' })
      for (let i = 0; i < MAX_SAVED_PER_USER - 1; i++) await db.saveAccumulator(u.id, { name: `a${i}`, legs: [] })
      vi.advanceTimersByTime(1000)
      const results = await Promise.allSettled([1, 2, 3].map((n) => db.saveAccumulator(u.id, { name: `race${n}`, legs: [] })))
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
      expect(results.filter((r) => r.status === 'rejected').every((r) => r.reason.code === 'limit')).toBe(true)
      expect(await kv.zCard(`user:${u.id}:accas`)).toBe(MAX_SAVED_PER_USER)
      expect(await db.listAccumulators(u.id, 500)).toHaveLength(MAX_SAVED_PER_USER)
    })
  })

  describe('B-08 tracked bets keep an audit trail of money and placement edits', () => {
    it('B-08-1 stake, cash-out, currency and placedAt changes are appended; other edits are not; the list is capped', async () => {
      const u = await db.createUser({ email: 'c@example.com', passwordHash: 'h' })
      const a = await db.saveAccumulator(u.id, { name: 'x', legs: [], stake: 10, currency: 'ZAR' })
      expect(a.audit).toEqual([])
      vi.advanceTimersByTime(1000)
      const b = await db.updateAccumulator(u.id, a.id, { stake: 12.5, placedAt: '2026-12-05T10:00:01.000Z' })
      expect(b.audit).toEqual([
        { at: '2026-12-05T10:00:01.000Z', field: 'stake', from: 10, to: 12.5 },
        { at: '2026-12-05T10:00:01.000Z', field: 'placedAt', from: null, to: '2026-12-05T10:00:01.000Z' },
      ])
      const c = await db.updateAccumulator(u.id, a.id, { name: 'renamed' })
      expect(c.audit).toHaveLength(2) // a name change is not a money or placement change
      const d = await db.updateAccumulator(u.id, a.id, { cashOut: 20.004 })
      expect(d.audit.at(-1)).toMatchObject({ field: 'cashOut', from: null, to: 20 })
      // A client cannot write the trail.
      const e = await db.updateAccumulator(u.id, a.id, { audit: [], name: 'x2' })
      expect(e.audit).toHaveLength(3)
      for (let i = 0; i < 60; i++) await db.updateAccumulator(u.id, a.id, { stake: 1 + i })
      const f = await db.getAccumulator(u.id, a.id)
      expect(f.audit).toHaveLength(50)
      expect(f.audit.at(-1)).toMatchObject({ field: 'stake', to: 60 })
      // Another user cannot read it.
      const other = await db.createUser({ email: 'd@example.com', passwordHash: 'h' })
      expect(await db.getAccumulator(other.id, a.id)).toBeNull()
    })
  })

  describe('B-04 saved accumulators carry a revision; a stale edit is refused, not applied', () => {
    it('B-04-1 rev starts at 1 and counts user edits; server-side result stamps do not move it', async () => {
      const u = await db.createUser({ email: 'r@example.com', passwordHash: 'h' })
      const a = await db.saveAccumulator(u.id, { name: 'x', legs: [] })
      expect(a.rev).toBe(1)
      expect((await db.updateAccumulator(u.id, a.id, { name: 'y' })).rev).toBe(2)
      expect((await db.updateAccumulator(u.id, a.id, { name: 'y' })).rev).toBe(2) // nothing changed
      expect((await db.updateAccumulator(u.id, a.id, { results: {} })).rev).toBe(2) // grading, not an edit
    })

    it('B-04-2 ifRev: the matching revision applies; a stale one throws conflict with the current record and writes nothing', async () => {
      const u = await db.createUser({ email: 's@example.com', passwordHash: 'h' })
      const a = await db.saveAccumulator(u.id, { name: 'one', legs: [], stake: 10 })
      const b = await db.updateAccumulator(u.id, a.id, { stake: 20 }, { ifRev: 1 })
      expect(b).toMatchObject({ stake: 20, rev: 2 })
      const err = await db.updateAccumulator(u.id, a.id, { stake: 99 }, { ifRev: 1 }).catch((e) => e)
      expect(err).toMatchObject({ code: 'conflict', current: { stake: 20, rev: 2 } })
      expect(await db.getAccumulator(u.id, a.id)).toMatchObject({ stake: 20, rev: 2 })
      // A record from before revisions counts as rev 0.
      await kv.set(`acca:${a.id}`, JSON.stringify({ ...(await db.getAccumulator(u.id, a.id)), rev: undefined }))
      expect((await db.updateAccumulator(u.id, a.id, { stake: 5 }, { ifRev: 0 })).rev).toBe(1)
    })

    it('B-04-3 two edits racing from the same revision: exactly one wins', async () => {
      const u = await db.createUser({ email: 't@example.com', passwordHash: 'h' })
      const a = await db.saveAccumulator(u.id, { name: 'one', legs: [] })
      const out = await Promise.allSettled([
        db.updateAccumulator(u.id, a.id, { name: 'from phone' }, { ifRev: 1 }),
        db.updateAccumulator(u.id, a.id, { name: 'from laptop' }, { ifRev: 1 }),
      ])
      expect(out.map((o) => o.status).sort()).toEqual(['fulfilled', 'rejected'])
      const won = out.find((o) => o.status === 'fulfilled').value
      expect(await db.getAccumulator(u.id, a.id)).toMatchObject({ name: won.name, rev: 2 })
    })

    it('B-04-5 an edit racing a delete cannot bring the accumulator back', async () => {
      const u = await db.createUser({ email: 'v@example.com', passwordHash: 'h' })
      const a = await db.saveAccumulator(u.id, { name: 'one', legs: [] })
      await Promise.all([db.updateAccumulator(u.id, a.id, { name: 'two' }), db.deleteAccumulator(u.id, a.id)])
      expect(await db.getAccumulator(u.id, a.id)).toBeNull()
      expect(await db.listAccumulators(u.id)).toEqual([])
    })
  })

  describe('B-18 deleting a user is one transaction', () => {
    it('B-18-1 a failure leaves the user whole; success removes every key', async () => {
      const u = await db.createUser({ email: 'del@example.com', passwordHash: 'h' })
      await db.createSession(u.id)
      const a = await db.saveAccumulator(u.id, { name: 'x', legs: [] })
      const c = await db.createConversation(u.id, { title: 't' })
      // The connection drops part-way: the first three single deletes go through, then nothing does.
      let dels = 0
      const lost = () => { throw new Error('connection lost') }
      const failing = createDb({ ...kv, del: (k) => (++dels > 3 ? lost() : kv.del(k)), zRem: lost, commitIfVer: async () => lost() }, { log: { warn } })
      await expect(failing.deleteUser(u.id)).rejects.toThrow('connection lost')
      expect(await db.getUser(u.id)).not.toBeNull()
      expect(await db.getUserByEmail('del@example.com')).not.toBeNull()
      expect(await db.getAccumulator(u.id, a.id)).not.toBeNull()
      expect(await db.getConversation(u.id, c.id)).not.toBeNull()
      expect(await db.deleteUser(u.id)).toBe(true)
      for (const k of [`user:${u.id}`, 'user:email:del@example.com', `acca:${a.id}`, `conv:${c.id}`]) expect(await kv.get(k)).toBeNull()
      for (const k of [`user:${u.id}:accas`, `user:${u.id}:convs`, `user:${u.id}:sessions`]) expect(await kv.zCard(k)).toBe(0)
      expect(await db.listUsers?.() ?? []).not.toContainEqual(expect.objectContaining({ id: u.id }))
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
