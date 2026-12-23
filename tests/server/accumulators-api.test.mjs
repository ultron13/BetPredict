// B4: saved accumulators API (TEST.md ACC-01..05).
import { describe, it, expect, beforeEach } from 'vitest'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'
import { categories, sizeCategory, view } from '../../server/accumulators.mjs'
import { createDb, memoryKv, MAX_SAVED_PER_USER } from '../../scripts/lib/db.mjs'
import { selectionKey } from '../../shared/slip.mjs'
import { match, slate } from '../fixtures.mjs'
import { problemType } from '../../shared/problem.mjs'

const H = { 'X-Requested-With': 'BetPredict' }
const PW = 'correct horse battery'
// Saturday 5 Dec 2026: Arsenal v Chelsea finished 2-1; Leeds v Hull is still to play.
const D = '2026-12-05'
const day = slate(D, [{ key: 'football', name: 'Football', icon: '⚽', count: 2, matches: [
  match({ id: 'ars-che', result: { status: 'won', score: '2-1' } }),
  match({ id: 'lee-hul', home: 'Leeds', away: 'Hull' }),
] }])
const leg = (o = {}) => ({ date: D, sport: 'football', matchId: 'ars-che', home: 'Arsenal', away: 'Chelsea', market: 'Match Result', pick: 'Arsenal to win', odds: 2, oddsKind: 'bookmaker', prob: 0.5, ...o })

function setup() {
  const db = createDb(memoryKv(), { log: { warn: () => {} } })
  const store = { listDates: async () => [D], getSlate: async () => day, getSlates: async () => [day], ping: async () => true }
  const app = createApp({ store, db, log: () => {} })
  return { app, db }
}
async function signUp(app, email) {
  const res = await request(app).post('/api/auth/register').set(H).send({ email, password: PW })
  return res.headers['set-cookie'][0].split(';')[0]
}

