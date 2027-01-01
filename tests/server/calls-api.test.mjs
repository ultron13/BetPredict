// The reader's own calls in their account (iteration 210).
import { describe, it, expect, beforeEach } from 'vitest'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { addDays, localDate, slateZone } from '../../shared/dates.mjs'
import { MAX_CALLS } from '../../shared/calls.mjs'
import { match, slate } from '../fixtures.mjs'
import { problemType } from '../../shared/problem.mjs'

const H = { 'X-Requested-With': 'BetPredict' }
const today = localDate(new Date(), slateZone()) ?? ''
const D = addDays(today, -1)
const played = slate(D, [{ key: 'football', matches: [match({ id: 'ars-che', kickoffUtc: `${D}T15:00:00.000Z`, result: { status: 'won', score: '2-1' } })] }])
const call = (over = {}) => ({ date: today, sport: 'football', matchId: 'lee-hul', home: 'Leeds', away: 'Hull', kickoffUtc: new Date(Date.now() + 3_600_000).toISOString(), p: { home: 50, draw: 30, away: 20 }, ...over })
const before = (over = {}) => call({ date: D, matchId: 'ars-che', home: 'Arsenal', away: 'Chelsea', kickoffUtc: `${D}T15:00:00.000Z`, at: `${D}T09:00:00.000Z`, ...over })

