// Iteration 136: accepting the terms, off until the legal pages are published.
import { describe, it, expect } from 'vitest'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { problemType } from '../../shared/problem.mjs'

const store = { listDates: async () => [], getSlate: async () => null, getSlates: async () => [], ping: async () => true }
const H = { 'X-Requested-With': 'BetPredict' }
const PW = 'correct horse battery'
const V1 = '2027-01-01'
const V2 = '2027-06-01'

function server(/** @type {string | null | undefined} */ termsVersion, db = createDb(memoryKv(), { log: { warn: () => {} } })) {
  const app = createApp({ store, db, log: () => {}, termsVersion, registerLimitPerWindow: 100 })
  const post = (/** @type {string} */ path, /** @type {object} */ body, cookie = '') => request(app).post(path).set(H).set('Cookie', cookie).send(body)
  const signUp = (/** @type {object} */ extra = {}, email = 'ann@example.com') => post('/api/auth/register', { email, password: PW, ...extra })
  const session = async (/** @type {string} */ cookie) => (await request(app).get('/api/auth/session').set('Cookie', cookie)).body.user
  return { app, db, post, signUp, session }
}
const cookieOf = (/** @type {import('supertest').Response} */ res) => String([res.headers['set-cookie']].flat()[0]).split(';')[0] ?? ''

describe('before the terms are published', () => {
  it('nobody is asked, and nothing is recorded', async () => {
    const s = server(undefined)
    const res = await s.signUp({ acceptTerms: V1 })
    expect(res.status).toBe(201)
    expect(res.body.user.termsDue).toBeUndefined()
    expect((await s.db.getUser(res.body.user.id))?.terms).toBeUndefined()
    const r = await s.post('/api/auth/terms', { acceptTerms: V1 }, cookieOf(res))
    expect([r.status, r.body.type]).toEqual([409, problemType('terms_not_published')])
  })
})

describe('once published', () => {
  it('a new account must accept the current version, which is recorded with the time', async () => {
    const s = server(V1)
    for (const acceptTerms of [undefined, '', true, 1]) {
      const r = await s.signUp({ acceptTerms })
      expect([r.status, r.body.field], String(acceptTerms)).toEqual([400, 'acceptTerms'])
    }
    expect((await s.signUp({ acceptTerms: '2026-01-01' })).body.type).toBe(problemType('terms_changed'))
    expect(await s.db.getUserByEmail('ann@example.com')).toBeNull() // no account from a refused sign-up
    const ok = await s.signUp({ acceptTerms: V1 })
    expect(ok.status).toBe(201)
    expect(ok.body.user.termsDue).toBeUndefined()
    expect((await s.db.getUser(ok.body.user.id))?.terms).toEqual([{ version: V1, at: expect.stringMatching(/^\d{4}-.*Z$/) }])
  })

  it('an account from before is asked, and again when the terms change; every acceptance is kept', async () => {
    const before = server(null)
    const reg = await before.signUp()
    const cookie = cookieOf(reg)
    const id = reg.body.user.id
    const first = server(V1, before.db)
    expect((await first.session(cookie)).termsDue).toBe('first')
    expect((await first.post('/api/auth/terms', { acceptTerms: V1 })).status).toBe(401)
    expect((await first.post('/api/auth/terms', {}, cookie)).body.field).toBe('acceptTerms')
    expect((await first.post('/api/auth/terms', { acceptTerms: V1 }, cookie)).body.user.termsDue).toBeUndefined()
    await first.post('/api/auth/terms', { acceptTerms: V1 }, cookie) // twice: one record
    expect((await first.session(cookie)).termsDue).toBeUndefined()

    const later = server(V2, before.db)
    expect((await later.session(cookie)).termsDue).toBe('changed')
    // A page opened before the change cannot accept terms its reader never saw.
    const stale = await later.post('/api/auth/terms', { acceptTerms: V1 }, cookie)
    expect([stale.status, stale.body.type]).toEqual([409, problemType('terms_changed')])
    expect((await later.post('/api/auth/terms', { acceptTerms: V2 }, cookie)).status).toBe(200)
    expect((await before.db.getUser(id))?.terms?.map((t) => t.version)).toEqual([V1, V2])

    const file = await later.post('/api/auth/export', { password: PW }, cookie)
    expect(file.body.account.termsAccepted.map((/** @type {{ version: string }} */ t) => t.version)).toEqual([V1, V2])
  })
})
