// B-31-b-1: a second sign-in factor (TOTP, RFC 6238) with recovery codes. Optional: an
// account without it signs in as before.
import { describe, it, expect, vi, afterEach } from 'vitest'
import request from 'supertest'
import { randomBytes } from 'node:crypto'
import * as OTPAuth from 'otpauth'
import { createApp } from '../../server/app.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { checkCode, encryptSecret, decryptSecret, newRecoveryCodes, hashRecoveryCode } from '../../server/mfa.mjs'
import { problemType } from '../../shared/problem.mjs'

const H = { 'X-Requested-With': 'BetPredict' }
const PW = 'correct horse battery'
const KEY = randomBytes(32)
const codeFor = (secret, timestamp = Date.now()) => new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret), digits: 6, period: 30, algorithm: 'SHA1' }).generate({ timestamp })

describe('B-31-b-1 TOTP checks', () => {
  // RFC 6238 Appendix B, SHA-1, secret "12345678901234567890": 94287082 at T=59 s, 07081804 at
  // T=1111111109 s. Six digits are the last six.
  const RFC = OTPAuth.Secret.fromLatin1('12345678901234567890').base32
  it('matches the RFC 6238 test vectors', () => {
    expect(checkCode(RFC, '287082', { now: 59_000 })).toEqual({ ok: true, step: 1 })
    expect(checkCode(RFC, '081804', { now: 1_111_111_109_000 })).toEqual({ ok: true, step: 37_037_036 })
  })
  it('accepts one step either side for clock drift, and nothing further', () => {
    const now = 1_111_111_109_000
    expect(checkCode(RFC, codeFor(RFC, now - 30_000), { now }).ok).toBe(true)
    expect(checkCode(RFC, codeFor(RFC, now + 30_000), { now }).ok).toBe(true)
    expect(checkCode(RFC, codeFor(RFC, now - 90_000), { now }).ok).toBe(false)
  })
  it('refuses a code from a step already used (replay), and malformed codes', () => {
    const now = 1_111_111_109_000
    const c = codeFor(RFC, now)
    const first = checkCode(RFC, c, { now })
    expect(first.ok).toBe(true)
    expect(checkCode(RFC, c, { now, lastStep: 'step' in first ? first.step : undefined })).toEqual({ ok: false, reason: 'replayed' })
    for (const bad of ['', '12345', '1234567', 'abcdef', null, 123456]) expect(checkCode(RFC, bad, { now }).ok).toBe(false)
  })
  it('encrypts the secret with AES-256-GCM: round trip, and a wrong key or a changed byte fails', () => {
    const blob = encryptSecret('JBSWY3DPEHPK3PXP', KEY)
    expect(blob).not.toContain('JBSWY3DPEHPK3PXP')
    expect(decryptSecret(blob, KEY)).toBe('JBSWY3DPEHPK3PXP')
    expect(() => decryptSecret(blob, randomBytes(32))).toThrow()
    const tampered = blob.slice(0, -2) + (blob.at(-2) === 'A' ? 'B' : 'A') + blob.at(-1)
    expect(() => decryptSecret(tampered, KEY)).toThrow()
  })
  it('makes 8 distinct recovery codes, stored only as hashes', () => {
    const codes = newRecoveryCodes()
    expect(codes).toHaveLength(8)
    expect(new Set(codes).size).toBe(8)
    for (const c of codes) expect(c).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/)
    expect(hashRecoveryCode(codes[0])).toMatch(/^[0-9a-f]{64}$/)
    expect(hashRecoveryCode(codes[0].toUpperCase().replace('-', ' '))).toBe(hashRecoveryCode(codes[0])) // typed loosely
  })
})

async function setup({ mfaKey = KEY, adminRequireMfa = false } = {}) {
  const db = createDb(memoryKv(), { log: { warn: () => {} } })
  const store = { listDates: async () => [], getSlate: async () => null, getSlates: async () => [], ping: async () => true }
  const app = createApp({ store, db, log: () => {}, mfaKey, adminRequireMfa, loginLimitPerWindow: 1000 })
  const reg = await request(app).post('/api/auth/register').set(H).send({ email: 'admin@example.com', password: PW })
  await db.updateUser(reg.body.user.id, { role: 'admin' })
  const cookie = reg.headers['set-cookie'][0].split(';')[0]
  const post = (p, b, c = cookie) => request(app).post(p).set(H).set('Cookie', c).send(b)
  const login = (b) => request(app).post('/api/auth/login').set(H).send({ email: 'admin@example.com', password: PW, ...b })
  return { app, db, id: reg.body.user.id, cookie, post, login }
}
/** Enrols the account; returns the secret and the recovery codes. */
async function enrol(t) {
  const s = await t.post('/api/auth/mfa/setup', { password: PW })
  expect(s.status).toBe(200)
  const e = await t.post('/api/auth/mfa/enable', { code: codeFor(s.body.secret) })
  expect(e.status).toBe(200)
  return { secret: s.body.secret, recovery: e.body.recoveryCodes, uri: s.body.uri }
}

