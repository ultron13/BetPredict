// B2: accounts and authorisation (TEST.md AUTH-01..07, SEC-01, SEC-02, SEC-04, SEC-05).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'
import { hashPassword, verifyPassword, readCookie, validateCredentials, SESSION_COOKIE } from '../../server/auth.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { problemType } from '../../shared/problem.mjs'

const store = { listDates: async () => [], getSlate: async () => null, getSlates: async () => [], ping: async () => true }
const H = { 'X-Requested-With': 'BetPredict' }
const PW = 'correct horse battery'

function setup(opts = {}) {
  const db = createDb(memoryKv(), { log: { warn: () => {} } })
  const logs = []
  const log = (level, msg, extra = {}) => logs.push(JSON.stringify({ level, msg, ...extra }))
  const app = createApp({ store, db, log, ...opts })
  return { app, db, logs }
}
const sessionCookie = (res) => (res.headers['set-cookie'] || []).find((c) => c.startsWith(`${SESSION_COOKIE}=`))
const cookiePair = (res) => sessionCookie(res).split(';')[0]
const register = (app, body = { email: 'ann@example.com', password: PW }) => request(app).post('/api/auth/register').set(H).send(body)

describe('passwords (AUTH-06)', () => {
  it('are stored as salted scrypt and verify', async () => {
    const a = await hashPassword(PW)
    const b = await hashPassword(PW)
    expect(a).toMatch(/^scrypt\$32768\$8\$1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{86}$/)
    expect(a).not.toBe(b) // a fresh salt each time
    expect(a).not.toContain(PW)
    expect(await verifyPassword(PW, a)).toBe(true)
    expect(await verifyPassword('wrong password', a)).toBe(false)
    for (const bad of ['', 'plain', 'scrypt$x$8$1$aa$bb', 'scrypt$32768$8$1$$', `scrypt$${2 ** 21}$8$1$aa$bb`, null]) expect(await verifyPassword(PW, bad)).toBe(false)
  })
  it('validates credentials and parses cookies', () => {
    expect(validateCredentials({ email: ' Ann@Example.com ', password: PW })).toEqual({ email: 'ann@example.com', password: PW })
    expect(validateCredentials([])).toMatchObject({ field: null })
    expect(validateCredentials({ email: 'x', password: PW })).toMatchObject({ field: 'email' })
    expect(validateCredentials({ email: 'a@b.co', password: 'short' })).toMatchObject({ field: 'password' })
    expect(validateCredentials({ email: 'a@b.co', password: 'x'.repeat(201) })).toMatchObject({ field: 'password' })
    expect(readCookie('a=1; bp_session=tok%20en; c=3', 'bp_session')).toBe('tok en')
    expect(readCookie('bp_session=%E0%A4%A', 'bp_session')).toBeNull()
    expect(readCookie(undefined, 'bp_session')).toBeNull()
  })
})

