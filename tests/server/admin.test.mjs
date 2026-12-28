// B11: the admin API (TEST.md ADM-01..07).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { EventEmitter } from 'node:events'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'
import { createAssistant } from '../../server/assistant.mjs'
import { createRefresher } from '../../server/refresh.mjs'
import { dataQuality, ADMIN_SETTINGS } from '../../server/admin.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { SOURCE_IDS } from '../../shared/sources.mjs'
import { slate, match, tip, partial } from '../fixtures.mjs'
import { stubNetwork, bettingexpertHtml, sportsMoleIndex, sportsMoleArticle } from '../scripts/net.mjs'
import { problemType } from '../../shared/problem.mjs'

const H = { 'X-Requested-With': 'BetPredict' }
const PW = 'correct horse battery'
const D = '2026-12-04'

/** A fake child process for the refresher: finish(code) ends it. */
function fakeSpawn() {
  const children = []
  const spawn = vi.fn(() => { const c = Object.assign(new EventEmitter(), { pid: 4242 }); children.push(c); return c })
  return { spawn, children, finish: (code = 0) => children.at(-1).emit('exit', code) }
}

/** @param {{ refresher?: object, autoUpdater?: object, fetchImpl?: Function, refreshLimitPerWindow?: number, locks?: object }} [opts] */
async function setup({ refresher, autoUpdater, fetchImpl, refreshLimitPerWindow, locks = {} } = {}) {
  const db = createDb(memoryKv(), { log: { warn: () => {} } })
  const s = slate(D, [{ key: 'football', name: 'Football', matches: [match({ id: 'a' }), match({ id: 'b', tips: [] })] }])
  const store = { listDates: async () => [D], getSlate: async () => s, getSlates: async () => [s], ping: async () => true, ...locks }
  const app = createApp({
    store, db, log: () => {}, refresher: partial(refresher), autoUpdater: partial(autoUpdater), refreshLimitPerWindow, cacheTtlMs: 0,
    assistant: createAssistant({ apiKey: 'k', model: 'env/model', fetchImpl: partial(fetchImpl ?? vi.fn()) }),
  })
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
  return { app, db, admin, user, as, slate: s }
}

describe('ADM-01 access', () => {
  it('every admin route is 401 signed out and 403 for a user', async () => {
    const { app, as, user } = await setup()
    const routes = [['get', '/api/admin/sources'], ['put', '/api/admin/sources/sk'], ['get', '/api/admin/jobs'], ['get', '/api/admin/jobs/x'], ['get', '/api/admin/refresh'], ['post', '/api/admin/refresh'], ['get', '/api/admin/quality'], ['get', '/api/admin/users'], ['patch', '/api/admin/users/x'], ['get', '/api/admin/settings'], ['put', '/api/admin/settings'], ['get', '/api/admin/usage'], ['get', '/api/admin/audit']]
    for (const [m, p] of routes) {
      const anon = await request(app)[m](p).set(H).send({})
      expect([p, anon.status]).toEqual([p, 401])
      const u = await as(user)[m](p, {})
      expect([p, u.status, u.body.type]).toEqual([p, 403, problemType('forbidden')])
    }
  })
  it('changes need the CSRF header even for an admin', async () => {
    const { app, admin } = await setup()
    expect((await request(app).put('/api/admin/sources/sk').set('Cookie', admin.cookie).send({ enabled: false })).status).toBe(403)
  })
})