describe('saved accumulators API', () => {
  let app
  let db
  let ann
  let bob
  beforeEach(async () => {
    ({ app, db } = setup())
    ann = await signUp(app, 'ann@example.com')
    bob = await signUp(app, 'bob@example.com')
  })
  const as = (cookie) => ({
    get: (p) => request(app).get(p).set('Cookie', cookie),
    post: (p, b) => request(app).post(p).set(H).set('Cookie', cookie).send(b),
    put: (p, b) => request(app).put(p).set(H).set('Cookie', cookie).send(b),
    del: (p) => request(app).delete(p).set(H).set('Cookie', cookie),
  })

  it('needs a signed-in user and the CSRF header', async () => {
    expect((await request(app).get('/api/accumulators')).status).toBe(401)
    expect((await request(app).post('/api/accumulators').set(H).send({ legs: [] })).status).toBe(401)
    expect((await request(app).post('/api/accumulators').set('Cookie', ann).send({ legs: [] })).status).toBe(403)
  })

  it('ACC-01 saves the sanitised slip and recomputes odds; client totals are ignored', async () => {
    const res = await as(ann).post('/api/accumulators', {
      name: '  Saturday  ', stake: 100, currency: 'R', legs: [leg(), leg({ matchId: 'lee-hul', home: 'Leeds', away: 'Hull', pick: 'Leeds to win', odds: 3 })],
      combinedOdds: 999, returns: 1e6, ownerId: 'someone-else', results: { x: 'won' }, chance: 0.99,
    })
    expect(res.status).toBe(201)
    expect(res.body).toMatchObject({ name: 'Saturday', stake: 100, currency: 'R', source: 'custom', results: {} })
    expect(res.body.summary).toMatchObject({ combinedOdds: 6, returns: 600, legs: 2 }) // 2 × 3, not 999
    expect(res.body.chance).toBeUndefined()
    expect(res.body.combinedOdds).toBeUndefined()
    expect(res.body.ownerId).toBeUndefined()
    expect(res.body.legs[0].key).toBe(`${D}|football|ars-che|Match Result|Arsenal to win`)
    expect((await as(ann).post('/api/accumulators', [1])).status).toBe(400)
  })

  it('ACC-02 list and get are owner-only; another user\'s id is 404', async () => {
    const a = (await as(ann).post('/api/accumulators', { legs: [leg()] })).body
    const b = (await as(bob).post('/api/accumulators', { legs: [leg()] })).body
    expect((await as(ann).get('/api/accumulators')).body.map((x) => x.id)).toEqual([a.id])
    expect((await as(bob).get('/api/accumulators')).body.map((x) => x.id)).toEqual([b.id])
    expect((await as(bob).get(`/api/accumulators/${a.id}`)).status).toBe(404)
    expect((await as(bob).put(`/api/accumulators/${a.id}`, { name: 'mine now' })).status).toBe(404)
    expect((await as(bob).del(`/api/accumulators/${a.id}`)).status).toBe(404)
    expect((await as(bob).post(`/api/accumulators/${a.id}/duplicate`)).status).toBe(404)
    expect((await as(ann).get('/api/accumulators/does-not-exist')).status).toBe(404) // same answer as someone else's
    expect((await as(ann).get(`/api/accumulators/${a.id}`)).body.name).toBe('')
  })

  it('ACC-03 edits, deletes and duplicates', async () => {
    const a = (await as(ann).post('/api/accumulators', { name: 'One', legs: [leg()], stake: 10, placedAt: '2026-12-05T09:00:00.000Z' })).body
    const up = await as(ann).put(`/api/accumulators/${a.id}`, { name: 'Two', stake: 20, legs: [leg(), leg({ matchId: 'lee-hul', home: 'Leeds', away: 'Hull', pick: 'Draw', odds: 3.2 })], results: { forged: 'won' }, source: 'betpredict' })
    expect(up.status).toBe(200)
    expect(up.body).toMatchObject({ id: a.id, name: 'Two', stake: 20, source: 'custom', placedAt: '2026-12-05T09:00:00.000Z' })
    expect(up.body.summary.combinedOdds).toBe(6.4)
    expect((await as(ann).put(`/api/accumulators/${a.id}`, 'x')).status).toBe(400)

    const dup = await as(ann).post(`/api/accumulators/${a.id}/duplicate`)
    expect(dup.status).toBe(201)
    expect(dup.body).toMatchObject({ name: 'Two (copy)', placedAt: null, cashOut: null, stake: 20 })
    expect(dup.body.id).not.toBe(a.id)
    expect(dup.body.legs).toHaveLength(2)

    expect((await as(ann).del(`/api/accumulators/${a.id}`)).status).toBe(204)
    expect((await as(ann).get(`/api/accumulators/${a.id}`)).status).toBe(404)
    expect((await as(ann).get('/api/accumulators')).body.map((x) => x.id)).toEqual([dup.body.id])
  })

  it('B-04-4 PUT with ifRev: 409 conflict with the current version when stale; without ifRev it applies as before', async () => {
    const a = (await as(ann).post('/api/accumulators', { name: 'One', legs: [leg()] })).body
    expect(a.rev).toBe(1)
    const ok = await as(ann).put(`/api/accumulators/${a.id}`, { name: 'Two', legs: [leg()], ifRev: 1 })
    expect(ok.status).toBe(200)
    expect(ok.body.rev).toBe(2)
    const stale = await as(ann).put(`/api/accumulators/${a.id}`, { name: 'Three', legs: [leg()], ifRev: 1 })
    expect(stale.status).toBe(409)
    expect(stale.body).toMatchObject({ type: problemType('conflict'), current: { id: a.id, name: 'Two', rev: 2 } })
    expect(stale.body.current.ownerId).toBeUndefined()
    expect((await as(ann).get(`/api/accumulators/${a.id}`)).body.name).toBe('Two')
    expect((await as(ann).put(`/api/accumulators/${a.id}`, { name: 'Four', legs: [leg()], ifRev: 'x' })).status).toBe(400)
    expect((await as(ann).put(`/api/accumulators/${a.id}`, { name: 'Five', legs: [leg()] })).body).toMatchObject({ name: 'Five', rev: 3 })
  })

  it('ACC-05 grades from settled slates and stores final results so they outlive the slate', async () => {
    const won = (await as(ann).post('/api/accumulators', { legs: [leg()], stake: 10, placedAt: '2026-12-05T09:00:00.000Z' })).body
    expect(won).toMatchObject({ status: 'won', grades: ['won'], returns: 20, profit: 10 })
    const lost = (await as(ann).post('/api/accumulators', { legs: [leg({ pick: 'Chelsea to win', odds: 4 })], stake: 10 })).body
    expect(lost).toMatchObject({ status: 'lost', returns: 0, profit: -10 })
    const pending = (await as(ann).post('/api/accumulators', { legs: [leg(), leg({ matchId: 'lee-hul', home: 'Leeds', away: 'Hull', pick: 'Leeds to win' })] })).body
    expect(pending).toMatchObject({ status: 'pending', grades: ['won', 'pending'] })
    const voided = (await as(ann).post('/api/accumulators', { legs: [leg({ market: 'Both Teams To Score', pick: 'Maybe' })] })).body
    expect(voided.status).toBe('void')

    // Reading stores the final leg result; it then survives the slate leaving the window.
    await as(ann).get('/api/accumulators')
    expect((await db.getAccumulator((await db.getUserByEmail('ann@example.com')).id, won.id)).results).toEqual({ [won.legs[0].key]: 'won' })
    expect(view(await db.getAccumulator((await db.getUserByEmail('ann@example.com')).id, won.id), new Map()).status).toBe('won')
  })

  it('ACC-04 categories and filtering', async () => {
    expect([1, 3, 4, 6, 7, 30].map(sizeCategory)).toEqual(['low-leg', 'low-leg', 'medium', 'medium', 'high-variance', 'high-variance'])
    const sat = leg({ date: '2026-12-05' })
    const sun = leg({ date: '2026-12-06', matchId: 'x' })
    const mon = leg({ date: '2026-12-07', matchId: 'y' })
    expect(categories({ legs: [sat] })).toEqual(['low-leg', 'daily', 'weekend', 'custom'])
    expect(categories({ legs: [sat, sun] })).toEqual(['low-leg', 'weekend', 'custom'])
    expect(categories({ legs: [sat, sun, mon] })).toEqual(['low-leg', 'custom'])
    expect(categories({ legs: Array.from({ length: 5 }, (_, i) => leg({ date: '2026-12-07', matchId: `m${i}` })), source: 'betpredict' })).toEqual(['medium', 'daily', 'betpredict'])
    expect(categories({ legs: [] })).toEqual(['low-leg', 'custom'])

    await as(ann).post('/api/accumulators', { legs: [sat] })
    await as(ann).post('/api/accumulators', { legs: [sat, sun, mon, leg({ date: '2026-12-07', matchId: 'z' })], source: 'betpredict' })
    expect((await as(ann).get('/api/accumulators?category=weekend')).body).toHaveLength(1)
    expect((await as(ann).get('/api/accumulators?category=medium')).body[0].categories).toEqual(['medium', 'betpredict'])
    expect((await as(ann).get('/api/accumulators?category=nope')).status).toBe(400)
  })

  it('imports browser items once each, skipping repeats, empty and malformed items', async () => {
    const items = [{ id: 'local1', name: 'Mine', legs: [leg()], placedAt: '2026-12-05T09:00:00.000Z' }, { id: 'local2', legs: [] }, null, { legs: [leg()] }]
    expect((await as(ann).post('/api/accumulators/import', { items })).body).toEqual({ imported: 1, skipped: 3 })
    expect((await as(ann).post('/api/accumulators/import', { items })).body).toEqual({ imported: 0, skipped: 4 }) // no duplicates
    const list = (await as(ann).get('/api/accumulators')).body
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ name: 'Mine', clientId: 'local1', placedAt: '2026-12-05T09:00:00.000Z' })
    expect((await as(ann).post('/api/accumulators/import', { items: 'x' })).status).toBe(400)
    expect((await as(ann).post('/api/accumulators/import', { items: Array(51).fill({}) })).status).toBe(400)
  })

  it('an import cannot bring its own results: the server grades it (iteration 92)', async () => {
    const pending = leg({ matchId: 'not-played' })
    const old = leg({ date: '2026-10-01', matchId: 'long-gone' })
    const items = [
      { id: 'forged', legs: [pending], stake: 10, results: { [selectionKey(pending)]: 'won' } },
      { id: 'forged-old', legs: [old], stake: 10, results: { [selectionKey(old)]: 'won' } },
      { id: 'really-won', legs: [leg()], stake: 10, results: { [selectionKey(leg())]: 'lost' } },
    ]
    expect((await as(ann).post('/api/accumulators/import', { items })).body).toEqual({ imported: 3, skipped: 0 })
    const list = /** @type {{ clientId: string, status: string, results: object, returns: number | null }[]} */ ((await as(ann).get('/api/accumulators')).body)
    const by = Object.fromEntries(list.map((a) => [a.clientId, a]))
    expect(by.forged).toMatchObject({ status: 'pending', results: {}, returns: null })
    expect(by['forged-old']).toMatchObject({ status: 'pending', results: {}, returns: null })
    expect(by['really-won']).toMatchObject({ status: 'won', results: { [selectionKey(leg())]: 'won' } })
  })

  it('caps saved accumulators per user', async () => {
    const userId = (await db.getUserByEmail('ann@example.com')).id
    for (let i = 0; i < MAX_SAVED_PER_USER; i++) await db.saveAccumulator(userId, { legs: [] })
    const res = await as(ann).post('/api/accumulators', { legs: [leg()] })
    expect(res.status).toBe(409)
    expect(res.body.type).toBe(problemType('limit'))
    const any = (await db.listAccumulators(userId, 1))[0]
    expect((await as(ann).post(`/api/accumulators/${any.id}/duplicate`)).status).toBe(409)
    expect((await as(ann).post('/api/accumulators/import', { items: [{ id: 'a', legs: [leg()] }, { id: 'b', legs: [leg()] }] })).body).toEqual({ imported: 0, skipped: 2 })
  })
})
