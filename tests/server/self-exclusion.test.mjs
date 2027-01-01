// Phase 4: self-exclusion enforced by the API (server/auth.mjs, server/app.mjs).
import { describe, it, expect } from 'vitest'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { createServer, request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'
import { SESSION_COOKIE, BREAK_COOKIE, deviceExclusion } from '../../server/auth.mjs'
import { createDb, memoryKv, exclusionKey } from '../../scripts/lib/db.mjs'
import { slate } from '../fixtures.mjs'
import { problemType } from '../../shared/problem.mjs'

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
  return { app, db, logs, as, cookie, id: res.body.user.id }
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
      expect(res.body).toMatchObject({ type: problemType('invalid_request'), field: 'period' })
    }
    expect((await as(request(app).post('/api/auth/self-exclusion')).send({ period: '24h', confirm: 'yes' })).body.field).toBe('confirm')
    expect((await request(app).post('/api/auth/self-exclusion').set(H).send({ period: '24h', confirm: true })).status).toBe(401)
  })

  it('two breaks chosen at the same moment leave the longer one, whichever is saved last (iteration 173, G6)', async () => {
    const DAY = 864e5
    for (const order of [['1y', '24h'], ['24h', '1y']]) {
      const { app, db, id, as } = await signedIn()
      // Both requests read the account before either saves its break.
      const { updateUser } = db
      /** @type {Array<() => void>} */
      const waiting = []
      db.updateUser = async (...a) => {
        await new Promise((go) => { waiting.push(() => go(undefined)); if (waiting.length === 2) waiting.forEach((f) => f()) })
        return updateUser(...a)
      }
      const answers = await Promise.all(order.map((period) => as(request(app).post('/api/auth/self-exclusion')).send({ period, confirm: true })))
      expect(answers.map((r) => r.status)).toEqual([200, 200])
      const stored = Date.parse((await db.getUser(id)).excludedUntil)
      expect(stored - Date.now(), order.join(' then ')).toBeGreaterThan(364 * DAY)
      // No answer promises more than what is kept.
      for (const r of answers) expect(Date.parse(r.body.user.excludedUntil)).toBeLessThanOrEqual(stored)
    }
  })

  it('a break can be started after the limit on other account changes is used up, and has its own (iteration 173, G7)', async () => {
    const { app, as } = await signedIn()
    const wrong = () => as(request(app).post('/api/auth/password')).send({ currentPassword: 'not my password', newPassword: 'another long password' })
    let last
    for (let i = 0; i < 11; i++) last = await wrong()
    expect(last?.status).toBe(429)
    const start = () => as(request(app).post('/api/auth/self-exclusion')).send({ period: '24h', confirm: true })
    expect((await start()).status).toBe(200)
    for (let i = 0; i < 29; i++) expect((await start()).status).toBe(200)
    const over = await start()
    expect(over.status).toBe(429)
    expect(over.body.type).toBe(problemType('rate_limited'))
  })
})