describe('ADM-02 sources', () => {
  it('lists the registry with switches and the last run; a toggle persists and the next fetch skips the source', async () => {
    const { as, admin, db } = await setup()
    const list = (await as(admin).get('/api/admin/sources')).body
    expect(list.map((s) => s.id)).toEqual(SOURCE_IDS)
    expect(list.find((s) => s.id === 'sk')).toMatchObject({ enabled: true, kind: 'scrape', lastRun: null, configured: true })
    expect(list.find((s) => s.id === 'oddsapi')).toMatchObject({ envVar: 'THE_ODDS_API_KEY' })

    expect((await as(admin).put('/api/admin/sources/sk', { enabled: false })).body).toEqual({ id: 'sk', enabled: false })
    expect((await as(admin).put('/api/admin/sources/sm', { enabled: false })).status).toBe(200)
    expect((await as(admin).put('/api/admin/sources/sm', { enabled: true })).status).toBe(200)
    expect((await db.getSettings())['sources.disabled']).toEqual(['sk'])
    expect((await as(admin).put('/api/admin/sources/nope', { enabled: false })).status).toBe(404)
    expect((await as(admin).put('/api/admin/sources/sk', { enabled: 'no' })).status).toBe(400)

    // The next run reads the switch: Sportskeeda is not contacted.
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fetchFn = stubNetwork([
      [/sportsmole\.co\.uk\/football\/premier-league/, sportsMoleArticle('Arsenal', 2, 0, 'Chelsea')],
      ['https://www.sportsmole.co.uk/football/preview/', sportsMoleIndex([['arsenal', 'chelsea']])],
      ['https://www.bettingexpert.com/football', bettingexpertHtml('football', [['arsenal-vs-chelsea', '15:00', 'Arsenal', 'Chelsea']])],
    ])
    const { run } = await import('../../scripts/fetch-predictions.mjs')
    const dir = await mkdtemp(join(tmpdir(), 'bp-'))
    await run({ dateISO: D, out: join(dir, 'p.json'), save: vi.fn(), load: async () => null, aiKey: '', env: {}, db: async () => db })
    expect(fetchFn.mock.calls.some(([u]) => String(u).includes('sportskeeda'))).toBe(false)
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    const after = (await as(admin).get('/api/admin/sources')).body
    expect(after.find((s) => s.id === 'sk')).toMatchObject({ enabled: false, lastRun: { status: 'disabled', count: 0 } })
    expect(after.find((s) => s.id === 'sm').lastRun).toMatchObject({ status: 'ok', count: 1, jobId: expect.any(String) })
  })
})

describe('ADM-03 jobs', () => {
  it('lists jobs and failures as recorded, and reads one', async () => {
    const { as, admin, db } = await setup()
    const ok = await db.createJob('fetch', { date: D })
    await db.finishJob(ok.id, { status: 'ok', meta: { sources: { sm: { status: 'ok', count: 3 } } } })
    const bad = await db.createJob('fetch', { date: D })
    await db.finishJob(bad.id, { status: 'error', error: 'sk: HTTP 503', meta: { sources: { sk: { status: 'error', count: 0, error: 'HTTP 503' } } } })
    const all = (await as(admin).get('/api/admin/jobs')).body
    expect(all.map((j) => j.id).sort()).toEqual([ok.id, bad.id].sort())
    const failures = (await as(admin).get('/api/admin/jobs?failures=1')).body
    expect(failures.map((j) => [j.id, j.status, j.error])).toEqual([[bad.id, 'error', 'sk: HTTP 503']])
    expect((await as(admin).get(`/api/admin/jobs/${bad.id}`)).body).toEqual(await db.getJob(bad.id))
    expect((await as(admin).get('/api/admin/jobs/nope')).status).toBe(404)
    expect((await as(admin).get('/api/admin/jobs?limit=1')).body).toHaveLength(1)
  })
})

