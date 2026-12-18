// Phase 4: self-exclusion enforced by the API (server/auth.mjs, server/app.mjs).
import { describe, it, expect } from 'vitest'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'
import { SESSION_COOKIE } from '../../server/auth.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { slate } from '../fixtures.mjs'

const s = slate('2026-12-02')
const store = { listDates: async () => ['2026-12-02'], getSlate: async () => s, getSlates: async () => [s], ping: async () => true }
const H = { 'X-Requested-With': 'BetPredict' }
const PW = 'correct horse battery'

async function signedIn(role = 'user') {
  const db = createDb(memoryKv(), { log: { warn: () => {} } })
  const logs = []
  const app = createApp({ store, db, log: (level, msg, extra = {}) => logs.push({ level, msg, ...extra }), metricsToken: 't' })
  const res = await request(app).post('/api/auth/register').set(H).send({ email: 'ann@example.com', password: PW })
  if (role === 'admin') await db.updateUser(res.body.user.id, { role: 'admin' })
  const cookie = res.headers['set-cookie'].find((c) => c.startsWith(`${SESSION_COOKIE}=`)).split(';')[0]
  const as = (req) => req.set(H).set('Cookie', cookie)
  return { app, db, logs, as, id: res.body.user.id }
}

describe('POST /api/auth/self-exclusion', () => {
  it('starts a break that only grows, and the account view shows it', async () => {
    const { app, as, logs } = await signedIn()
    const t0 = Date.now()
    const res = await as(request(app).post('/api/auth/self-exclusion')).send({ period: '7d', confirm: true })
    expect(res.status).toBe(200)
    const until = Date.parse(res.body.user.excludedUntil)
    expect(until - t0).toBeGreaterThanOrEqual(7 * 864e5 - 1000)
    expect(until - t0).toBeLessThan(7 * 864e5 + 60_000)
    // A shorter period keeps the longer break; a longer one extends it.
    expect((await as(request(app).post('/api/auth/self-exclusion')).send({ period: '24h', confirm: true })).body.user.excludedUntil).toBe(res.body.user.excludedUntil)
    const longer = await as(request(app).post('/api/auth/self-exclusion')).send({ period: '30d', confirm: true })
    expect(Date.parse(longer.body.user.excludedUntil)).toBeGreaterThan(until)
    expect((await as(request(app).get('/api/auth/session'))).body.user.excludedUntil).toBe(longer.body.user.excludedUntil)
    expect(logs.some((l) => l.msg === 'self_exclusion_set' && l.period === '7d')).toBe(true)
  })

  it('needs a known period, an explicit confirmation and a signed-in user', async () => {
    const { app, as } = await signedIn()
    for (const body of [{ period: '2h', confirm: true }, { confirm: true }]) {
      const res = await as(request(app).post('/api/auth/self-exclusion')).send(body)
      expect(res.status).toBe(400)
      expect(res.body).toMatchObject({ error: 'invalid_request', field: 'period' })
    }
    expect((await as(request(app).post('/api/auth/self-exclusion')).send({ period: '24h', confirm: 'yes' })).body.field).toBe('confirm')
    expect((await request(app).post('/api/auth/self-exclusion').set(H).send({ period: '24h', confirm: true })).status).toBe(401)
  })
})

describe('enforcement', () => {
  it('refuses the excluded account every prediction, accumulator and assistant route', async () => {
    const { app, as } = await signedIn()
    expect((await as(request(app).get('/api/slate'))).status).toBe(200)
    await as(request(app).post('/api/auth/self-exclusion')).send({ period: '24h', confirm: true })
    for (const path of ['/api/slate', '/api/stats', '/api/backtest', '/api/dates', '/api/accumulators', '/api/conversations', '/api/assistant']) {
      const res = await as(request(app).get(path))
      expect(res.status, path).toBe(403)
      expect(res.body, path).toMatchObject({ error: 'self_excluded', status: 403, until: expect.any(String) })
      expect(res.headers['cache-control'], path).toBe('no-store')
    }
    expect((await as(request(app).post('/api/accumulators')).send({ legs: [] })).body.error).toBe('self_excluded')
  })

  it('keeps the account, health and support routes open, and the public site for signed-out visitors', async () => {
    const { app, as } = await signedIn()
    await as(request(app).post('/api/auth/self-exclusion')).send({ period: '24h', confirm: true })
    expect((await as(request(app).get('/api/auth/session'))).status).toBe(200)
    expect((await as(request(app).get('/api/live'))).status).toBe(200)
    expect((await as(request(app).get('/api/health'))).body.error).not.toBe('self_excluded')
    expect((await as(request(app).get('/api/metrics')).set('Authorization', 'Bearer t')).status).toBe(200)
    expect((await request(app).get('/api/slate')).status).toBe(200) // no session: the public site
    expect((await as(request(app).post('/api/auth/logout'))).status).toBe(204)
  })

  it('ends by itself, and administrators keep the admin console', async () => {
    const { app, db, as, id } = await signedIn('admin')
    await as(request(app).post('/api/auth/self-exclusion')).send({ period: '24h', confirm: true })
    expect((await as(request(app).get('/api/stats'))).status).toBe(403)
    expect((await as(request(app).get('/api/admin/users'))).status).toBe(200)
    await db.updateUser(id, { excludedUntil: new Date(Date.now() - 1000).toISOString() }) // the break is over
    expect((await as(request(app).get('/api/stats'))).status).toBe(200)
    expect((await as(request(app).get('/api/auth/session'))).body.user.excludedUntil).toBeUndefined()
  })

  it('the database validates the field', async () => {
    const { db, id } = await signedIn()
    await expect(db.updateUser(id, { excludedUntil: 'soon' })).rejects.toThrow(/excludedUntil/)
    const u = await db.updateUser(id, { excludedUntil: '2030-01-01T00:00:00Z' })
    expect(u).toMatchObject({ excludedUntil: '2030-01-01T00:00:00.000Z', excludedAt: expect.any(String) })
    expect((await db.updateUser(id, { excludedUntil: null })).excludedUntil).toBeUndefined()
  })
})