describe('/api/calls', () => {
  let kv
  let db
  let app
  let ann
  let bob
  let slates
  beforeEach(async () => {
    kv = memoryKv()
    db = createDb(kv, { log: { warn: () => {} } })
    slates = async () => [played]
    app = createApp({ store: { listDates: async () => [D], getSlate: async () => played, getSlates: () => slates(), ping: async () => true }, db, log: () => {} })
    const join = async (email) => {
      const res = await request(app).post('/api/auth/register').set(H).send({ email, password: 'correct horse battery' })
      const cookie = res.headers['set-cookie'][0].split(';')[0]
      const as = (method, path, body) => request(app)[method](`/api/calls${path}`).set(H).set('Cookie', cookie).send(body)
      return { id: res.body.user.id, get: () => as('get', ''), post: (c) => as('post', '', { call: c }), add: (calls) => as('post', '/import', { calls }), del: (path = '') => as('delete', path) }
    }
    ann = await join('ann@example.com')
    bob = await join('bob@example.com')
  })

  it('needs a sign-in, and keeps each account’s calls apart', async () => {
    expect((await request(app).get('/api/calls')).status).toBe(401)
    expect((await request(app).post('/api/calls').send({ call: call() })).status).toBe(403) // no CSRF header
    const res = await ann.post(call()).expect(200)
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.body.calls).toEqual([{ ...call(), kickoffUtc: expect.any(String), at: expect.any(String) }])
    expect((await bob.get()).body).toEqual({ calls: [] })
    await bob.del()
    expect((await ann.get()).body.calls).toHaveLength(1)
  })

  it('times the call itself, and takes no result or stray field from the browser', async () => {
    const { calls } = (await ann.post(call({ at: '2020-01-01T00:00:00.000Z', outcome: 'home', score: '9-0', note: 'x', p: { home: 50, draw: 30, away: 20, extra: 1 } }))).body
    expect(Date.now() - Date.parse(calls[0].at)).toBeLessThan(5000)
    expect(Object.keys(calls[0]).sort()).toEqual(['at', 'away', 'date', 'home', 'kickoffUtc', 'matchId', 'p', 'sport'])
    expect(calls[0].p).toEqual({ home: 50, draw: 30, away: 20 })
  })

  it('changes the call on a game instead of adding one, and deletes one or all', async () => {
    await ann.post(call())
    expect((await ann.post(call({ matchId: 'x/y z', p: { home: 10, draw: 10, away: 80 } }))).body.calls).toEqual([expect.objectContaining({ matchId: 'x/y z' })])
    await ann.post(call({ matchId: 'b', home: 'Roma', away: 'Lazio' }))
    expect((await ann.del(`/${today}/football/${encodeURIComponent('x/y z')}`)).body.calls.map((c) => c.matchId)).toEqual(['b'])
    expect((await ann.del()).body).toEqual({ calls: [] })
    expect(await kv.get(`calls:${ann.id}`)).toBeNull()
  })

  it('refuses a call once the match has started, and what is not a call', async () => {
    const late = await ann.post(call({ kickoffUtc: new Date(Date.now() - 1000).toISOString() }))
    expect([late.status, late.body.type]).toEqual([409, problemType('started')])
    for (const c of [null, 'x', [], call({ p: { home: 50, away: 20 } }), call({ kickoffUtc: 'soon' }), call({ home: 'A'.repeat(201) }), call({ matchId: { a: 1 } })]) {
      expect((await ann.post(c)).status).toBe(400)
    }
    expect((await ann.add('x')).status).toBe(400)
    expect((await ann.add(Array(MAX_CALLS + 1).fill(call()))).status).toBe(400)
  })

  it('adds the results of the kept days, and keeps them when those days are gone', async () => {
    await ann.add([before()])
    expect((await ann.get()).body.calls[0]).toMatchObject({ outcome: 'home', score: '2-1' })
    expect((await db.getCalls(ann.id))[0]).toMatchObject({ outcome: 'home', score: '2-1' })
  })

  it('still shows the calls when the match lists cannot be read', async () => {
    await ann.add([before()])
    slates = async () => { throw new Error('redis gone') }
    const res = await ann.get()
    expect(res.status).toBe(200)
    expect(res.body.calls).toHaveLength(1)
  })

  it('takes a browser’s calls once, with the account’s own kept and the results they had', async () => {
    await ann.post(call())
    const mine = [call({ at: new Date().toISOString(), p: { home: 0, draw: 0, away: 100 } }), before({ date: '2026-01-02', kickoffUtc: '2026-01-02T15:00:00.000Z', at: '2026-01-02T09:00:00.000Z', outcome: 'draw', score: '1-1' })]
    await ann.add(mine)
    const { calls } = (await ann.add(mine)).body
    expect(calls.map((c) => [c.matchId, c.p.away, c.outcome])).toEqual([['ars-che', 20, 'draw'], ['lee-hul', 20, undefined]])
  })

  it('does not say calls were taken when the account went at that moment (iteration 212)', async () => {
    db.updateCalls = async () => null
    for (const res of [await ann.add([before()]), await ann.post(call()), await ann.del()]) expect(res.status).toBe(401)
  })

  it('keeps two changes made at once, on two server processes', async () => {
    const db2 = createDb(kv, { log: { warn: () => {} } })
    const named = (i) => ({ ...call({ matchId: `m${i}`, home: `Xteam${i}`, away: `Yteam${i}` }), at: new Date().toISOString() })
    await Promise.all([0, 1, 2, 3].map((i) => (i % 2 ? db : db2).updateCalls(ann.id, (l) => [...l, named(i)])))
    expect((await db.getCalls(ann.id)).map((c) => c.matchId).sort()).toEqual(['m0', 'm1', 'm2', 'm3'])
  })

  it('goes with the account, also when one is being saved at that moment', async () => {
    const db2 = createDb(kv, { log: { warn: () => {} } })
    await ann.post(call())
    await Promise.all([db2.updateCalls(ann.id, (l) => [...l, { ...call({ matchId: 'b' }), at: new Date().toISOString() }]), db.deleteUser(ann.id)])
    expect(await kv.get(`calls:${ann.id}`)).toBeNull()
    expect(await kv.get(`user:${ann.id}`)).toBeNull()
    expect(await db.updateCalls(ann.id, (l) => [...l, { ...call(), at: new Date().toISOString() }])).toBeNull()
    expect(await kv.get(`calls:${ann.id}`)).toBeNull()
  })
})