describe('ADM-04 manual refresh', () => {
  it('starts one run; a second while it runs is 409; finished runs are reported; it is rate limited', async () => {
    const sp = fakeSpawn()
    const refresher = createRefresher({ spawn: sp.spawn, command: 'node', args: ['fetch.mjs'] })
    const { as, admin } = await setup({ refresher, refreshLimitPerWindow: 3 })
    const first = await as(admin).post('/api/admin/refresh')
    expect(first.status).toBe(202)
    expect(first.body.running).toMatchObject({ by: admin.id, pid: 4242, startedAt: expect.any(String) })
    expect(sp.spawn).toHaveBeenCalledWith('node', ['fetch.mjs'], expect.objectContaining({ stdio: 'ignore' }))
    const second = await as(admin).post('/api/admin/refresh')
    expect([second.status, second.body.type]).toEqual([409, problemType('refresh_running')])
    expect(sp.spawn).toHaveBeenCalledTimes(1)
    sp.finish(0)
    expect((await as(admin).get('/api/admin/refresh')).body).toMatchObject({ available: true, running: null, last: { exitCode: 0 } })
    expect((await as(admin).post('/api/admin/refresh')).status).toBe(202)
    sp.finish(1)
    const limited = await as(admin).post('/api/admin/refresh')
    expect([limited.status, limited.body.type]).toEqual([429, problemType('rate_limited')])
  })
  it('iteration 84 (code review F9): it takes the shared refresh lock, refuses while another process holds it, and frees it when the run ends', async () => {
    /** @type {Map<string, { owner: string, ttlMs: number }>} */
    const held = new Map()
    const locks = {
      acquireLock: vi.fn(async (name, owner, ttlMs) => { if (held.has(name)) return false; held.set(name, { owner, ttlMs }); return true }),
      releaseLock: vi.fn(async (name, owner) => { if (held.get(name)?.owner !== owner) return false; held.delete(name); return true }),
    }
    const sp = fakeSpawn()
    const refresher = createRefresher({ spawn: sp.spawn, command: 'node', args: ['fetch.mjs'] })
    const { as, admin } = await setup({ refresher, refreshLimitPerWindow: 10, locks })
    // The automatic updater, a scheduled run or the host cron script on another process.
    held.set('refresh', { owner: 'other-process', ttlMs: 1 })
    const refused = await as(admin).post('/api/admin/refresh')
    expect([refused.status, refused.body.type]).toEqual([409, problemType('refresh_locked')])
    expect(sp.spawn).not.toHaveBeenCalled()
    held.delete('refresh')
    expect((await as(admin).post('/api/admin/refresh')).status).toBe(202)
    expect(held.get('refresh')).toMatchObject({ ttlMs: 30 * 60_000 })
    // While the run lasts, another process cannot take it.
    expect(await locks.acquireLock('refresh', 'other-process', 1)).toBe(false)
    sp.finish(0)
    await vi.waitFor(() => expect(held.has('refresh')).toBe(false))
    expect(locks.releaseLock).toHaveBeenCalledWith('refresh', expect.any(String))
  })

  it('without a refresher the server says so; a spawn error ends the run', async () => {
    const { as, admin } = await setup()
    expect((await as(admin).post('/api/admin/refresh')).status).toBe(503)
    expect((await as(admin).get('/api/admin/refresh')).body).toEqual({ available: false, running: null, last: null, auto: null })
    const sp = fakeSpawn()
    const log = vi.fn()
    const r = createRefresher({ spawn: sp.spawn, log })
    const run = r.start('u')
    sp.children[0].emit('error', new Error('ENOENT'))
    sp.children[0].emit('exit', null) // after an error: ignored
    await run.done
    expect(r.running()).toBeNull()
    expect(r.last()).toMatchObject({ exitCode: -1, error: 'ENOENT', steps: [{ name: 'fetch', exitCode: -1 }] })
    expect(sp.spawn).toHaveBeenCalledTimes(1) // a failed fetch does not go on to settle
    expect(log).toHaveBeenCalledWith('error', 'refresh_finished', { exitCode: -1, error: 'ENOENT', steps: 'fetch:-1' })
    const again = r.start(null)
    sp.finish(null)
    await again.done
    expect(r.last().exitCode).toBe(-1)
  })

  it('FRESH regression: a refresh runs fetch then settle, and tells the API when it is done', async () => {
    const sp = fakeSpawn()
    const onDone = vi.fn()
    const r = createRefresher({ spawn: sp.spawn, command: 'node', steps: { fetch: ['fetch.mjs'], settle: ['settle.mjs'] }, onDone })
    const run = r.start('admin')
    expect(run.steps).toEqual(['fetch', 'settle'])
    expect(sp.spawn).toHaveBeenLastCalledWith('node', ['fetch.mjs'], expect.anything())
    sp.finish(0)
    await vi.waitFor(() => expect(sp.spawn).toHaveBeenCalledTimes(2))
    expect(sp.spawn).toHaveBeenLastCalledWith('node', ['settle.mjs'], expect.anything())
    expect(r.running()).toMatchObject({ step: 'settle' })
    sp.finish(0)
    const last = await run.done
    expect(last).toMatchObject({ exitCode: 0, by: 'admin', steps: [{ name: 'fetch', exitCode: 0 }, { name: 'settle', exitCode: 0 }] })
    expect(onDone).toHaveBeenCalledWith(last)
    // settle only, e.g. during the day
    const settleOnly = r.start('auto', ['settle'])
    sp.finish(0)
    expect((await settleOnly.done).steps).toEqual([{ name: 'settle', exitCode: 0 }])
  })

  it('FRESH-04 the refresh status shows the automatic updater and its last error', async () => {
    const autoUpdater = { status: () => ({ enabled: true, minutes: 60, nextAt: '2026-12-07T11:00:00.000Z', lastTick: { at: '2026-12-07T10:00:00.000Z', ran: true, exitCode: 1, error: 'boom' } }) }
    const { as, admin } = await setup({ refresher: createRefresher({ spawn: fakeSpawn().spawn }), autoUpdater })
    expect((await as(admin).get('/api/admin/refresh')).body.auto).toMatchObject({ enabled: true, lastTick: { exitCode: 1, error: 'boom' } })
  })

  it('reports a spawn that throws, and survives a throwing listener', async () => {
    const r = createRefresher({ spawn: () => { throw new Error('EAGAIN') }, onDone: () => { throw new Error('listener') } })
    expect(await r.start('x', ['settle']).done).toMatchObject({ exitCode: -1, error: 'EAGAIN' })
    expect(r.running()).toBeNull()
  })
})