describe('B-31-b-1 enrolment and sign-in with a second factor', () => {
  afterEach(() => { vi.useRealTimers() })
  it('enrols with the password and a first valid code, and the account shows it', async () => {
    const t = await setup()
    expect((await t.post('/api/auth/mfa/setup', { password: 'wrong' })).status).toBe(401)
    const { secret, recovery, uri } = await enrol(t)
    expect(secret).toMatch(/^[A-Z2-7]{32}$/)
    expect(uri).toMatch(/^otpauth:\/\/totp\/BetPredict:admin%40example\.com\?/)
    expect(recovery).toHaveLength(8)
    expect((await request(t.app).get('/api/auth/me').set('Cookie', t.cookie)).body.user.mfaEnabled).toBe(true)
    // Stored encrypted, recovery codes hashed.
    const raw = JSON.stringify(await t.db.getUser(t.id))
    expect(raw).not.toContain(secret)
    for (const c of recovery) expect(raw).not.toContain(c)
  })

  it('a wrong first code does not enable it', async () => {
    const t = await setup()
    await t.post('/api/auth/mfa/setup', { password: PW })
    const r = await t.post('/api/auth/mfa/enable', { code: '000000' })
    expect([r.status, r.body.type]).toEqual([400, problemType('invalid_code')])
    expect((await t.login({})).status).toBe(200) // still password only
  })

  it('sign-in then needs a code: none, wrong, right, replayed', async () => {
    const t = await setup()
    const { secret } = await enrol(t)
    const none = await t.login({})
    expect([none.status, none.body.type]).toEqual([401, problemType('mfa_required')])
    expect(none.headers['set-cookie']).toBeUndefined()
    const wrong = await t.login({ code: '000000' })
    expect([wrong.status, wrong.body.type]).toEqual([401, problemType('invalid_code')])
    expect(wrong.headers['set-cookie']).toBeUndefined()
    // A wrong password with a right code is still a wrong password (and does not say a code is needed).
    const badPw = await request(t.app).post('/api/auth/login').set(H).send({ email: 'admin@example.com', password: 'nope-nope-nope', code: codeFor(secret) })
    expect(badPw.body.type).toBe(problemType('invalid_credentials'))
    // The enrolment code's step was used; the next login waits for a fresh step in real use.
    // Here: a code for the next step (accepted as drift) signs in once, and not twice.
    const next = codeFor(secret, Date.now() + 30_000)
    const ok = await t.login({ code: next })
    expect(ok.status).toBe(200)
    expect(ok.headers['set-cookie'][0]).toMatch(/^bp_session=/)
    const replay = await t.login({ code: next })
    expect([replay.status, replay.body.type]).toEqual([401, problemType('invalid_code')])
  })

  it('a recovery code signs in once', async () => {
    const t = await setup()
    const { recovery } = await enrol(t)
    expect((await t.login({ code: recovery[0] })).status).toBe(200)
    expect((await t.login({ code: recovery[0] })).body.type).toBe(problemType('invalid_code'))
    expect((await t.login({ code: recovery[1].toUpperCase() })).status).toBe(200)
  })

  it('turning it off needs the password and a current code', async () => {
    const t = await setup()
    const { secret } = await enrol(t)
    expect((await t.post('/api/auth/mfa/disable', { password: 'wrong', code: codeFor(secret, Date.now() + 30_000) })).status).toBe(401)
    expect((await t.post('/api/auth/mfa/disable', { password: PW, code: '000000' })).body.type).toBe(problemType('invalid_code'))
    expect((await t.post('/api/auth/mfa/disable', { password: PW, code: codeFor(secret, Date.now() + 30_000) })).status).toBe(200)
    expect((await t.login({})).status).toBe(200)
    expect((await request(t.app).get('/api/auth/me').set('Cookie', t.cookie)).body.user.mfaEnabled).toBe(false)
  })

  it('iteration 80 (code review F8): ten wrong codes in an hour lock the account to codes, from any address, until the hour has passed', async () => {
    const t = await setup()
    const { secret, recovery } = await enrol(t)
    // Different client addresses: the sign-in limiter (per address and email) is not what stops them.
    const from = (ip, code) => request(t.app).post('/api/auth/login').set(H).set('X-Forwarded-For', ip).send({ email: 'admin@example.com', password: PW, code })
    for (let i = 0; i < 10; i++) expect((await from(`203.0.113.${i}`, '000000')).body.type).toBe(problemType('invalid_code'))
    // Locked: even the right code or a recovery code is not checked, and no session is made.
    const locked = await from('198.51.100.7', codeFor(secret, Date.now() + 30_000))
    expect([locked.status, locked.body.type]).toEqual([429, problemType('mfa_locked')])
    expect(locked.headers['set-cookie']).toBeUndefined()
    expect((await t.login({ code: recovery[0] })).body.type).toBe(problemType('mfa_locked'))
    // The same count guards the signed-in routes that take a code.
    expect((await t.post('/api/auth/mfa/disable', { password: PW, code: codeFor(secret, Date.now() + 30_000) })).body.type).toBe(problemType('mfa_locked'))
    expect((await t.post('/api/auth/mfa/recovery', { password: PW, code: codeFor(secret, Date.now() + 30_000) })).body.type).toBe(problemType('mfa_locked'))
    // An hour later the oldest failures have left the window: the recovery code (unspent while locked) works.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 61 * 60_000)
    expect((await t.login({ code: recovery[0] })).status).toBe(200)
  })

  it('iteration 81 (code review F12): two sign-ins at once with the same code or recovery code: only one gets a session', async () => {
    const t = await setup()
    const { secret, recovery } = await enrol(t)
    const code = codeFor(secret, Date.now() + 30_000)
    const both = await Promise.all([t.login({ code }), t.login({ code })])
    expect(both.map((r) => r.status).sort()).toEqual([200, 401])
    const rc = await Promise.all([t.login({ code: recovery[0] }), t.login({ code: recovery[0] })])
    expect(rc.map((r) => r.status).sort()).toEqual([200, 401])
    expect((await t.db.getUser(t.id)).mfa.recovery).toHaveLength(7)
    // The claims block only that code: the next recovery code still works.
    expect((await t.login({ code: recovery[1] })).status).toBe(200)
  })

  /** Runs `act` as the next account change comes in, before it is made. */
  const beforeNextChange = (t, act) => {
    const { updateUser } = t.db
    t.db.updateUser = async (...a) => { t.db.updateUser = updateUser; await act(updateUser); return updateUser(...a) }
  }
  it('iteration 177 (code review G12): two recovery codes used at once are both spent', async () => {
    const t = await setup()
    const { recovery } = await enrol(t)
    const { updateUser } = t.db
    const waiting = []
    t.db.updateUser = async (...a) => {
      await new Promise((go) => { waiting.push(go); if (waiting.length === 2) waiting.forEach((f) => f()) })
      return updateUser(...a)
    }
    const both = await Promise.all([t.login({ code: recovery[0] }), t.login({ code: recovery[1] })])
    t.db.updateUser = updateUser
    expect(both.map((r) => r.status)).toEqual([200, 200])
    expect((await t.db.getUser(t.id)).mfa.recovery).toEqual(recovery.slice(2).map(hashRecoveryCode))
  })
  it('iteration 177: a code used while two-step sign-in is turned off or set up anew changes neither', async () => {
    const t = await setup()
    const { secret, recovery } = await enrol(t)
    beforeNextChange(t, (update) => update(t.id, { mfa: null }))
    expect((await t.login({ code: recovery[0] })).status).toBe(401)
    expect((await t.db.getUser(t.id)).mfa).toBeUndefined()

    const again = await enrol(t)
    const mfa = { secret: 'another', enabledAt: '2026-12-28T10:00:00.000Z', lastStep: 1, recovery: ['x'] }
    beforeNextChange(t, (update) => update(t.id, { mfa }))
    expect((await t.login({ code: codeFor(again.secret, Date.now() + 30_000) })).status).toBe(401)
    expect((await t.db.getUser(t.id)).mfa).toEqual(mfa)
    expect(secret).not.toBe(again.secret)
  })
  it('iteration 177: new recovery codes do not turn two-step sign-in back on', async () => {
    const t = await setup()
    const { recovery } = await enrol(t)
    const { updateUser } = t.db
    let n = 0
    t.db.updateUser = async (...a) => { if (++n === 2) await updateUser(t.id, { mfa: null }); return updateUser(...a) }
    const res = await t.post('/api/auth/mfa/recovery', { password: PW, code: recovery[0] })
    t.db.updateUser = updateUser
    expect(res.status).toBe(409)
    expect(res.body.recoveryCodes).toBeUndefined()
    expect((await t.db.getUser(t.id)).mfa).toBeUndefined()
  })
  it('iteration 80: a right code clears the count, and deleting the account removes it', async () => {
    const t = await setup()
    const { recovery } = await enrol(t)
    for (let i = 0; i < 9; i++) await t.login({ code: '000000' })
    expect(await t.db.mfaFailures(t.id, 3_600_000)).toBe(9)
    expect((await t.login({ code: recovery[0] })).status).toBe(200)
    expect(await t.db.mfaFailures(t.id, 3_600_000)).toBe(0)
    for (let i = 0; i < 9; i++) await t.login({ code: '000000' })
    expect((await t.login({ code: recovery[1] })).status).toBe(200)
    await t.login({ code: '000000' })
    await t.db.deleteUser(t.id)
    expect(await t.db.mfaFailures(t.id, 3_600_000)).toBe(0)
  })

  it('cannot enrol twice, and enable without setup is refused', async () => {
    const t = await setup()
    expect((await t.post('/api/auth/mfa/enable', { code: '123456' })).body.type).toBe(problemType('mfa_not_set_up'))
    await enrol(t)
    expect((await t.post('/api/auth/mfa/setup', { password: PW })).body.type).toBe(problemType('mfa_enabled'))
  })

  it('without MFA_KEY the server offers no enrolment (503)', async () => {
    const t = await setup({ mfaKey: null })
    const r = await t.post('/api/auth/mfa/setup', { password: PW })
    expect([r.status, r.body.type]).toEqual([503, problemType('mfa_unavailable')])
  })

  it('needs a signed-in user and the CSRF header', async () => {
    const t = await setup()
    expect((await request(t.app).post('/api/auth/mfa/setup').set(H).send({ password: PW })).status).toBe(401)
    expect((await request(t.app).post('/api/auth/mfa/setup').set('Cookie', t.cookie).send({ password: PW })).status).toBe(403)
  })
})

