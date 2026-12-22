// Idempotency-Key (server/idempotency.mjs): a retried create replays the first answer instead of
// saving a duplicate; a reused key with another body, a request still in flight and bad keys are
// refused; failures are not remembered.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import request from 'supertest'
import express from 'express'
import { createApp } from '../../server/app.mjs'
import { idempotency, memoryIdempotencyStore, redisIdempotencyStore, noIdempotency, HEADER, REPLAYED_HEADER, DONE_TTL_MS, PENDING_TTL_MS } from '../../server/idempotency.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { slate, match, partial } from '../fixtures.mjs'
import { problemType } from '../../shared/problem.mjs'

const H = { 'X-Requested-With': 'BetPredict' }
const D = '2026-12-05'
const day = slate(D, [{ key: 'football', name: 'Football', icon: '⚽', count: 1, matches: [match({ id: 'ars-che' })] }])
const leg = { date: D, sport: 'football', matchId: 'ars-che', home: 'Arsenal', away: 'Chelsea', market: 'Match Result', pick: 'Arsenal to win', odds: 2, oddsKind: 'bookmaker', prob: 0.5 }

describe('Idempotency-Key on the accumulators API', () => {
  let app
  let db
  let ann
  let bob
  const signUp = async (email) => (await request(app).post('/api/auth/register').set(H).send({ email, password: 'correct horse battery' })).headers['set-cookie'][0].split(';')[0]
  const create = (cookie, key, body = { name: 'Weekend', legs: [leg] }) => {
    const r = request(app).post('/api/accumulators').set(H).set('Cookie', cookie)
    return (key ? r.set(HEADER, key) : r).send(body)
  }
  beforeEach(async () => {
    db = createDb(memoryKv(), { log: { warn: () => {} } })
    const store = { listDates: async () => [D], getSlate: async () => day, getSlates: async () => [day], ping: async () => true }
    app = createApp({ store, db, log: () => {} })
    ann = await signUp('ann@example.com')
    bob = await signUp('bob@example.com')
  })
  const count = async (cookie) => (await request(app).get('/api/accumulators').set('Cookie', cookie)).body.length

  it('a retry with the same key and body replays the first answer and saves once', async () => {
    const first = await create(ann, 'acca-create:local-123')
    expect(first.status).toBe(201)
    expect(first.headers[REPLAYED_HEADER.toLowerCase()]).toBeUndefined()
    const again = await create(ann, 'acca-create:local-123')
    expect(again.status).toBe(201)
    expect(again.headers[REPLAYED_HEADER.toLowerCase()]).toBe('true')
    expect(again.body).toEqual(first.body)
    expect(await count(ann)).toBe(1)
  })

  it('without a key every POST acts (the header is optional)', async () => {
    await create(ann)
    await create(ann)
    expect(await count(ann)).toBe(2)
  })

  it('the same key with a different body is 422, and nothing is saved', async () => {
    await create(ann, 'key-00000001')
    const res = await create(ann, 'key-00000001', { name: 'Other', legs: [leg] })
    expect(res.status).toBe(422)
    expect(res.body).toMatchObject({ type: 'urn:betpredict:problem:idempotency_key_reused', status: 422 })
    expect(await count(ann)).toBe(1)
  })

  it('keys are per user: another user with the same key gets their own accumulator', async () => {
    const a = await create(ann, 'key-shared-1')
    const b = await create(bob, 'key-shared-1')
    expect(b.headers[REPLAYED_HEADER.toLowerCase()]).toBeUndefined()
    expect(b.body.id).not.toBe(a.body.id)
    expect(await count(bob)).toBe(1)
  })

  it('a malformed key is a 400 problem', async () => {
    for (const key of ['short', 'has space in it', 'x'.repeat(129), 'bad/slash/key']) {
      const res = await create(ann, key)
      expect(res.status).toBe(400)
      expect(res.body.type).toBe(problemType('invalid_idempotency_key'))
    }
    expect(await count(ann)).toBe(0)
  })

  it('client errors are remembered too (the same request gets the same answer)', async () => {
    // @ts-expect-error: a body that is not an accumulator, on purpose
    const bad = await create(ann, 'key-bad-body', [1, 2])
    expect(bad.status).toBe(400)
    // @ts-expect-error: the same bad body again
    const again = await create(ann, 'key-bad-body', [1, 2])
    expect(again.status).toBe(400)
    expect(again.headers[REPLAYED_HEADER.toLowerCase()]).toBe('true')
  })
})