describe('ADM-05 data quality', () => {
  it('counts unpriced matches, missing probabilities, unsettled past matches, unlisted matches and slate age', () => {
    const now = new Date('2026-12-04T12:00:00Z')
    const today = slate(D, [{ key: 'football', name: 'Football', matches: [
      match({ id: 'priced', probs: { home: 0.5, draw: 0.3, away: 0.2 }, tips: [tip('oddsapi', 'Match Result', 'Arsenal to win', { odds: 2, oddsKind: 'bookmaker' })] }),
      match({ id: 'bare', probs: null, tips: [tip('sm', 'Match Result', 'Draw')], link: 'https://www.sportsmole.co.uk/x' }),
      match({ id: 'empty', probs: null, tips: [] }),
      match({ id: 'retired', probs: null, tips: [{ ...tip('model', 'Match Result', 'Arsenal to win'), retired: true }] }), // placeholder only: no prediction
    ] }])
    today.generatedAt = '2026-12-04T09:30:00.000Z'
    today.ingest = { providers: { sm: { status: 'ok' }, sk: { status: 'degraded', error: 'page changed' }, oddsapi: { status: 'not_configured' } } }
    const yesterday = slate('2026-12-03', [{ key: 'football', name: 'Football', matches: [
      match({ id: 'settled', result: { status: 'won', score: '1-0' } }), match({ id: 'open' }),
    ] }])
    expect(dataQuality({ dates: [D, '2026-12-03'], slates: [partial(today), partial(yesterday)] }, now)).toEqual({
      slateDate: D, generatedAt: '2026-12-04T09:30:00.000Z', slateAgeMinutes: 150,
      matches: 4, unpriced: 3, withoutProbabilities: 3, withoutPredictions: 2, unlisted: 1,
      unsettledPast: 1, pastMatches: 2, retainedDays: 2, noResultSource: 0, coverageGaps: [],
      sourcesWithProblems: [{ id: 'sk', status: 'degraded', error: 'page changed' }],
    })
    expect(dataQuality({}, now)).toMatchObject({ slateDate: null, slateAgeMinutes: null, matches: 0, unsettledPast: 0 })
  })
  it('lists a source whose own day was read but not a coming one (iteration 142)', () => {
    const today = slate(D, [])
    today.ingest = { providers: { sm: { status: 'ok' }, sa: { status: 'ok', count: 9, daysMissed: ['2026-12-05'] }, sk: { status: 'ok', daysMissed: [] } } }
    expect(dataQuality({ dates: [D], slates: [partial(today)] }).sourcesWithProblems).toEqual([{ id: 'sa', status: 'ok', error: null, daysMissed: ['2026-12-05'] }])
  })
  it('IMP-03-7 reports tipped matches with no result source, per competition', () => {
    const old = slate('2026-12-01', [{ key: 'football', name: 'Football', matches: [
      match({ id: 'hib', home: 'Hibernian', away: 'Rangers', tips: [tip('sm', 'Match Result', 'Draw')], resultSource: { provider: null, competition: 'Scottish Premiership' } }),
      match({ id: 'bla', home: 'Blackburn', away: 'Norwich', tips: [tip('sm', 'Match Result', 'Draw')], resultSource: { provider: 'football-data.org', competition: 'Championship' } }),
    ] }])
    const q = dataQuality({ dates: ['2026-12-01'], slates: [partial(old)] }, new Date('2026-12-07T00:00:00Z'))
    expect(q.noResultSource).toBe(1)
    expect(q.coverageGaps).toEqual([expect.objectContaining({ sport: 'football', competition: 'Scottish Premiership', tipped: 1, noSource: 1, noSourceFinal: 1 })])
  })
  it('is served to admins', async () => {
    const { as, admin } = await setup()
    expect((await as(admin).get('/api/admin/quality')).body).toMatchObject({ slateDate: D, matches: 2, withoutPredictions: 1 })
  })
})