describe('admin two-step requirement (ADMIN_REQUIRE_MFA, owner 2026-12-12; off for now)', () => {
  const adminGet = (t) => request(t.app).get('/api/admin/users').set('Cookie', t.cookie)
  const me = async (t) => (await request(t.app).get('/api/auth/me').set('Cookie', t.cookie)).body.user

  it('off (the default): an admin without two-step sign-in reaches the admin API', async () => {
    const t = await setup()
    expect((await adminGet(t)).status).toBe(200)
    expect((await me(t)).adminMfaRequired).toBeUndefined()
  })

  it('on: an admin without it gets 403 admin_mfa_required and the account says so', async () => {
    const t = await setup({ adminRequireMfa: true })
    const r = await adminGet(t)
    expect([r.status, r.body.type]).toEqual([403, problemType('admin_mfa_required')])
    expect(r.body.detail).toMatch(/two-step sign-in/i)
    expect((await me(t)).adminMfaRequired).toBe(true)
  })

  it('on: the admin can still set it up, and is then let in', async () => {
    const t = await setup({ adminRequireMfa: true })
    await enrol(t)
    expect((await adminGet(t)).status).toBe(200)
    expect((await me(t)).adminMfaRequired).toBeUndefined()
  })

  it('on: turning it off again closes the admin API until it is back on', async () => {
    const t = await setup({ adminRequireMfa: true })
    const { secret } = await enrol(t)
    expect((await t.post('/api/auth/mfa/disable', { password: PW, code: codeFor(secret, Date.now() + 30_000) })).status).toBe(200)
    expect((await adminGet(t)).body.type).toBe(problemType('admin_mfa_required'))
  })

  it('on: ordinary accounts are unaffected (still 403 forbidden, no flag)', async () => {
    const t = await setup({ adminRequireMfa: true })
    await t.db.updateUser(t.id, { role: 'user' })
    expect((await adminGet(t)).body.type).toBe(problemType('forbidden'))
    expect((await me(t)).adminMfaRequired).toBeUndefined()
  })
})