describe('auth API', () => {
  let ctx
  beforeEach(() => { ctx = setup() })

  it('AUTH-01 register: 201, the user without a hash, and an HttpOnly SameSite=Lax session cookie', async () => {
    const res = await register(ctx.app)
    expect(res.status).toBe(201)
    expect(res.body.user).toMatchObject({ email: 'ann@example.com', role: 'user' })
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|scrypt/)
    const c = sessionCookie(res)
    expect(c).toMatch(/HttpOnly/)
    expect(c).toMatch(/SameSite=Lax/)
    expect(c).toMatch(/Path=\//)
    expect(c).not.toMatch(/Secure/) // plain http in development
    expect(res.headers['cache-control']).toBe('no-store')
    const secure = setup({ secureCookie: true })
    expect(sessionCookie(await register(secure.app))).toMatch(/Secure/)
  })

  it('AUTH-02 duplicate email, weak password or malformed body: 409 / 400 with a field, and no user created', async () => {
    await register(ctx.app)
    const dup = await register(ctx.app, { email: 'ANN@example.com', password: PW })
    expect(dup.status).toBe(409)
    expect(dup.body).toMatchObject({ type: problemType('email_taken'), field: 'email' })
    const weak = await register(ctx.app, { email: 'bob@example.com', password: 'short' })
    expect(weak.status).toBe(400)
    expect(weak.body).toMatchObject({ type: problemType('invalid_request'), field: 'password' })
    const bad = await register(ctx.app, { email: 'not-an-email', password: PW })
    expect(bad.body.field).toBe('email')
    const notJson = await request(ctx.app).post('/api/auth/register').set(H).set('Content-Type', 'application/json').send('{bad')
    expect(notJson.status).toBe(400)
    expect(await ctx.db.getUserByEmail('bob@example.com')).toBeNull()
    expect(await ctx.db.listUsers()).toHaveLength(1)
  })

  it('AUTH-03 wrong password and unknown email: the same 401, with scrypt work on both paths', async () => {
    await register(ctx.app)
    const time = async (body) => {
      const t = performance.now()
      const res = await request(ctx.app).post('/api/auth/login').set(H).send(body)
      return { res, ms: performance.now() - t }
    }
    await time({ email: 'nobody@example.com', password: PW }) // warm the dummy hash
    const wrong = await time({ email: 'ann@example.com', password: 'wrong password!' })
    const unknown = await time({ email: 'nobody@example.com', password: PW })
    expect(wrong.res.status).toBe(401)
    expect(unknown.res.status).toBe(401)
    const { requestId: _a, ...unknownBody } = unknown.res.body
    const { requestId: _b, ...wrongBody } = wrong.res.body
    expect(unknownBody).toEqual(wrongBody)
    expect(sessionCookie(wrong.res)).toBeUndefined()
    // Both run one scrypt of the same cost; neither returns early.
    const [lo, hi] = [wrong.ms, unknown.ms].sort((a, b) => a - b)
    expect(lo).toBeGreaterThan(5)
    expect(hi / lo).toBeLessThan(4)
    // A too-short password is also a plain 401, not a hint that the account exists.
    const short = await request(ctx.app).post('/api/auth/login').set(H).send({ email: 'ann@example.com', password: 'x' })
    expect(short.status).toBe(401)
    expect((await request(ctx.app).post('/api/auth/login').set(H).send({ password: PW })).status).toBe(400)
  })

  it('IMP-10-1 session: 200 with user null when signed out (no failed request in the browser console), the user when signed in', async () => {
    const none = await request(ctx.app).get('/api/auth/session')
    expect(none.status).toBe(200)
    expect(none.body).toEqual({ user: null })
    expect(none.headers['cache-control']).toBe('no-store')
    await register(ctx.app)
    const login = await request(ctx.app).post('/api/auth/login').set(H).send({ email: 'ann@example.com', password: PW })
    const cookie = cookiePair(login)
    const me = await request(ctx.app).get('/api/auth/session').set('Cookie', cookie)
    expect(me.status).toBe(200)
    expect(me.body.user).toMatchObject({ email: 'ann@example.com', role: 'user' })
    expect(me.body.user.passwordHash).toBeUndefined()
    await request(ctx.app).post('/api/auth/logout').set(H).set('Cookie', cookie)
    expect((await request(ctx.app).get('/api/auth/session').set('Cookie', cookie)).body).toEqual({ user: null })
    expect((await request(ctx.app).get('/api/auth/session').set('Cookie', `${SESSION_COOKIE}=forged`)).body).toEqual({ user: null })
  })

  it('AUTH-04 / AUTH-05 me with and without a session; logout revokes it', async () => {
    expect((await request(ctx.app).get('/api/auth/me')).status).toBe(401)
    await register(ctx.app)
    const login = await request(ctx.app).post('/api/auth/login').set(H).send({ email: 'Ann@Example.com', password: PW })
    expect(login.status).toBe(200)
    const cookie = cookiePair(login)
    const me = await request(ctx.app).get('/api/auth/me').set('Cookie', cookie)
    expect(me.status).toBe(200)
    expect(me.body.user).toMatchObject({ email: 'ann@example.com', role: 'user' })
    expect(me.body.user.passwordHash).toBeUndefined()
    const out = await request(ctx.app).post('/api/auth/logout').set(H).set('Cookie', cookie)
    expect(out.status).toBe(204)
    expect(sessionCookie(out)).toMatch(/Expires=Thu, 01 Jan 1970/)
    expect((await request(ctx.app).get('/api/auth/me').set('Cookie', cookie)).status).toBe(401)
    expect((await request(ctx.app).post('/api/auth/logout').set(H)).status).toBe(204) // logging out twice is harmless
    expect((await request(ctx.app).get('/api/auth/me').set('Cookie', `${SESSION_COOKIE}=forged`)).status).toBe(401)
  })

  it('AUTH-07 login rate limit: 429 after N attempts per IP and email', async () => {
    const { app } = setup({ loginLimitPerWindow: 3 })
    const attempt = (email) => request(app).post('/api/auth/login').set(H).send({ email, password: 'wrong password!' })
    for (let i = 0; i < 3; i++) expect((await attempt('ann@example.com')).status).toBe(401)
    const blocked = await attempt('ANN@example.com')
    expect(blocked.status).toBe(429)
    expect(blocked.body.type).toBe(problemType('rate_limited'))
    expect((await attempt('bob@example.com')).status).toBe(401) // another account is a separate budget
  })
})