describe('ADM-06 users', () => {
  it('lists users, changes a role, and disabling signs the user out everywhere and blocks sign-in', async () => {
    const { app, as, admin, user } = await setup()
    const list = (await as(admin).get('/api/admin/users')).body
    expect(list.map((u) => [u.email, u.role, u.disabled])).toEqual([['admin@example.com', 'admin', false], ['user@example.com', 'user', false]])
    expect(list[0].passwordHash).toBeUndefined()

    expect((await as(admin).patch(`/api/admin/users/${user.id}`, { role: 'admin' })).body).toMatchObject({ role: 'admin' })
    expect((await as(admin).patch(`/api/admin/users/${user.id}`, { role: 'user' })).body).toMatchObject({ role: 'user' })
    expect((await as(user).get('/api/auth/me')).status).toBe(200)
    expect((await as(admin).patch(`/api/admin/users/${user.id}`, { disabled: true })).body).toMatchObject({ disabled: true })
    expect((await as(user).get('/api/auth/me')).status).toBe(401) // session revoked
    const login = await request(app).post('/api/auth/login').set(H).send({ email: 'user@example.com', password: PW })
    expect([login.status, login.body.type]).toEqual([403, problemType('account_disabled')])
    expect((await request(app).post('/api/auth/login').set(H).send({ email: 'user@example.com', password: 'wrong password!' })).status).toBe(401) // no hint without the password
    await as(admin).patch(`/api/admin/users/${user.id}`, { disabled: false })
    expect((await request(app).post('/api/auth/login').set(H).send({ email: 'user@example.com', password: PW })).status).toBe(200)
  })
  it('rejects bad changes, unknown users and changes to the admin\'s own account', async () => {
    const { as, admin, user } = await setup()
    expect((await as(admin).patch(`/api/admin/users/${user.id}`, { role: 'owner' })).status).toBe(400)
    expect((await as(admin).patch(`/api/admin/users/${user.id}`, { disabled: 'yes' })).status).toBe(400)
    expect((await as(admin).patch(`/api/admin/users/${user.id}`, {})).status).toBe(400)
    expect((await as(admin).patch('/api/admin/users/nope', { role: 'user' })).status).toBe(404)
    const self = await as(admin).patch(`/api/admin/users/${admin.id}`, { role: 'user' })
    expect([self.status, self.body.type]).toEqual([400, problemType('self_change')])
    expect((await as(admin).patch(`/api/admin/users/${admin.id}`, { disabled: true })).status).toBe(400)
  })
})

describe('ADM-06b self-exclusion in the user list (Phase 4)', () => {
  it('shows the end of a running break, not an ended one, and the break cannot be lifted', async () => {
    const { db, as, admin, user } = await setup()
    const until = new Date(Date.now() + 7 * 86_400_000).toISOString()
    await db.updateUser(user.id, { excludedUntil: until })
    const row = (list) => list.find((u) => u.id === user.id)
    expect(row((await as(admin).get('/api/admin/users')).body).excludedUntil).toBe(until)
    expect(row((await as(admin).get('/api/admin/users')).body).excludedAt).toBeUndefined()
    expect((await as(admin).get('/api/admin/users')).body.find((u) => u.id === admin.id).excludedUntil).toBeNull()

    // Not an admin action: a patch naming only the break changes nothing.
    const lift = await as(admin).patch(`/api/admin/users/${user.id}`, { excludedUntil: null })
    expect(lift.status).toBe(400)
    expect((await as(admin).patch(`/api/admin/users/${user.id}`, { role: 'user', excludedUntil: null })).body.excludedUntil).toBe(until)
    expect((await db.getUser(user.id)).excludedUntil).toBe(until)

    await db.updateUser(user.id, { excludedUntil: null }) // an end never moves a running break earlier
    await db.updateUser(user.id, { excludedUntil: new Date(Date.now() - 1000).toISOString() })
    expect(row((await as(admin).get('/api/admin/users')).body).excludedUntil).toBeNull()
  })
})

