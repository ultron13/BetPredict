// Notices to a phone while the site is closed (iteration 151): who may ask, what is sent, and when nothing is.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import request from 'supertest'
import { createECDH, randomBytes } from 'node:crypto'
import { createApp } from '../../server/app.mjs'
import { runPushNotices, pushSender, isPushAddress, matchesMessage } from '../../server/push-notices.mjs'
import { readDevice } from '../../server/push.mjs'
import { loadServerConfig } from '../../server/config.mjs'
import { accountExport } from '../../server/account-export.mjs'
import { createDb, memoryKv, MAX_PUSH_DEVICES } from '../../scripts/lib/db.mjs'
import { slate, match } from '../fixtures.mjs'

const CSRF = { 'X-Requested-With': 'BetPredict' }
const NOON = new Date('2026-12-27T10:20:00Z') // 12:20 in Johannesburg
const TODAY = '2026-12-27'
const log = vi.fn()
const browserKeys = () => { const e = createECDH('prime256v1'); e.generateKeys(); return { p256dh: e.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') } }
const address = (/** @type {string} */ id) => `https://fcm.googleapis.com/fcm/send/${id}`
const choice = (/** @type {string} */ id, over = {}) => ({
  endpoint: address(id), keys: browserKeys(), matches: true, tickets: true, ticketsSeen: null, matchesSeen: {},
  follow: [{ sport: 'football', name: 'Arsenal' }], timeZone: 'Africa/Johannesburg', ...over,
})
const game = (over = {}) => match({ id: 'arsenal-vs-chelsea', home: 'Arsenal', away: 'Chelsea', kickoffUtc: '2026-12-27T11:00:00.000Z', result: null, ...over })
/** @param {ReturnType<typeof match>[]} matches */
const day = (matches, over = {}) => ({ ...slate(TODAY, /** @type {never} */ ([{ key: 'football', label: 'Football', matches }])), accumulators: [{ status: 'built' }, { status: 'built' }], accumulatorsMeta: { builtAt: '2026-12-26T22:01:00Z' }, ...over })

/** @type {ReturnType<typeof createDb>} */
let db
/** @type {ReturnType<typeof memoryKv>} */
let kv
/** @type {Record<string, unknown>} */
let days
/** @type {import('vitest').Mock<import('../../server/push-notices.mjs').Send>} */
let send
const run = (now = NOON) => runPushNotices({ getDb: async () => db, store: { getSlate: async (d) => days[d] ?? null }, contact: 'https://bp.test', send, now: () => now, log })
/** An account with one device. */
async function person(name = 'ann', over = {}) {
  const user = await db.createUser({ email: `${name}@example.com`, passwordHash: 'x' })
  const { token } = await db.createSession(user.id)
  const device = await db.savePushDevice(user.id, token, choice(name, over))
  return { user, token, device }
}
const titles = () => send.mock.calls.map((c) => c[1].title)

beforeEach(() => {
  log.mockClear()
  kv = memoryKv()
  db = createDb(kv, { log: { warn: () => {} } })
  days = { [TODAY]: day([game()]) }
  send = vi.fn(async () => /** @type {const} */ ('sent'))
})

describe('a run', () => {
  it('sends the match and the accumulators once, facts only', async () => {
    await person()
    expect(await run()).toMatchObject({ devices: 1, sent: 2 })
    expect(send.mock.calls[0]?.[1]).toEqual({ title: 'Arsenal v Chelsea', body: 'A match you follow starts at 13:00.', url: '/predictions?teams=followed', tag: 'matches' })
    expect(send.mock.calls[1]?.[1]).toEqual({ title: "Today's accumulators are posted", body: '2 tickets. For information only, 18+.', url: '/accumulators', tag: 'tickets' })
    expect(await run()).toMatchObject({ sent: 0 })
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/fcm|Arsenal|example\.com/)
  })
  it('sends only what was asked for, and no accumulators already read in the app or still changing', async () => {
    await person('a', { matches: false, ticketsSeen: TODAY })
    await person('b', { follow: [{ sport: 'football', name: 'Leeds' }], tickets: false })
    expect((await run()).sent).toBe(0)
    await person('c', { matches: false })
    days[TODAY] = day([game()], { accumulatorsMeta: { provisional: true } })
    expect((await run()).sent).toBe(0)
  })
  it('sends nothing at night, by the device\'s own clock', async () => {
    await person('home')
    await person('tokyo', { timeZone: 'Asia/Tokyo' })
    await run(new Date('2026-12-27T14:30:00Z')) // 16:30 here, 23:30 there
    expect(send.mock.calls.map((c) => c[0].endpoint)).toEqual([address('home')])
    send.mockClear()
    await run(new Date('2026-12-27T05:59:00Z')) // 07:59 here, 14:59 there
    expect(send.mock.calls.map((c) => c[0].endpoint)).toEqual([address('tokyo')])
  })
  it('sends nothing during a break, and nothing to a blocked account or a device that signed out', async () => {
    const ann = await person('ann')
    const bob = await person('bob')
    const cat = await person('cat')
    await db.updateUser(ann.user.id, { excludedUntil: '2027-06-01T00:00:00.000Z' })
    await db.updateUser(bob.user.id, { disabled: true })
    await db.revokeSession(cat.token)
    expect(await run()).toMatchObject({ devices: 1, sent: 0, held: 1 })
    expect(send).not.toHaveBeenCalled()
    expect((await db.allPushDevices()).map((d) => d.userId)).toEqual([ann.user.id])
  })
  it('sends nothing after a tracked bet lost', async () => {
    const { user } = await person()
    days[TODAY] = day([game(), match({ id: 'leeds-vs-wolves', home: 'Leeds', away: 'Wolves', result: { status: 'finished', score: '0-1', home: 0, away: 1 } })])
    const leg = { date: TODAY, key: 'k1', sport: 'football', matchId: 'leeds-vs-wolves', market: 'Match Result', pick: 'Leeds to win', home: 'Leeds', away: 'Wolves', odds: 2 }
    await db.saveAccumulator(user.id, { name: 'Mine', legs: [leg], stake: 10 })
    expect((await run()).sent).toBe(2) // saved, never placed
    kv = memoryKv(); db = createDb(kv, { log: { warn: () => {} } }); send.mockClear()
    const again = await person()
    await db.saveAccumulator(again.user.id, { name: 'Mine', legs: [leg], stake: 10, placedAt: '2026-12-27T06:00:00.000Z' })
    expect(await run()).toMatchObject({ sent: 0, held: 1 })
  })
  it('nor the day after one lost, but again the day after that', async () => {
    const { user } = await person()
    /** @param {string} date */
    const lostOn = async (date) => {
      days[date] = slate(date, /** @type {never} */ ([{ key: 'football', label: 'Football', matches: [match({ id: 'leeds-vs-wolves', home: 'Leeds', away: 'Wolves', result: { status: 'finished', score: '0-1', home: 0, away: 1 } })] }]))
      return db.saveAccumulator(user.id, { name: 'Mine', legs: [{ date, sport: 'football', matchId: 'leeds-vs-wolves', market: 'Match Result', pick: 'Leeds to win', home: 'Leeds', away: 'Wolves', odds: 2 }], stake: 10, placedAt: `${date}T06:00:00.000Z` })
    }
    const recent = await lostOn('2026-12-26')
    expect(await run()).toMatchObject({ sent: 0, held: 1 })
    await db.deleteAccumulator(user.id, recent.id)
    await lostOn('2026-12-25')
    expect((await run()).sent).toBe(2)
  })
  it('is dropped by the push service once its first match has started, so none arrives late', async () => {
    days[TODAY] = day([game(), game({ id: 'arsenal-women-vs-x', home: 'Leeds', kickoffUtc: '2026-12-27T10:40:00.000Z' })])
    await person('ann', { tickets: false, follow: [{ sport: 'football', name: 'Arsenal' }, { sport: 'football', name: 'Leeds' }] })
    await run()
    expect(send.mock.calls.map((c) => [c[1].title, c[2]])).toEqual([['2 matches you follow start soon', 20 * 60]])
  })
  it.each([
    // [what, device zone, sent at, kick-off, seconds each notice may wait]
    ['until 23:00 on the device', 'Africa/Johannesburg', '2026-12-27T19:41:30Z', '2026-12-27T20:15:00.000Z', [2010, 4710]],
    ['a match after 23:00 no longer than that', 'Africa/Johannesburg', '2026-12-27T20:41:00Z', '2026-12-27T21:30:00.000Z', [1140, 1140]],
    ['accumulators only while they are today\'s', 'America/New_York', '2026-12-27T21:00:00Z', '2026-12-27T21:30:00.000Z', [1800, 3600]],
    ['seconds before night', 'Africa/Johannesburg', '2026-12-27T20:59:50Z', '2026-12-27T21:30:00.000Z', [10, 10]],
    ['six hours at most', 'Africa/Johannesburg', '2026-12-27T06:30:00Z', '2026-12-27T07:00:00.000Z', [1800, 21600]],
  ])('an unreachable phone is sent it later only: %s (iteration 174)', async (_what, timeZone, sentAt, kickoffUtc, waits) => {
    days[TODAY] = day([game({ kickoffUtc })])
    await person('ann', { timeZone })
    await run(new Date(sentAt))
    expect(send.mock.calls.map((c) => [c[1].tag, c[2]])).toEqual([['matches', waits[0]], ['tickets', waits[1]]])
  })
  it('leaves out a match whose notice was closed in the app, unless it moved since', async () => {
    const key = 'football|arsenal-vs-chelsea'
    await person('a', { tickets: false, matchesSeen: { [key]: '2026-12-27T11:00:00.000Z' } })
    expect((await run()).sent).toBe(0)
    await person('b', { tickets: false, matchesSeen: { [key]: '2026-12-27T10:00:00.000Z' } })
    expect((await run()).sent).toBe(1)
  })
  it('tries again after a failure, and forgets a device its browser dropped', async () => {
    await person()
    send.mockResolvedValue('failed')
    expect(await run()).toMatchObject({ failed: 2, sent: 0 })
    send.mockResolvedValue('gone')
    expect(await run()).toMatchObject({ removed: 1 })
    expect(send).toHaveBeenCalledTimes(3)
    expect(await db.allPushDevices()).toEqual([])
  })
  it('one account that fails does not stop the others', async () => {
    await person('bad')
    await person('good')
    send.mockImplementation(async (d) => { if (d.endpoint === address('bad')) throw new Error('boom'); return 'sent' })
    expect(await run()).toMatchObject({ sent: 2, failed: 1 })
  })
  it('names three matches and counts the rest; a match after midnight opens its own day', () => {
    const soon = ['a', 'b', 'c', 'd'].map((k) => ({ key: k, at: '2026-12-27T22:30:00.000Z', home: `${k}1`, away: `${k}2`, date: '2026-12-28' }))
    expect(matchesMessage(soon, TODAY, 'Africa/Johannesburg')).toEqual({ title: '4 matches you follow start soon', body: 'a1 v a2 at 00:30; b1 v b2 at 00:30; c1 v c2 at 00:30; and 1 more.', url: '/predictions?teams=followed&date=2026-12-28', tag: 'matches' })
  })
  it('does nothing without a device', async () => {
    expect((await run()).devices).toBe(0)
    expect(await kv.get('push:keys')).toBeNull()
    expect(titles()).toEqual([])
  })
})

describe('sending', () => {
  const message = { title: 'Arsenal v Chelsea', body: 'x', url: '/', tag: 'matches' }
  /** @param {number | Error} answer */
  async function sender(answer) {
    const { device } = await person()
    const fetchImpl = vi.fn(async (/** @type {unknown} */ _url, /** @type {RequestInit} */ _init) => { if (answer instanceof Error) throw answer; return new Response(null, { status: answer }) })
    const out = await pushSender({ keys: await db.pushKeys(), contact: 'https://bp.test', fetchImpl: /** @type {typeof fetch} */ (/** @type {unknown} */ (fetchImpl)), log })(device, message, 600)
    return { out, fetchImpl }
  }
  it('is encrypted and signed, and follows no redirect', async () => {
    const { out, fetchImpl } = await sender(201)
    expect(out).toBe('sent')
    const [url, init] = /** @type {[string, RequestInit]} */ (/** @type {unknown} */ (fetchImpl.mock.calls[0]))
    expect(url).toBe(address('ann'))
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', headers: { TTL: '600', 'Content-Encoding': 'aes128gcm' } })
    expect(/** @type {Record<string, string>} */ (init.headers).Authorization).toMatch(/^vapid t=.+, k=.+/)
    expect(Buffer.from(/** @type {Uint8Array} */ (init.body)).toString('latin1')).not.toContain('Arsenal')
  })
  it.each([[410, 'gone'], [404, 'gone'], [403, 'gone'], [429, 'failed'], [500, 'failed'], [new TypeError('fetch failed'), 'failed']])('%s means %s', async (answer, outcome) => {
    expect((await sender(answer)).out).toBe(outcome)
    expect(JSON.stringify(log.mock.calls)).not.toContain('/fcm/send/')
  })
  it('goes only to the browsers\' own push services', () => {
    for (const ok of [address('x'), 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://wns2-par02p.notify.windows.com/w/?token=x']) expect(isPushAddress(ok), ok).toBe(true)
    for (const no of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.test/x', 'https://evilpush.apple.com/x', 'https://fcm.googleapis.com:8080/x', 'https://a@fcm.googleapis.com/x', 'https://169.254.169.254/', 'x', null, `${address('x')}${'y'.repeat(1000)}`]) expect(isPushAddress(no), String(no)).toBe(false)
  })
})

describe('the devices of an account', () => {
  it('share one key pair, made once', async () => {
    const [a, b] = await Promise.all([db.pushKeys(), db.pushKeys()])
    expect(a).toEqual(b)
  })
  it('a browser another account signs in to is that account\'s', async () => {
    const ann = await person('same')
    const bob = await db.createUser({ email: 'bob@example.com', passwordHash: 'x' })
    const { token } = await db.createSession(bob.id)
    await db.savePushDevice(bob.id, token, choice('same'))
    expect(await db.listPushDevices(ann.user.id)).toEqual([])
    expect(await db.deletePushDevice(ann.user.id, ann.device.id)).toBe(false)
    expect(await db.listPushDevices(bob.id)).toHaveLength(1)
  })
  it('are at most ten', async () => {
    const { user, token } = await person('d0')
    for (let i = 1; i <= MAX_PUSH_DEVICES; i++) await db.savePushDevice(user.id, token, choice(`d${i}`))
    const kept = (await db.listPushDevices(user.id)).map((d) => d.endpoint)
    expect(kept).toHaveLength(MAX_PUSH_DEVICES)
    expect(kept).toContain(address(`d${MAX_PUSH_DEVICES}`))
  })
  it('go with the account, and are in its download without their secrets', async () => {
    const { user, device } = await person()
    let text = ''
    for await (const part of await accountExport(db, /** @type {Parameters<typeof accountExport>[1]} */ (user), /** @type {Parameters<typeof accountExport>[2]} */ (/** @type {unknown} */ ({})))) text += part
    expect(JSON.parse(text).noticeDevices).toEqual([expect.objectContaining({ matches: true, follow: [{ sport: 'football', name: 'Arsenal' }] })])
    expect(text).not.toMatch(/fcm|p256dh/)
    await db.deleteUser(user.id)
    expect(await kv.get(`push:device:${device.id}`)).toBeNull()
    expect(await kv.zRangeRev('push:index', 0, -1)).toEqual([])
  })
})

describe('the API', () => {
  const store = { listDates: async () => [TODAY], getSlate: async () => null, ping: async () => true, acquireLock: vi.fn(async () => false), releaseLock: vi.fn(async () => true) }
  const appOf = (over = {}) => createApp({ db, store: /** @type {never} */ (store), log, cron: { secret: 'a-long-enough-secret', runStep: async () => ({ exitCode: 0 }) }, ...over })
  const body = () => { const { endpoint, keys, ...rest } = choice('web'); return { subscription: { endpoint, keys }, ...rest } }
  async function member(app = appOf()) {
    const agent = request.agent(app)
    await agent.post('/api/auth/register').set(CSRF).send({ email: 'm@example.com', password: 'a-long-password' }).expect(201)
    return agent
  }
  it('turns a device on and off, for someone signed in', async () => {
    await request(appOf()).get('/api/push/key').expect(401)
    const agent = await member()
    expect((await agent.get('/api/push/key').expect(200)).body).toEqual({ key: (await db.pushKeys()).publicKey })
    await agent.put('/api/push/device').send(body()).expect(403) // without the CSRF header
    await agent.put('/api/push/device').set(CSRF).send(body()).expect(204)
    expect(await db.allPushDevices()).toEqual([expect.objectContaining({ endpoint: address('web'), tickets: true, timeZone: 'Africa/Johannesburg' })])
    await agent.delete('/api/push/device').set(CSRF).send({ endpoint: address('web') }).expect(204)
    expect(await db.allPushDevices()).toEqual([])
  })
  it('signing out ends it', async () => {
    const agent = await member()
    await agent.put('/api/push/device').set(CSRF).send(body()).expect(204)
    await agent.post('/api/auth/logout').set(CSRF)
    expect(await db.allPushDevices()).toEqual([])
  })
  it('refuses an address that is not a push service, and bad keys', async () => {
    const agent = await member()
    const b = body()
    for (const bad of [{}, { ...b, subscription: { ...b.subscription, endpoint: 'https://internal.test/' } }, { ...b, subscription: { ...b.subscription, keys: { p256dh: 'x', auth: 'y' } } }, { ...b, follow: 'all' }]) {
      await agent.put('/api/push/device').set(CSRF).send(bad).expect(400)
    }
    await agent.delete('/api/push/device').set(CSRF).send({}).expect(400)
  })
  it('keeps no followed names for someone who wants no match notices, and no unknown time zone', () => {
    expect(readDevice({ ...body(), matches: false, timeZone: 'Mars/Base', ticketsSeen: 'soon' })).toMatchObject({ follow: [], timeZone: null, ticketsSeen: null })
    expect(readDevice({ ...body(), follow: [null, { sport: 'football', name: 'Premier League', kind: 'competition' }, { sport: 1 }] })?.follow).toEqual([{ sport: 'football', name: 'Premier League', kind: 'competition' }])
  })
  it('keeps which match notices were closed, checked, and only for match notices', () => {
    const at = '2026-12-27T11:00:00.000Z'
    expect(readDevice({ ...body(), matchesSeen: { 'football|a': at, 'football|b': 'soon', 'football|c': 5, ['x'.repeat(301)]: at } })?.matchesSeen).toEqual({ 'football|a': at })
    expect(readDevice({ ...body(), matchesSeen: null })?.matchesSeen).toEqual({})
    expect(readDevice({ ...body(), matches: false, matchesSeen: { 'football|a': at } })?.matchesSeen).toEqual({})
    expect(Object.keys(readDevice({ ...body(), matchesSeen: Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`football|${i}`, at])) })?.matchesSeen ?? {})).toHaveLength(100)
  })
  it('the schedule sends without the refresh lock, and says how many', async () => {
    const auth = { Authorization: 'Bearer a-long-enough-secret' }
    await request(appOf()).post('/api/cron/notices').expect(401)
    const res = await request(appOf()).post('/api/cron/notices').set(auth).expect(200)
    expect(res.body).toMatchObject({ task: 'notices', status: 'ok', devices: 0 })
    expect(store.acquireLock).not.toHaveBeenCalled()
    await request(appOf()).post('/api/cron/toString').set(auth).expect(404)
  })
  it('PUSH_NOTICES=0 stops all of them', async () => {
    const app = appOf({ pushNotices: false })
    const agent = await member(app)
    await agent.get('/api/push/key').expect(503)
    await agent.put('/api/push/device').set(CSRF).send(body()).expect(503)
    const res = await request(app).post('/api/cron/notices').set({ Authorization: 'Bearer a-long-enough-secret' }).expect(200)
    expect(res.body).toMatchObject({ status: 'skipped', reason: 'off' })
    expect(loadServerConfig({ PUSH_NOTICES: '0' }).config.pushNotices).toBe(false)
    expect(loadServerConfig({}).config.pushNotices).toBe(true)
    expect(loadServerConfig({ PUSH_NOTICES: 'no' }).errors.join()).toContain('PUSH_NOTICES')
  })
})