describe('B-03 registration throttle', () => {
  it('B-03-1 429 after N sign-ups from one address per window; no account is created; another address is unaffected', async () => {
    const { app, db } = setup({ registerLimitPerWindow: 2, trustProxy: 1 })
    const from = (ip, n) => request(app).post('/api/auth/register').set(H).set('X-Forwarded-For', ip).send({ email: `u${n}@example.com`, password: PW })
    expect((await from('203.0.113.7', 1)).status).toBe(201)
    expect((await from('203.0.113.7', 2)).status).toBe(201)
    const blocked = await from('203.0.113.7', 3)
    expect(blocked.status).toBe(429)
    expect(blocked.body).toMatchObject({ type: problemType('rate_limited') })
    expect(await db.getUserByEmail('u3@example.com')).toBeNull()
    expect((await from('198.51.100.9', 4)).status).toBe(201)
  })
})

describe('security', () => {
  it('SEC-01 authorisation matrix: anonymous, user and admin × protected routes', async () => {
    const { app, db } = setup()
    const user = cookiePair(await register(app, { email: 'user@example.com', password: PW }))
    const adminRes = await register(app, { email: 'admin@example.com', password: PW })
    await db.updateUser(adminRes.body.user.id, { role: 'admin' })
    const admin = cookiePair(adminRes)
    const matrix = [
      // [method, path, anonymous, user, admin]
      ['get', '/api/auth/me', 401, 200, 200],
      ['get', '/api/admin/users', 401, 403, 200],
    ]
    for (const [method, path, ...want] of matrix) {
      const got = []
      for (const cookie of [null, user, admin]) {
        let r = request(app)[method](path)
        if (cookie) r = r.set('Cookie', cookie)
        got.push((await r).status)
      }
      expect([path, ...got]).toEqual([path, ...want])
    }
    const list = await request(app).get('/api/admin/users').set('Cookie', admin)
    expect(list.body.map((u) => u.email)).toEqual(['admin@example.com', 'user@example.com'])
    expect(JSON.stringify(list.body)).not.toMatch(/passwordHash/)
  })

  it('SEC-02 a state-changing request without X-Requested-With: BetPredict is 403', async () => {
    const { app, db } = setup()
    for (const path of ['/api/auth/register', '/api/auth/login', '/api/auth/logout', '/api/assistant']) {
      const res = await request(app).post(path).send({ email: 'ann@example.com', password: PW })
      expect([path, res.status, res.body.type]).toEqual([path, 403, problemType('csrf')])
    }
    expect((await request(app).post('/api/auth/register').set('X-Requested-With', 'XMLHttpRequest').send({ email: 'ann@example.com', password: PW })).status).toBe(403)
    expect(await db.listUsers()).toEqual([])
    expect((await request(app).get('/api/auth/me')).status).toBe(401) // reads need no header
  })

  it('SEC-04 logs carry no password, cookie, token or hash', async () => {
    const { app, logs } = setup()
    const res = await register(app)
    const token = cookiePair(res).split('=')[1]
    await request(app).post('/api/auth/login').set(H).send({ email: 'ann@example.com', password: PW })
    await request(app).post('/api/auth/login').set(H).send({ email: 'ann@example.com', password: 'wrong password!' })
    expect(logs.length).toBeGreaterThan(0)
    const all = logs.join('\n')
    for (const secret of [PW, 'wrong password!', token, 'scrypt$', SESSION_COOKIE]) expect(all).not.toContain(secret)
  })

  it('SEC-05 oversized bodies are 413; __proto__ keys cannot set a role or pollute objects', async () => {
    const { app, db } = setup()
    const big = await request(app).post('/api/auth/register').set(H).send({ email: 'ann@example.com', password: PW, pad: 'x'.repeat(5000) })
    expect(big.status).toBe(413)
    const evil = `{"email":"eve@example.com","password":"${PW}","role":"admin","__proto__":{"role":"admin","isAdmin":true}}`
    const res = await request(app).post('/api/auth/register').set(H).set('Content-Type', 'application/json').send(evil)
    expect(res.status).toBe(201)
    expect(res.body.user.role).toBe('user') // sign-up can never set a role (AUTH-08)
    expect((await db.getUserByEmail('eve@example.com')).role).toBe('user')
    expect({}.isAdmin).toBeUndefined()
    expect({}.role).toBeUndefined()
  })

  it('a database failure while reading the session is a 500, not a crash', async () => {
    const db = createDb(memoryKv())
    db.getSession = vi.fn(async () => { throw new Error('redis down') })
    const app = createApp({ store, db, log: () => {} })
    const res = await request(app).get('/api/auth/me').set('Cookie', `${SESSION_COOKIE}=x`)
    expect(res.status).toBe(500)
    expect(res.body).toMatchObject({ type: problemType('internal_error'), requestId: res.headers['x-request-id'] })
  })
})