describe('idempotency middleware', () => {
  const build = (handler, store = memoryIdempotencyStore()) => {
    const app = express()
    app.use(express.json(), idempotency({ store, log: () => {} }))
    app.post('/x', handler)
    app.patch('/x', handler)
    app.put('/x', handler)
    return { app, store }
  }

  it('a 5xx is not remembered, so the retry runs the handler again', async () => {
    let n = 0
    const { app } = build((_req, res) => { n++; res.status(n === 1 ? 503 : 200).json({ n }) })
    expect((await request(app).post('/x').set(HEADER, 'retry-me-1').send({ a: 1 })).status).toBe(503)
    const ok = await request(app).post('/x').set(HEADER, 'retry-me-1').send({ a: 1 })
    expect(ok.status).toBe(200)
    expect(ok.body).toEqual({ n: 2 })
  })

  it('a request still in flight makes a duplicate wait (409 with Retry-After)', async () => {
    /** @type {(v?: unknown) => void} */
    let release = () => {}
    const gate = new Promise((r) => { release = r })
    const { app } = build(async (_req, res) => { await gate; res.json({ ok: true }) })
    const first = request(app).post('/x').set(HEADER, 'in-flight-1').send({}).then((r) => r)
    await new Promise((r) => setTimeout(r, 30))
    const dup = await request(app).post('/x').set(HEADER, 'in-flight-1').send({})
    expect(dup.status).toBe(409)
    expect(dup.headers['retry-after']).toBe('1')
    expect(dup.body.error).toBe('idempotency_in_progress')
    release()
    expect((await first).status).toBe(200)
  })

  it('replays an empty 204 answer, covers PATCH, and ignores PUT', async () => {
    let n = 0
    const { app } = build((_req, res) => { n++; res.status(204).end() })
    await request(app).patch('/x').set(HEADER, 'patch-key-1').send({ a: 1 })
    const again = await request(app).patch('/x').set(HEADER, 'patch-key-1').send({ a: 1 })
    expect(again.status).toBe(204)
    expect(again.headers[REPLAYED_HEADER.toLowerCase()]).toBe('true')
    expect(n).toBe(1)
    await request(app).put('/x').set(HEADER, 'put-key-01').send({})
    await request(app).put('/x').set(HEADER, 'put-key-01').send({})
    expect(n).toBe(3)
  })

  it('serves the request without idempotency when the store itself fails', async () => {
    const broken = { get: async () => { throw new Error('down') }, begin: async () => true, complete: async () => {}, abandon: async () => {} }
    const log = vi.fn()
    const app = express()
    app.use(express.json(), idempotency({ store: broken, log }))
    app.post('/x', (_req, res) => res.json({ ok: true }))
    expect((await request(app).post('/x').set(HEADER, 'store-down-1').send({})).status).toBe(200)
    expect(log).toHaveBeenCalledWith('warn', 'idempotency_unavailable', expect.objectContaining({ error: 'down' }))
  })

  it('noIdempotency passes through', () => {
    const next = vi.fn()
    noIdempotency(partial({}), partial({}), next)
    expect(next).toHaveBeenCalled()
  })
})

describe('stores', () => {
  it('the memory store expires records and caps its size', async () => {
    let t = 0
    const s = memoryIdempotencyStore({ max: 2, now: () => t })
    expect(await s.begin('a', { state: 'pending', fp: 'x' }, 100)).toBe(true)
    expect(await s.begin('a', { state: 'pending', fp: 'x' }, 100)).toBe(false)
    t = 101
    expect(await s.get('a')).toBeNull()
    await s.complete('a', { state: 'done', fp: 'x', status: 200, body: 1 }, 1000)
    await s.complete('b', { state: 'done', fp: 'x', status: 200, body: 2 }, 1000)
    await s.complete('c', { state: 'done', fp: 'x', status: 200, body: 3 }, 1000)
    expect(await s.get('a')).toBeNull() // evicted, oldest first
    expect(await s.get('c')).toMatchObject({ body: 3 })
    await s.abandon('c')
    expect(await s.get('c')).toBeNull()
  })

  it('the Redis store uses SET NX PX and falls back to memory with one warning', async () => {
    const kv = new Map()
    const client = {
      get: vi.fn(async (k) => kv.get(k) ?? null),
      set: vi.fn(async (k, v, opts) => { if (opts?.NX && kv.has(k)) return null; kv.set(k, v); return 'OK' }),
      del: vi.fn(async (k) => { kv.delete(k) }),
    }
    const s = redisIdempotencyStore({ getClient: async () => client })
    expect(await s.begin('k', { state: 'pending', fp: 'f' }, PENDING_TTL_MS)).toBe(true)
    expect(client.set).toHaveBeenCalledWith('idem:k', JSON.stringify({ state: 'pending', fp: 'f' }), { NX: true, PX: PENDING_TTL_MS })
    expect(await s.begin('k', { state: 'pending', fp: 'f' }, PENDING_TTL_MS)).toBe(false)
    await s.complete('k', { state: 'done', fp: 'f', status: 201, body: { id: 'a' } }, DONE_TTL_MS)
    expect(await s.get('k')).toEqual({ state: 'done', fp: 'f', status: 201, body: { id: 'a' } })
    await s.abandon('k')
    expect(await s.get('k')).toBeNull()

    const log = vi.fn()
    const down = redisIdempotencyStore({ getClient: async () => { throw new Error('ECONNREFUSED') }, log })
    expect(await down.begin('k', { state: 'pending', fp: 'f' }, 1000)).toBe(true)
    expect(await down.begin('k', { state: 'pending', fp: 'f' }, 1000)).toBe(false)
    await down.complete('k', { state: 'done', fp: 'f', status: 200, body: null }, 1000)
    expect(await down.get('k')).toMatchObject({ status: 200 })
    await down.abandon('k')
    expect(log).toHaveBeenCalledTimes(1)
    expect(log).toHaveBeenCalledWith('warn', 'idempotency_store_fallback', { error: 'ECONNREFUSED' })
  })
})
