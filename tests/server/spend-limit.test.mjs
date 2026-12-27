// Iteration 155: the monthly limit kept in an account.
import { describe, it, expect } from 'vitest'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { publicUser } from '../../server/auth.mjs'

const store = { listDates: async () => [], getSlate: async () => null, getSlates: async () => [], ping: async () => true }
const PW = 'correct horse battery'

async function signedUp() {
  const db = createDb(memoryKv(), { log: { warn: () => {} } })
  /** @type {unknown[]} */
  const logged = []
  const app = createApp({ store, db, log: (...a) => { logged.push(a) } })
  let cookie = ''
  const post = (/** @type {string} */ path, /** @type {object} */ body) => request(app).post(path).set('X-Requested-With', 'BetPredict').set('Cookie', cookie).send(body)
  const res = await post('/api/auth/register', { email: 'ann@example.com', password: PW })
  cookie = String([res.headers['set-cookie']].flat()[0]).split(';')[0] ?? ''
  return { app, db, post, logged, id: res.body.user.id, session: async () => (await request(app).get('/api/auth/session').set('Cookie', cookie)).body.user }
}

describe('POST /api/auth/spend-limit', () => {
  it('needs an account', async () => {
    const { app } = await signedUp()
    expect((await request(app).post('/api/auth/spend-limit').set('X-Requested-With', 'BetPredict').send({ amount: 5, currency: 'R' })).status).toBe(401)
  })
  it('sets, reviews and removes the limit; the session and the download carry it, the logs do not', async () => {
    const s = await signedUp()
    expect((await s.session()).spendLimit).toBeUndefined()
    const set = await s.post('/api/auth/spend-limit', { amount: 4321.5, currency: 'R' })
    expect(set.body.user.spendLimit).toMatchObject({ amount: 4321.5, currency: 'R' })
    expect((await s.session()).spendLimit).toEqual(set.body.user.spendLimit)
    await new Promise((r) => setTimeout(r, 5))
    const kept = (await s.post('/api/auth/spend-limit', { reviewed: true })).body.user.spendLimit
    expect(kept.setAt).toBe(set.body.user.spendLimit.setAt)
    expect(kept.reviewedAt > kept.setAt).toBe(true)
    const file = await s.post('/api/auth/export', { password: PW })
    expect(JSON.parse(file.text ?? JSON.stringify(file.body)).account.monthlyLimit).toEqual(kept)
    expect(JSON.stringify(publicUser(/** @type {NonNullable<Awaited<ReturnType<typeof s.db.getUser>>>} */ (await s.db.getUser(s.id))))).not.toContain('4321')
    expect(JSON.stringify(s.logged)).not.toContain('4321')
    expect((await s.post('/api/auth/spend-limit', { remove: true })).body.user.spendLimit).toBeUndefined()
    // Nothing to review: no limit appears.
    expect((await s.post('/api/auth/spend-limit', { reviewed: true })).body.user.spendLimit).toBeUndefined()
  })
  it('refuses an unusable amount or currency and keeps the limit there was', async () => {
    const s = await signedUp()
    await s.post('/api/auth/spend-limit', { amount: 100, currency: '£' })
    for (const [body, field] of /** @type {[object, string][]} */ ([[{}, 'amount'], [{ amount: '5', currency: 'R' }, 'amount'], [{ amount: 0, currency: 'R' }, 'amount'], [{ amount: 5, currency: 'X' }, 'currency'], [{ amount: 5 }, 'currency']])) {
      const r = await s.post('/api/auth/spend-limit', body)
      expect([r.status, r.body.field], JSON.stringify(body)).toEqual([400, field])
    }
    expect((await s.session()).spendLimit).toMatchObject({ amount: 100, currency: '£' })
  })
})