// B-41: a user down to their last recovery codes could only get new ones by turning two-step
// sign-in off and on again, and was never told how many were left.
describe('B-41 renewing recovery codes', () => {
  const me = async (t) => (await request(t.app).get('/api/auth/me').set('Cookie', t.cookie)).body.user
  it('the account says how many codes are left, and a used one counts down', async () => {
    const t = await setup()
    expect((await me(t)).mfaRecoveryLeft).toBeUndefined() // off: no count
    const { recovery } = await enrol(t)
    expect((await me(t)).mfaRecoveryLeft).toBe(8)
    await t.login({ code: recovery[0] })
    expect((await me(t)).mfaRecoveryLeft).toBe(7)
  })

  it('needs the password and a current code; replaces every old code with 8 new ones', async () => {
    const t = await setup()
    const { secret, recovery } = await enrol(t)
    expect((await t.post('/api/auth/mfa/recovery', { password: 'wrong', code: recovery[0] })).status).toBe(401)
    expect((await t.post('/api/auth/mfa/recovery', { password: PW, code: '000000' })).body.type).toBe(problemType('invalid_code'))
    const r = await t.post('/api/auth/mfa/recovery', { password: PW, code: codeFor(secret, Date.now() + 30_000) })
    expect(r.status).toBe(200)
    expect(r.headers['cache-control']).toBe('no-store')
    expect(r.body.recoveryCodes).toHaveLength(8)
    expect(r.body.user.mfaRecoveryLeft).toBe(8)
    expect(r.body.user.mfaEnabled).toBe(true)
    for (const old of recovery) expect((await t.login({ code: old })).body.type).toBe(problemType('invalid_code'))
    expect((await t.login({ code: r.body.recoveryCodes[3] })).status).toBe(200)
    expect((await t.login({ code: r.body.recoveryCodes[3] })).body.type).toBe(problemType('invalid_code'))
    // Stored as hashes only.
    const raw = JSON.stringify(await t.db.getUser(t.id))
    for (const c of r.body.recoveryCodes) expect(raw).not.toContain(c)
  })

  it('a recovery code can confirm it, and that code is spent too', async () => {
    const t = await setup()
    const { recovery } = await enrol(t)
    const r = await t.post('/api/auth/mfa/recovery', { password: PW, code: recovery[5] })
    expect(r.status).toBe(200)
    expect(r.body.recoveryCodes).not.toContain(recovery[5])
    expect((await t.login({ code: recovery[5] })).body.type).toBe(problemType('invalid_code'))
  })

  it('keeps the used time step, so the confirming code cannot sign in again', async () => {
    const t = await setup()
    const { secret } = await enrol(t)
    const c = codeFor(secret, Date.now() + 30_000)
    expect((await t.post('/api/auth/mfa/recovery', { password: PW, code: c })).status).toBe(200)
    expect((await t.login({ code: c })).body.type).toBe(problemType('invalid_code'))
  })

  it('is refused when two-step sign-in is off, and without a session', async () => {
    const t = await setup()
    expect((await t.post('/api/auth/mfa/recovery', { password: PW, code: '123456' })).body.type).toBe(problemType('mfa_not_enabled'))
    expect((await request(t.app).post('/api/auth/mfa/recovery').set(H).send({ password: PW, code: '123456' })).status).toBe(401)
  })
})

describe('change email with two-step sign-in on (iteration 135)', () => {
  it('needs a code, and does not use one up on a taken address', async () => {
    const t = await setup()
    const { recovery } = await enrol(t)
    await request(t.app).post('/api/auth/register').set(H).send({ email: 'bob@example.com', password: PW })
    const change = (/** @type {string} */ email, /** @type {string | undefined} */ code) => t.post('/api/auth/email', { email, password: PW, code })
    for (const code of [undefined, '000000']) {
      const r = await change('new@example.com', code)
      expect([r.status, r.body.type, r.body.field]).toEqual([400, problemType('invalid_code'), 'code'])
    }
    expect((await change('bob@example.com', recovery[0])).body.type).toBe(problemType('email_taken'))
    const ok = await change('new@example.com', recovery[0])
    expect(ok.status).toBe(200)
    expect(ok.body.user).toMatchObject({ email: 'new@example.com', mfaEnabled: true, mfaRecoveryLeft: 7 })
    expect((await t.login({ email: 'new@example.com' })).body.type).toBe(problemType('mfa_required'))
  })
})
