// B-20: saved-accumulator (and conversation) writes against a real Redis, as two API processes would make them.
// Runs only with REDIS_TEST_URL set to a separate, disposable database (it is flushed), e.g.
//   REDIS_TEST_URL=redis://127.0.0.1:6379/15 npx vitest run tests/scripts/db-redis.integration.test.mjs
// CI provides one (.github/workflows/ci.yml). This file empties its database before each test, so it uses the one
// before it (14 here): the other Redis files run at the same time in the one named, and lost their keys half-way
// (iteration 202). It must be empty at the start, so nothing of anyone else's is flushed.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { createClient } from 'redis'
import { createDb, redisKv, exclusionKey } from '../../scripts/lib/db.mjs'

const named = process.env.REDIS_TEST_URL ? new globalThis.URL(process.env.REDIS_TEST_URL) : null
const dbIndex = named ? Number(named.pathname.slice(1) || 0) - 1 : 0
if (named) named.pathname = `/${dbIndex}`
const URL = named?.href

describe.skipIf(!URL)('B-20 accumulator writes over real Redis, two processes', () => {
  const clients = []
  let A
  let B
  let kvB
  let pause = null // set to a promise: B's next read of an accumulator waits for it
  beforeAll(async () => {
    if (!(dbIndex >= 1)) throw new Error('REDIS_TEST_URL must select database 2 or higher (the one before it is flushed)')
    for (let i = 0; i < 2; i++) clients.push(await createClient({ url: URL }).connect())
    if (await clients[0].dbSize()) throw new Error(`database ${dbIndex} is not empty, and this test would flush it; empty it first if nothing in it matters`)
    const quiet = { log: { warn: () => {} } }
    A = createDb(redisKv(clients[0]), quiet)
    const real = redisKv(clients[1])
    // Process B, able to stop between reading an accumulator and writing it.
    kvB = { ...real, get: async (k) => { const v = await real.get(k); if (pause && /^(acca|conv):/.test(k)) { const p = pause; pause = null; await p } return v } }
    B = createDb(kvB, quiet)
  })
  afterAll(async () => { if (A) await clients[0].flushDb(); for (const c of clients) await c.quit() })
  beforeEach(async () => { await clients[0].flushDb() })

  const setup = async () => {
    const u = await A.createUser({ email: `u${Math.random()}@example.com`, passwordHash: 'h' })
    const acca = await A.saveAccumulator(u.id, { name: 'one', legs: [], stake: 10 })
    return { u, acca }
  }
  /** B reads, then A writes, then B tries to write from its old read. */
  const interleave = async (bWrite, aWrite) => {
    /** @type {(v?: unknown) => void} */
    let release = () => {}
    pause = new Promise((r) => { release = r })
    const b = bWrite().then((v) => ({ ok: v }), (e) => ({ err: e }))
    await new Promise((r) => setTimeout(r, 30)) // B has read and is waiting
    const a = await aWrite()
    release()
    return { a, b: await b }
  }

  it('B-20-1 the same ifRev from two processes: one applies, the other is a conflict', async () => {
    const { u, acca } = await setup()
    const { a, b } = await interleave(
      () => B.updateAccumulator(u.id, acca.id, { stake: 30 }, { ifRev: 1 }),
      () => A.updateAccumulator(u.id, acca.id, { stake: 20 }, { ifRev: 1 }),
    )
    expect(a).toMatchObject({ stake: 20, rev: 2 })
    expect(b.err).toMatchObject({ code: 'conflict', current: { stake: 20, rev: 2 } })
    expect(await A.getAccumulator(u.id, acca.id)).toMatchObject({ stake: 20, rev: 2 })
  })

  it('B-20-2 without ifRev neither write is lost: B re-reads and applies on top', async () => {
    const { u, acca } = await setup()
    const { b } = await interleave(
      () => B.updateAccumulator(u.id, acca.id, { name: 'from B' }),
      () => A.updateAccumulator(u.id, acca.id, { stake: 25 }),
    )
    expect(b.ok).toMatchObject({ name: 'from B', stake: 25, rev: 3 })
    expect(await A.getAccumulator(u.id, acca.id)).toMatchObject({ name: 'from B', stake: 25, rev: 3, ver: 2 })
  })

  it('B-20-3 a grading stamp (rev unchanged) is not wiped by a racing edit', async () => {
    const { u, acca } = await setup()
    await interleave(
      () => B.updateAccumulator(u.id, acca.id, { name: 'renamed' }),
      () => A.updateAccumulator(u.id, acca.id, { results: {} , cashOut: 12 }),
    )
    expect(await A.getAccumulator(u.id, acca.id)).toMatchObject({ name: 'renamed', cashOut: 12 })
  })

  it('B-20-4 a delete by another process is never undone by a write that read before it', async () => {
    const { u, acca } = await setup()
    const { b } = await interleave(
      () => B.updateAccumulator(u.id, acca.id, { name: 'late edit' }),
      () => A.deleteAccumulator(u.id, acca.id),
    )
    expect(b.ok).toBeNull()
    expect(await A.getAccumulator(u.id, acca.id)).toBeNull()
    expect(await A.listAccumulators(u.id)).toEqual([])
  })

  it('conversations: a write from an old read loses neither messages nor a title, and undoes no delete (iteration 94)', async () => {
    const u = await A.createUser({ email: `c${Math.random()}@example.com`, passwordHash: 'h' })
    const c = await A.createConversation(u.id, { title: 'Old' })
    const said = (/** @type {string} */ content) => [{ role: 'user', content }]
    // One read of B's comes before the change (the owner check), so its paused read is that one;
    // the write itself is raced by the two processes writing at once below.
    await interleave(() => B.appendMessages(u.id, c.id, said('from B')), () => A.appendMessages(u.id, c.id, said('from A')))
    for (let i = 0; i < 20; i++) await Promise.all([A.appendMessages(u.id, c.id, said(`a${i}`)), B.appendMessages(u.id, c.id, said(`b${i}`))])
    await Promise.all([A.renameConversation(u.id, c.id, 'New'), B.appendMessages(u.id, c.id, said('last'))])
    const got = await A.getConversation(u.id, c.id)
    expect(got.title).toBe('New')
    expect(got.messages.map((/** @type {{ content: string }} */ m) => m.content).sort()).toEqual(['from A', 'from B', 'last', ...Array.from({ length: 20 }, (_, i) => [`a${i}`, `b${i}`]).flat()].sort())
    const { b } = await interleave(() => B.appendMessages(u.id, c.id, said('late')), () => A.deleteConversation(u.id, c.id))
    expect(b.ok).toBeNull()
    expect(await A.getConversation(u.id, c.id)).toBeNull()
    expect(await A.listConversations(u.id)).toEqual([])
  })

  it('a new session drops the expired entries of the user\'s session index (ZREMRANGEBYSCORE)', async () => {
    const u = await A.createUser({ email: `s${Math.random()}@example.com`, passwordHash: 'h' })
    const key = `user:${u.id}:sessions`
    await clients[0].zAdd(key, [{ score: Date.now() - 60_000, value: 'old-1' }, { score: Date.now() - 1000, value: 'old-2' }])
    const s = await A.createSession(u.id, { ttlSec: 60 })
    expect(await clients[0].zRange(key, 0, -1)).toHaveLength(1)
    expect(await A.getSession(s.token)).toMatchObject({ userId: u.id })
  })

  it('an account, its addresses and a kept break change in one step, or not at all (iteration 187)', async () => {
    const raw = clients[0]
    const u = await A.createUser({ email: 'old@example.com', passwordHash: 'h "ü" \\ 1' })
    const other = await A.createUser({ email: 'taken@example.com', passwordHash: 'h' })
    const until = new Date(Date.now() + 86_400_000).toISOString()
    await A.updateUser(u.id, { excludedUntil: until })
    await expect(A.updateUser(u.id, { email: 'taken@example.com' })).rejects.toMatchObject({ code: 'email_taken' })
    expect(await A.getUser(u.id)).toMatchObject({ email: 'old@example.com', ver: 1 })
    expect(await A.updateUser(u.id, { email: 'new@example.com' })).toMatchObject({ email: 'new@example.com', ver: 2 })
    expect(await A.getUserByEmail('new@example.com')).toMatchObject({ id: u.id, passwordHash: 'h "ü" \\ 1' })
    expect(await raw.get('user:email:old@example.com')).toBeNull()
    expect(await raw.get('user:email:taken@example.com')).toBe(other.id)
    expect(await raw.ttl('user:email:new@example.com')).toBe(-1)
    expect(await raw.ttl(exclusionKey('old@example.com'))).toBeGreaterThan(86_000)
    expect(await A.listUsers()).toHaveLength(2)
  })

  it('two processes: calls saved at once all stay, and none outlives its account (iteration 210)', async () => {
    const at = '2026-12-05T09:00:00.000Z'
    const call = (/** @type {number} */ i) => ({ date: '2026-12-05', sport: 'football', matchId: `m${i}`, home: `Xteam${i}`, away: `Yteam${i}`, kickoffUtc: '2026-12-05T15:00:00.000Z', at, p: { home: 50, draw: 30, away: 20 } })
    for (let i = 0; i < 20; i++) {
      const u = await A.createUser({ email: `c${i}@example.com`, passwordHash: 'h' })
      await Promise.all([A.updateCalls(u.id, (l) => [...l, call(1)]), B.updateCalls(u.id, (l) => [...l, call(2)]), B.updateUser(u.id, { disabled: false })])
      expect((await A.getCalls(u.id)).map((c) => c.matchId).sort()).toEqual(['m1', 'm2'])
      await Promise.all([A.deleteUser(u.id), B.updateCalls(u.id, (l) => [...l, call(3)])])
    }
    expect(await clients[0].keys('calls*')).toEqual([])
    expect(await clients[0].keys('user*')).toEqual([])
  })

  it('two processes: accounts racing for one address, and a deletion racing a change, leave nothing held', async () => {
    for (let i = 0; i < 20; i++) {
      const [x, y] = await Promise.all([A.createUser({ email: `x${i}@example.com`, passwordHash: 'h' }), A.createUser({ email: `y${i}@example.com`, passwordHash: 'h' })])
      const race = await Promise.allSettled([A.updateUser(x.id, { email: `z${i}@example.com` }), B.updateUser(y.id, { email: `z${i}@example.com` })])
      expect(race.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
      await Promise.all([A.deleteUser(x.id), B.updateUser(x.id, { email: `w${i}@example.com` }), B.deleteUser(y.id)])
    }
    expect(await clients[0].keys('user*')).toEqual([])
  })
})