describe('enforcement', () => {
  it('refuses the excluded account every prediction, accumulator and assistant route', async () => {
    const { app, as } = await signedIn()
    expect((await as(request(app).get('/api/slate'))).status).toBe(200)
    await as(request(app).post('/api/auth/self-exclusion')).send({ period: '24h', confirm: true })
    for (const path of ['/api/slate', '/api/stats', '/api/backtest', '/api/source-record?source=sa', '/api/posted', '/api/posted-file', '/api/dates', '/api/accumulators', '/api/calls', '/api/conversations', '/api/assistant']) {
      const res = await as(request(app).get(path))
      expect(res.status, path).toBe(403)
      expect(res.body, path).toMatchObject({ type: problemType('self_excluded'), status: 403, until: expect.any(String) })
      expect(res.headers['cache-control'], path).toBe('no-store')
    }
    expect((await as(request(app).post('/api/accumulators')).send({ legs: [] })).body.type).toBe(problemType('self_excluded'))
  })

  it('keeps the account, health and support routes open, and the public site for signed-out visitors', async () => {
    const { app, as } = await signedIn()
    await as(request(app).post('/api/auth/self-exclusion')).send({ period: '24h', confirm: true })
    expect((await as(request(app).get('/api/auth/session'))).status).toBe(200)
    expect((await as(request(app).get('/api/live'))).status).toBe(200)
    expect((await as(request(app).get('/api/health'))).body.type).not.toBe(problemType('self_excluded'))
    expect((await as(request(app).get('/api/metrics')).set('Authorization', 'Bearer t')).status).toBe(200)
    expect((await request(app).get('/api/slate')).status).toBe(200) // no session: the public site
    expect((await as(request(app).post('/api/auth/logout'))).status).toBe(204)
  })

  it('ends by itself, and administrators keep the admin console', async () => {
    const { app, db, as, id } = await signedIn('admin')
    await as(request(app).post('/api/auth/self-exclusion')).send({ period: '24h', confirm: true })
    expect((await as(request(app).get('/api/stats'))).status).toBe(403)
    expect((await as(request(app).get('/api/admin/users'))).status).toBe(200)
    await db.updateUser(id, { excludedUntil: null }) // an end never moves a running break earlier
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

// Owner decision 2026-12-20: a break also holds in the browser the account used, after sign-out.
describe('on this browser (bp_break)', () => {
  /** The bp_break cookie a response set, as `name=value`, or undefined. */
  const breakCookie = (res) => (res.headers['set-cookie'] ?? []).find((c) => c.startsWith(`${BREAK_COOKIE}=`))

  it('is set when a break starts, outlives sign-out and keeps the browser closed', async () => {
    const { app, as } = await signedIn()
    const res = await as(request(app).post('/api/auth/self-exclusion')).send({ period: '7d', confirm: true })
    const set = breakCookie(res)
    expect(set).toMatch(/HttpOnly/)
    expect(set).toMatch(/SameSite=Lax/)
    expect(set).toMatch(/Max-Age=6\d{5}/) // about 7 days, in seconds
    const device = set.split(';')[0]
    expect(decodeURIComponent(device.split('=')[1])).toBe(res.body.user.excludedUntil)
    const out = await as(request(app).post('/api/auth/logout'))
    expect(out.status).toBe(204)
    expect(breakCookie(out) ?? '').not.toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/) // sign-out never clears it
    const slateRes = await request(app).get('/api/slate').set('Cookie', device)
    expect(slateRes.status).toBe(403)
    expect(slateRes.body).toMatchObject({ type: problemType('self_excluded'), until: res.body.user.excludedUntil })
    expect(slateRes.body.detail).toMatch(/this account and this browser/)
    // The session says so, so the app shows the break screen signed out.
    expect((await request(app).get('/api/auth/session').set('Cookie', device)).body).toEqual({ user: null, breakUntil: res.body.user.excludedUntil })
    expect((await request(app).get('/api/health').set('Cookie', device)).body.type).not.toBe(problemType('self_excluded'))
    expect((await request(app).get('/api/slate')).status).toBe(200) // another browser: the public site
  })

  it('is set when an account on a break signs in, or uses a browser without the cookie', async () => {
    const { app, as, cookie } = await signedIn()
    await as(request(app).post('/api/auth/self-exclusion')).send({ period: '24h', confirm: true })
    const login = await request(app).post('/api/auth/login').set(H).send({ email: 'ann@example.com', password: PW })
    expect(breakCookie(login)).toBeDefined()
    expect(breakCookie(await as(request(app).get('/api/auth/session')))).toBeDefined()
    // A browser that already carries this break is not sent it again.
    const device = breakCookie(login).split(';')[0]
    expect(breakCookie(await request(app).get('/api/auth/session').set(H).set('Cookie', `${cookie}; ${device}`))).toBeUndefined()
  })

  it('applies to any account signed in on that browser, and is not set without a break', async () => {
    const { app, as, cookie } = await signedIn()
    expect(breakCookie(await as(request(app).get('/api/auth/session')))).toBeUndefined()
    const until = new Date(Date.now() + 864e5).toISOString()
    // Where Vercel sends a browser on a break instead of its cache (vercel.json, iteration 164).
    const sent = await request(app).get('/api/on-break').set('Cookie', `${BREAK_COOKIE}=${encodeURIComponent(until)}`)
    expect([sent.status, sent.body.type, sent.headers['cache-control']]).toEqual([403, problemType('self_excluded'), 'no-store'])
    const res = await request(app).get('/api/stats').set(H).set('Cookie', `${cookie}; ${BREAK_COOKIE}=${encodeURIComponent(until)}`)
    expect(res.status).toBe(403)
    expect(res.body.until).toBe(until)
  })

  it('closes the stored copy of the picks, however its address is written (iteration 202)', async () => {
    const dist = await mkdtemp(join(tmpdir(), 'dist-'))
    await mkdir(join(dist, 'data', 'history'), { recursive: true })
    await writeFile(join(dist, 'index.html'), '<!doctype html><div id="root"></div>')
    await writeFile(join(dist, 'data', 'predictions.json'), '{"secret":"picks"}')
    await writeFile(join(dist, 'data', 'history', '2026-12-02.json'), '{"secret":"picks"}')
    const db = createDb(memoryKv(), { log: { warn: () => {} } })
    let down = false
    const app = createApp({ store, db: new Proxy(db, { get: (d, k) => (k === 'getSession' && down ? async () => { throw new Error('gone') } : d[k]) }), log: () => {}, distDir: dist, dataDir: join(dist, 'data') })
    const reg = await request(app).post('/api/auth/register').set(H).send({ email: 'ann@example.com', password: PW })
    const session = reg.headers['set-cookie'].find((c) => c.startsWith(`${SESSION_COOKIE}=`)).split(';')[0]
    const device = `${BREAK_COOKIE}=${encodeURIComponent(new Date(Date.now() + 864e5).toISOString())}`
    const server = createServer(app)
    await new Promise((ok) => { server.listen(0, '127.0.0.1', () => ok(undefined)) })
    // The address exactly as typed: a URL parser would tidy it first.
    const open = (path, cookie = '') => new Promise((ok, no) => {
      httpRequest({ port: /** @type {import('node:net').AddressInfo} */ (server.address()).port, host: '127.0.0.1', path, headers: cookie ? { cookie } : {} }, (res) => {
        let text = ''
        res.on('data', (d) => { text += d }).on('end', () => ok({ status: res.statusCode, text }))
      }).on('error', no).end()
    })
    const PATHS = ['/data/predictions.json', '/data/history/2026-12-02.json', '/DATA/predictions.json', '//data/predictions.json', '/%64ata/predictions.json', '/data%2Fpredictions.json', '/./data/predictions.json', '/x/../data/predictions.json', '/%2e/data/predictions.json', '/x/%2e%2e/data/predictions.json']
    try {
      expect((await open(PATHS[0])).text).toContain('picks') // the public site
      expect((await open(PATHS[0], session)).text).toContain('picks') // signed in, no break
      await request(app).post('/api/auth/self-exclusion').set(H).set('Cookie', session).send({ period: '24h', confirm: true })
      for (const cookie of [session, device]) {
        for (const path of PATHS) {
          const res = await open(path, cookie)
          expect(res.text, path).not.toContain('picks')
        }
        const first = await open(PATHS[0], cookie)
        expect([first.status, JSON.parse(first.text).type]).toEqual([403, problemType('self_excluded')])
      }
      // The database away: these files are what the app falls back to, and the browser's own mark still holds.
      down = true
      expect((await open(PATHS[0], session)).status).toBe(200)
      expect((await open(PATHS[0], `${session}; ${device}`)).status).toBe(403)
      // The app itself opens, to show the break screen.
      expect((await open('/predictions', device)).status).toBe(200)
    } finally { server.close() }
  })

  it('deviceExclusion ignores an ended, unreadable or implausibly long break', () => {
    const now = Date.parse('2026-12-20T12:00:00Z')
    const c = (v) => `a=1; ${BREAK_COOKIE}=${encodeURIComponent(v)}`
    expect(deviceExclusion(c('2026-12-27T12:00:00.000Z'), now)).toBe('2026-12-27T12:00:00.000Z')
    expect(deviceExclusion(c('2026-12-20T11:00:00Z'), now)).toBeNull()
    expect(deviceExclusion(c('soon'), now)).toBeNull()
    expect(deviceExclusion(c('2029-01-01T00:00:00Z'), now)).toBeNull() // past the longest period
    expect(deviceExclusion('a=1', now)).toBeNull()
    expect(deviceExclusion(undefined, now)).toBeNull()
  })
})

// Owner decision 2026-12-20: deleting the account during a break does not free its email.
describe('sign-up with the email of an account deleted during a break', () => {
  it('is refused until the break ends, without naming the break; only a hash is kept', async () => {
    const { app, db, as } = await signedIn()
    await as(request(app).post('/api/auth/self-exclusion')).send({ period: '24h', confirm: true })
    expect((await as(request(app).delete('/api/auth/me')).send({ password: PW })).status).toBe(204)
    const res = await request(app).post('/api/auth/register').set(H).send({ email: 'Ann@Example.com', password: PW })
    expect(res.status).toBe(409)
    expect(res.body).toMatchObject({ type: problemType('email_unavailable'), field: 'email' })
    expect(JSON.stringify(res.body)).not.toMatch(/break|exclu|\d{4}-\d{2}-\d{2}/i)
    expect(await db.emailExclusion('ann@example.com')).toEqual(expect.any(String))
    expect(await db.getUserByEmail('ann@example.com')).toBeNull()
  })

  it('stores the address hashed, expiring with the break', async () => {
    const kv = memoryKv()
    const db = createDb(kv, { log: { warn: () => {} } })
    const u = await db.createUser({ email: 'bea@example.com', passwordHash: 'h' })
    const until = new Date(Date.now() + 3600_000).toISOString()
    await db.updateUser(u.id, { excludedUntil: until })
    await db.deleteUser(u.id)
    expect(await kv.get(exclusionKey('BEA@example.com '))).toBe(until)
    expect(exclusionKey('bea@example.com')).not.toMatch(/bea|example/)
    await expect(db.createUser({ email: 'bea@example.com', passwordHash: 'h' })).rejects.toMatchObject({ code: 'email_excluded' })
    // Once the break is over the address is free again.
    await kv.set(exclusionKey('bea@example.com'), new Date(Date.now() - 1000).toISOString())
    expect((await db.createUser({ email: 'bea@example.com', passwordHash: 'h' })).email).toBe('bea@example.com')
  })

  it('keeps nothing for an account deleted without a running break, and covers a change of email', async () => {
    const kv = memoryKv()
    const db = createDb(kv, { log: { warn: () => {} } })
    const a = await db.createUser({ email: 'cat@example.com', passwordHash: 'h' })
    await db.deleteUser(a.id)
    expect(await kv.get(exclusionKey('cat@example.com'))).toBeNull()
    expect((await db.createUser({ email: 'cat@example.com', passwordHash: 'h' })).email).toBe('cat@example.com')
    const d = await db.createUser({ email: 'dan@example.com', passwordHash: 'h' })
    await db.updateUser(d.id, { excludedUntil: new Date(Date.now() + 3600_000).toISOString() })
    await db.updateUser(d.id, { email: 'dan2@example.com' })
    expect(await db.emailExclusion('dan@example.com')).toEqual(expect.any(String))
  })
})

describe('changing the email address during a break (iteration 135)', () => {
  const change = (/** @type {ReturnType<typeof createApp>} */ app, /** @type {string} */ cookie, /** @type {string} */ email) => request(app).post('/api/auth/email').set(H).set('Cookie', cookie).send({ email, password: PW })
  const sessionOf = (/** @type {import('supertest').Response} */ res) => String([res.headers['set-cookie']].flat().find((c) => c?.startsWith(`${SESSION_COOKIE}=`))).split(';')[0]
  it('the break goes with the account, is kept for the old address, and lets the owner go back', async () => {
    const { app, as, cookie } = await signedIn()
    await as(request(app).post('/api/auth/self-exclusion')).send({ period: '7d', confirm: true })
    const moved = await change(app, cookie, 'typo@example.com')
    expect(moved.status).toBe(200)
    expect(moved.body.user.excludedUntil).toBeTruthy()
    const now = sessionOf(moved)
    expect((await request(app).get('/api/slate').set('Cookie', now)).body.type).toBe(problemType('self_excluded'))
    const signUp = (/** @type {string} */ email) => request(app).post('/api/auth/register').set(H).send({ email, password: PW })
    expect((await signUp('ann@example.com')).body.type).toBe(problemType('email_unavailable'))
    // Another account cannot take the address either, and is told of no break.
    const bob = await signUp('bob@example.com')
    const refused = await change(app, sessionOf(bob), 'ann@example.com')
    expect([refused.status, refused.body.type]).toEqual([409, problemType('email_unavailable')])
    expect(refused.body.detail).not.toMatch(/break|exclu/i)
    expect((await change(app, now, 'ann@example.com')).status).toBe(200)
  })
})