describe('ADM-07 assistant settings and usage', () => {
  /** @type {(content: string | null) => Response} */
  const reply = (content) => partial({ ok: true, status: 200, json: async () => ({ model: 'm', usage: { total_tokens: 1 }, choices: [{ message: { content }, finish_reason: 'stop' }] }) })
  /** @type {() => Response} */
  const loop = () => partial({ ok: true, status: 200, json: async () => ({ model: 'm', usage: {}, choices: [{ message: { content: null, tool_calls: [{ id: 'c', type: 'function', function: { name: 'get_accumulator', arguments: '{}' } }] }, finish_reason: 'tool_calls' }] }) })

  it('validates and stores settings, and the assistant uses them on its next request', async () => {
    const fetchImpl = vi.fn(async (/** @type {string} */ _u, /** @type {RequestInit} */ _o) => reply('Hi.'))
    const { app, as, admin } = await setup({ fetchImpl })
    expect((await as(admin).get('/api/admin/settings')).body).toEqual({ 'assistant.enabled': true, 'assistant.model': '', 'assistant.ratePerMin': null, 'assistant.maxToolRounds': null })
    expect(Object.keys((await as(admin).get('/api/admin/settings')).body)).toEqual(ADMIN_SETTINGS)
    for (const bad of [{ 'assistant.ratePerMin': 0 }, { 'assistant.ratePerMin': 2.5 }, { 'assistant.maxToolRounds': 9 }, { 'assistant.model': 'x y' }, { 'assistant.enabled': 'yes' }, { 'sources.disabled': [] }, {}]) {
      expect([bad, (await as(admin).put('/api/admin/settings', bad)).status]).toEqual([bad, 400])
    }
    // A bad value in a batch changes nothing.
    await as(admin).put('/api/admin/settings', { 'assistant.model': 'other/model', 'assistant.maxToolRounds': 0 })
    expect((await as(admin).get('/api/admin/settings')).body['assistant.model']).toBe('')

    const ask = () => request(app).post('/api/assistant').set(H).send({ messages: [{ role: 'user', content: 'hi' }] })
    expect((await as(admin).put('/api/admin/settings', { 'assistant.model': 'other/model' })).body['assistant.model']).toBe('other/model')
    await ask()
    expect(JSON.parse(String(fetchImpl.mock.calls[fetchImpl.mock.calls.length - 1][1].body)).model).toBe('other/model')
    expect((await request(app).get('/api/assistant')).body).toEqual({ configured: true, model: 'other/model' })

    await as(admin).put('/api/admin/settings', { 'assistant.enabled': false })
    expect((await ask()).body).toMatchObject({ type: problemType('assistant_disabled') })
    expect((await request(app).get('/api/assistant')).body).toEqual({ configured: false, model: null })
    await as(admin).put('/api/admin/settings', { 'assistant.enabled': true, 'assistant.model': '' })
    await ask()
    expect(JSON.parse(String(fetchImpl.mock.calls[fetchImpl.mock.calls.length - 1][1].body)).model).toBe('env/model')

    // The round cap: 1 round of tools, then the model must answer.
    fetchImpl.mockReset()
    fetchImpl.mockImplementation(async (_u, o) => (JSON.parse(String(o.body)).tool_choice === 'none' ? reply('Done.') : loop()))
    await as(admin).put('/api/admin/settings', { 'assistant.maxToolRounds': 1 })
    await ask()
    expect(fetchImpl).toHaveBeenCalledTimes(2)

    // The rate limit.
    fetchImpl.mockImplementation(async () => reply('Hi.'))
    await as(admin).put('/api/admin/settings', { 'assistant.ratePerMin': 1, 'assistant.maxToolRounds': null })
    const limited = await ask()
    expect([limited.status, limited.body.type]).toEqual([429, problemType('rate_limited')])
  })

  it('shows the tool-usage counters', async () => {
    const { as, admin, db } = await setup()
    expect((await as(admin).get('/api/admin/usage')).body).toEqual([])
    await db.recordToolUse('build_accumulator', true)
    await db.recordToolUse('build_accumulator', false)
    await db.recordToolUse('get_fixtures', true)
    expect((await as(admin).get('/api/admin/usage')).body).toEqual([
      { tool: 'build_accumulator', calls: 2, errors: 1 }, { tool: 'get_fixtures', calls: 1, errors: 0 },
    ])
  })

  it('without the database the server configuration applies', async () => {
    const fetchImpl = vi.fn(async (/** @type {string} */ _u, /** @type {RequestInit} */ _o) => reply('Hi.'))
    const s = slate(D, [])
    const store = { listDates: async () => [D], getSlate: async () => s, getSlates: async () => [s], ping: async () => true }
    const log = vi.fn()
    const app = createApp({ store, db: partial({ getSettings: async () => { throw new Error('redis down') } }), log, cacheTtlMs: 0, assistant: createAssistant({ apiKey: 'k', model: 'env/model', fetchImpl }) })
    expect((await request(app).get('/api/assistant')).body).toEqual({ configured: true, model: 'env/model' })
    expect(log).toHaveBeenCalledWith('warn', 'settings_unavailable', { error: 'redis down' })
  })
})

beforeEach(() => { vi.restoreAllMocks() })
