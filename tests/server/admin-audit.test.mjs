// B-31-a: admin changes were only log lines on stdout. Each change of a user, a source or a
// setting, and each refresh an admin starts, is now an audit entry in the database: who, when,
// what, and the value before and after. GET /api/admin/audit lists them, newest first.
import { describe, it, expect, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'
import { createRefresher } from '../../server/refresh.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'

const H = { 'X-Requested-With': 'BetPredict' }
const PW = 'correct horse battery'

async function setup({ log = () => {}, dbOverride = null } = {}) {
  const db = createDb(memoryKv(), { log: { warn: () => {} } })
  const store = { listDates: async () => [], getSlate: async () => null, getSlates: async () => [], ping: async () => true }
  const spawn = vi.fn(() => Object.assign(new EventEmitter(), { pid: 1 }))
  const refresher = createRefresher({ spawn, command: 'node', args: ['fetch.mjs'] })
  const app = createApp({ store, db: dbOverride ? dbOverride(db) : db, log, refresher, cacheTtlMs: 0 })
  const signUp = async (email, role) => {
    const res = await request(app).post('/api/auth/register').set(H).send({ email, password: PW })
    if (role) await db.updateUser(res.body.user.id, { role })
    return { cookie: res.headers['set-cookie'][0].split(';')[0], id: res.body.user.id }
  }
  const admin = await signUp('admin@example.com', 'admin')
  const user = await signUp('user@example.com')
  const as = (who) => ({
    get: (p) => request(app).get(p).set('Cookie', who.cookie),
    put: (p, b) => request(app).put(p).set(H).set('Cookie', who.cookie).send(b),
    patch: (p, b) => request(app).patch(p).set(H).set('Cookie', who.cookie).send(b),
    post: (p, b) => request(app).post(p).set(H).set('Cookie', who.cookie).send(b),
  })
  return { app, db, admin, user, as }
}

describe('B-31-a admin audit log', () => {
  it('records a user change with the values before and after', async () => {
    const { as, admin, user } = await setup()
    expect((await as(admin).patch(`/api/admin/users/${user.id}`, { role: 'admin', disabled: true })).status).toBe(200)
    const res = await as(admin).get('/api/admin/audit')
    expect(res.status).toBe(200)
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.body).toHaveLength(1)
    const [e] = res.body
    expect(e).toMatchObject({
      by: admin.id, action: 'user.update', target: user.id,
      before: { role: 'user', disabled: false }, after: { role: 'admin', disabled: true },
    })
    expect(Date.parse(e.at)).toBeGreaterThan(Date.now() - 60_000)
    expect(typeof e.id).toBe('string')
    // The response names the users by their current email; the stored trail keeps ids only.
    expect(e).toMatchObject({ byEmail: 'admin@example.com', targetEmail: 'user@example.com' })
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|scrypt/)
  })

  it('stores ids only, and a deleted user shows as an id', async () => {
    const { as, admin, user, db } = await setup()
    await as(admin).patch(`/api/admin/users/${user.id}`, { disabled: true })
    expect(JSON.stringify(await db.listAdminActions())).not.toMatch(/@example\.com/)
    await db.deleteUser(user.id)
    const [e] = (await as(admin).get('/api/admin/audit')).body
    expect(e.target).toBe(user.id)
    expect(e.targetEmail).toBeNull()
  })

  it('records settings and source changes, and a refresh started by an admin', async () => {
    const { as, admin } = await setup()
    await as(admin).put('/api/admin/settings', { 'assistant.ratePerMin': 7, 'assistant.enabled': false })
    await as(admin).put('/api/admin/sources/sk', { enabled: false })
    expect((await as(admin).post('/api/admin/refresh', {})).status).toBe(202)
    const list = (await as(admin).get('/api/admin/audit')).body
    expect(list.map((e) => e.action)).toEqual(['refresh.start', 'source.update', 'settings.update']) // newest first
    const [refresh, source, settings] = list
    expect(settings.before).toEqual({ 'assistant.ratePerMin': null, 'assistant.enabled': true })
    expect(settings.after).toEqual({ 'assistant.ratePerMin': 7, 'assistant.enabled': false })
    expect(source).toMatchObject({ target: 'sk', before: { enabled: true }, after: { enabled: false } })
    expect(refresh).toMatchObject({ by: admin.id, target: null, targetEmail: null })
    expect(source.targetEmail).toBeNull() // not a user
    for (const e of list) expect(e.by).toBe(admin.id)
  })

  it('records nothing for a rejected or failed change', async () => {
    const { as, admin, user } = await setup()
    await as(admin).patch(`/api/admin/users/${user.id}`, { role: 'emperor' }) // 400
    await as(admin).patch(`/api/admin/users/${admin.id}`, { disabled: true }) // 400 self_change
    await as(admin).patch('/api/admin/users/nobody', { disabled: true }) // 404
    await as(admin).put('/api/admin/settings', { 'assistant.ratePerMin': 'lots' }) // 400
    await as(admin).put('/api/admin/sources/sk', { enabled: 'no' }) // 400
    expect((await as(admin).get('/api/admin/audit')).body).toEqual([])
  })

  it('is for admins only', async () => {
    const { app, as, user } = await setup()
    expect((await request(app).get('/api/admin/audit')).status).toBe(401)
    expect((await as(user).get('/api/admin/audit')).status).toBe(403)
  })

  it('takes a limit (1–200, default 50)', async () => {
    const { as, admin } = await setup()
    for (const enabled of [false, true, false]) await as(admin).put('/api/admin/sources/sk', { enabled })
    expect((await as(admin).get('/api/admin/audit?limit=2')).body).toHaveLength(2)
    expect((await as(admin).get('/api/admin/audit?limit=0')).body).toHaveLength(1)
    expect((await as(admin).get('/api/admin/audit?limit=abc')).body).toHaveLength(3)
  })

  it('if the trail cannot be written, the change stands and the entry goes to the error log', async () => {
    const lines = []
    const log = (level, msg, meta) => lines.push({ level, msg, meta })
    const { as, admin, user, db } = await setup({
      log,
      dbOverride: (d) => ({ ...d, recordAdminAction: async () => { throw new Error('redis down') } }),
    })
    const res = await as(admin).patch(`/api/admin/users/${user.id}`, { disabled: true })
    expect(res.status).toBe(200)
    expect((await db.getUser(user.id)).disabled).toBe(true)
    const failed = lines.find((l) => l.msg === 'admin_audit_failed')
    expect(failed?.level).toBe('error')
    expect(failed.meta).toMatchObject({ entry: { by: admin.id, action: 'user.update', target: user.id, after: { disabled: true } } })
  })
})
