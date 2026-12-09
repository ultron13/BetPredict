// B-40: failed sign-ins and password checks are security events (OWASP A09). One `auth_failed`
// warn line per failure, with a reason, the action, the client address and the request id, and
// never the email, password or code; and a counter `bp_auth_failures_total{reason}`.
import { describe, it, expect } from 'vitest'
import request from 'supertest'
import { randomBytes } from 'node:crypto'
import * as OTPAuth from 'otpauth'
import { createApp } from '../../server/app.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'

const H = { 'X-Requested-With': 'BetPredict' }
const EMAIL = 'someone@example.com'
const PW = 'correct horse battery'
const WRONG = 'wrong horse battery!'
const TOKEN = 'metrics-token-for-tests-0123456789'
const codeFor = (secret) => new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret), digits: 6, period: 30, algorithm: 'SHA1' }).generate()

async function setup({ loginLimitPerWindow = 1000 } = {}) {
  const lines = []
  const log = (level, msg, fields = {}) => lines.push({ level, msg, ...fields })
  const db = createDb(memoryKv(), { log: { warn: () => {} } })
  const store = { listDates: async () => [], getSlate: async () => null, getSlates: async () => [], ping: async () => true }
  const app = createApp({ store, db, log, mfaKey: randomBytes(32), loginLimitPerWindow, metricsToken: TOKEN })
  const reg = await request(app).post('/api/auth/register').set(H).send({ email: EMAIL, password: PW })
  const cookie = reg.headers['set-cookie'][0].split(';')[0]
  const login = (b) => request(app).post('/api/auth/login').set(H).send({ email: EMAIL, password: PW, ...b })
  const post = (p, b) => request(app).post(p).set(H).set('Cookie', cookie).send(b)
  const failures = () => lines.filter((l) => l.msg === 'auth_failed')
  const counter = async (reason) => {
    const res = await request(app).get('/api/metrics').set('Authorization', `Bearer ${TOKEN}`)
    const m = res.text.match(new RegExp(`^bp_auth_failures_total\\{reason="${reason}"\\} (\\d+)$`, 'm'))
    return m ? Number(m[1]) : null
  }
  return { app, db, id: reg.body.user.id, login, post, failures, counter, lines }
}

/** No secret material in any log line. */
function expectClean(lines, ...secrets) {
  const text = JSON.stringify(lines)
  for (const s of [EMAIL, PW, WRONG, ...secrets]) expect(text).not.toContain(s)
}

describe('B-40 failed sign-ins are security events', () => {
  it('starts every reason at 0, so an alert on the rate works from the first scrape', async () => {
    const t = await setup()
    for (const r of ['credentials', 'code', 'disabled', 'throttled']) expect(await t.counter(r)).toBe(0)
  })

  it('logs a wrong password and an unknown email the same way, with the address and request id', async () => {
    const t = await setup()
    expect((await t.login({ password: WRONG })).status).toBe(401)
    expect((await t.login({ email: 'nobody@example.com', password: WRONG })).status).toBe(401)
    const f = t.failures()
    expect(f).toHaveLength(2)
    for (const l of f) {
      expect(l).toMatchObject({ level: 'warn', reason: 'credentials', action: 'login' })
      expect(l.ip).toMatch(/127\.0\.0\.1|::1/)
      expect(typeof l.requestId).toBe('string')
      expect(l).not.toHaveProperty('userId') // would tell which emails are registered
    }
    expect(await t.counter('credentials')).toBe(2)
    expectClean(t.lines, 'nobody@example.com')
  })

  it('logs a disabled account and a throttled attempt', async () => {
    const t = await setup({ loginLimitPerWindow: 2 })
    await t.db.updateUser(t.id, { disabled: true })
    expect((await t.login({})).status).toBe(403)
    await t.login({ password: WRONG })
    expect((await t.login({ password: WRONG })).status).toBe(429)
    expect(t.failures().map((l) => l.reason)).toEqual(['disabled', 'credentials', 'throttled'])
    expect(t.failures()[0]).toMatchObject({ action: 'login', userId: t.id })
    expect(await t.counter('throttled')).toBe(1)
    expect(await t.counter('disabled')).toBe(1)
    expectClean(t.lines)
  })

  it('logs a wrong second-factor code with the user id, and not the code', async () => {
    const t = await setup()
    const s = await t.post('/api/auth/mfa/setup', { password: PW })
    expect((await t.post('/api/auth/mfa/enable', { code: '000000' })).status).toBe(400)
    await t.post('/api/auth/mfa/enable', { code: codeFor(s.body.secret) })
    expect((await t.login({})).status).toBe(401) // mfa_required is the normal second step, not a failure
    expect((await t.login({ code: '123456' })).status).toBe(401)
    expect(t.failures().map((l) => [l.reason, l.action])).toEqual([['code', 'mfa_enable'], ['code', 'login']])
    expect(t.failures()[1]).toMatchObject({ userId: t.id })
    expect(await t.counter('code')).toBe(2)
    expectClean(t.lines, s.body.secret, '123456', '000000')
  })

  it('logs a wrong password on the account routes (a stolen session guessing the password)', async () => {
    const t = await setup()
    expect((await t.post('/api/auth/password', { currentPassword: WRONG, newPassword: 'another long password' })).status).toBe(401)
    expect((await t.post('/api/auth/mfa/setup', { password: WRONG })).status).toBe(401)
    expect(t.failures().map((l) => [l.reason, l.action, l.userId])).toEqual([['credentials', 'password_change', t.id], ['credentials', 'mfa_setup', t.id]])
    expectClean(t.lines, 'another long password')
  })
})