describe('B-21 change password', () => {
  const NEW = 'a different long passphrase'
  it('B-21-1 needs the current password; signs out every other session; this one continues', async () => {
    const { app, logs } = setup()
    const here = cookiePair(await register(app))
    const phone = cookiePair(await request(app).post('/api/auth/login').set(H).send({ email: 'ann@example.com', password: PW }))
    const change = (cookie, body) => request(app).post('/api/auth/password').set(H).set('Cookie', cookie).send(body)

    expect((await request(app).post('/api/auth/password').set(H).send({ currentPassword: PW, newPassword: NEW })).status).toBe(401)
    expect((await request(app).post('/api/auth/password').set('Cookie', here).send({ currentPassword: PW, newPassword: NEW })).status).toBe(403) // CSRF header
    const wrong = await change(here, { currentPassword: 'not the password', newPassword: NEW })
    expect(wrong.status).toBe(401)
    expect(wrong.body).toMatchObject({ type: problemType('invalid_credentials'), field: 'currentPassword' })
    expect((await change(here, { currentPassword: PW, newPassword: 'short' })).body).toMatchObject({ type: problemType('invalid_request'), field: 'newPassword' })
    expect((await change(here, { currentPassword: PW, newPassword: PW })).body).toMatchObject({ type: problemType('invalid_request'), field: 'newPassword' })

    const ok = await change(here, { currentPassword: PW, newPassword: NEW })
    expect(ok.status).toBe(200)
    expect(ok.body.user.email).toBe('ann@example.com')
    const fresh = cookiePair(ok)
    expect(fresh).not.toBe(here)
    expect((await request(app).get('/api/auth/me').set('Cookie', fresh)).status).toBe(200)
    expect((await request(app).get('/api/auth/me').set('Cookie', phone)).status).toBe(401)
    expect((await request(app).get('/api/auth/me').set('Cookie', here)).status).toBe(401)
    expect((await request(app).post('/api/auth/login').set(H).send({ email: 'ann@example.com', password: PW })).status).toBe(401)
    expect((await request(app).post('/api/auth/login').set(H).send({ email: 'ann@example.com', password: NEW })).status).toBe(200)
    expect(logs.some((l) => l.includes('password_changed'))).toBe(true)
    expect(logs.join('\n')).not.toContain(NEW) // never logged
  })

  it('B-21-2 guessing the current password is throttled like sign-in', async () => {
    const { app } = setup({ loginLimitPerWindow: 3 })
    const here = cookiePair(await register(app))
    const codes = []
    for (let i = 0; i < 4; i++) codes.push((await request(app).post('/api/auth/password').set(H).set('Cookie', here).send({ currentPassword: `guess ${i} xxxxxxx`, newPassword: NEW })).status)
    expect(codes).toEqual([401, 401, 401, 429])
  })
})

describe('change email (iteration 135)', () => {
  const change = (app, cookie, body) => request(app).post('/api/auth/email').set(H).set('Cookie', cookie).send(body)
  const login = (app, email) => request(app).post('/api/auth/login').set(H).send({ email, password: PW })

  it('needs the password; the new address signs in, the old one does not; other devices are signed out', async () => {
    const { app, logs } = setup()
    const reg = await register(app)
    const here = cookiePair(reg)
    const phone = cookiePair(await login(app, 'ann@example.com'))
    expect((await request(app).post('/api/auth/email').set(H).send({ email: 'new@example.com', password: PW })).status).toBe(401)
    expect((await request(app).post('/api/auth/email').set('Cookie', here).send({ email: 'new@example.com', password: PW })).status).toBe(403) // CSRF header
    expect((await change(app, here, { email: 'new@example.com', password: 'not the password' })).body).toMatchObject({ type: problemType('invalid_credentials'), field: 'password' })

    const ok = await change(app, here, { email: ' New@Example.com ', password: PW, role: 'admin', id: 'x' })
    expect(ok.status).toBe(200)
    expect(ok.body.user).toMatchObject({ id: reg.body.user.id, email: 'new@example.com', role: 'user' })
    const me = (cookie) => request(app).get('/api/auth/me').set('Cookie', cookie)
    expect((await me(cookiePair(ok))).body.user.email).toBe('new@example.com')
    expect((await me(here)).status).toBe(401)
    expect((await me(phone)).status).toBe(401)
    expect((await login(app, 'ann@example.com')).status).toBe(401)
    expect((await login(app, 'new@example.com')).status).toBe(200)
    expect((await register(app)).status).toBe(201) // the old address is free
    expect(logs.some((l) => l.includes('email_changed'))).toBe(true)
    expect(logs.join('\n')).not.toMatch(/@example\.com/i) // no address in the logs
  })

  it('refuses an address that is not one, the same one, or another account\'s, and changes nothing', async () => {
    const { app } = setup()
    const here = cookiePair(await register(app))
    await register(app, { email: 'bob@example.com', password: PW })
    for (const email of ['', 'nope', 42, ['a@b.co'], undefined, `${'a'.repeat(250)}@b.co`, 'ANN@example.com']) {
      const r = await change(app, here, { email, password: PW })
      expect([r.status, r.body.field], String(email)).toEqual([400, 'email'])
    }
    const taken = await change(app, here, { email: 'Bob@example.com', password: PW })
    expect(taken.status).toBe(409)
    expect(taken.body).toMatchObject({ type: problemType('email_taken'), field: 'email' })
    expect((await request(app).get('/api/auth/me').set('Cookie', here)).body.user.email).toBe('ann@example.com')
  })

  it('is throttled like sign-in', async () => {
    const { app } = setup({ loginLimitPerWindow: 2 })
    const here = cookiePair(await register(app))
    const codes = []
    for (let i = 0; i < 3; i++) codes.push((await change(app, here, { email: 'n@b.co', password: 'a wrong password' })).status)
    expect(codes).toEqual([401, 401, 429])
  })
})

describe('B-22 delete my account', () => {
  it('B-22-1 needs the password; removes the account and everything it owns; signs out everywhere', async () => {
    const { app, db, logs } = setup()
    const here = cookiePair(await register(app))
    const phone = cookiePair(await request(app).post('/api/auth/login').set(H).send({ email: 'ann@example.com', password: PW }))
    const user = await db.getUserByEmail('ann@example.com')
    await db.saveAccumulator(user.id, { name: 'x', legs: [] })
    await db.createConversation(user.id, { title: 't' })
    const del = (cookie, body) => request(app).delete('/api/auth/me').set(H).set('Cookie', cookie).send(body)

    expect((await request(app).delete('/api/auth/me').set(H).send({ password: PW })).status).toBe(401)
    expect((await request(app).delete('/api/auth/me').set('Cookie', here).send({ password: PW })).status).toBe(403)
    expect((await del(here, { password: 'not the password' })).body).toMatchObject({ type: problemType('invalid_credentials'), field: 'password' })
    expect(await db.getUser(user.id)).not.toBeNull()

    const res = await del(here, { password: PW })
    expect(res.status).toBe(204)
    expect(sessionCookie(res)).toMatch(/Expires=Thu, 01 Jan 1970/)
    expect(await db.getUser(user.id)).toBeNull()
    expect(await db.listAccumulators(user.id)).toEqual([])
    expect((await request(app).get('/api/auth/me').set('Cookie', phone)).status).toBe(401)
    expect((await request(app).post('/api/auth/login').set(H).send({ email: 'ann@example.com', password: PW })).status).toBe(401)
    expect((await register(app)).status).toBe(201) // the email is free again
    expect(logs.some((l) => l.includes('account_deleted'))).toBe(true)
  })

  it('B-22-2 the last administrator cannot delete their own account', async () => {
    const { app, db } = setup()
    const here = cookiePair(await register(app))
    const ann = await db.getUserByEmail('ann@example.com')
    await db.updateUser(ann.id, { role: 'admin' })
    const res = await request(app).delete('/api/auth/me').set(H).set('Cookie', here).send({ password: PW })
    expect(res.status).toBe(409)
    expect(res.body.type).toBe(problemType('last_admin'))
    expect(await db.getUser(ann.id)).not.toBeNull()
    // With a second administrator it is allowed.
    await register(app, { email: 'bob@example.com', password: PW })
    await db.updateUser((await db.getUserByEmail('bob@example.com')).id, { role: 'admin' })
    expect((await request(app).delete('/api/auth/me').set(H).set('Cookie', here).send({ password: PW })).status).toBe(204)
  })
})
