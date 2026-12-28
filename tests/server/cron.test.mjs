// V-4: scheduled endpoints. Bearer CRON_SECRET (constant time, never logged), the shared
// refresh lock, idempotent fetch (skipped while the slate is fresh, run on a new local day),
// job records, and failures reported instead of passed.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import request from 'supertest'
import { createApp } from '../../server/app.mjs'
import { bearerMatches, stepRunner, CRON_LOCK, CRON_FRESH_MINUTES, CRON_TASKS_DEFERRED } from '../../server/cron.mjs'
import { createRefresher } from '../../server/refresh.mjs'
import { loadServerConfig } from '../../server/config.mjs'
import { buildApp } from '../../server/build.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { localDate, slateZone, addDays } from '../../shared/dates.mjs'
import { partial } from '../fixtures.mjs'
import { problemType } from '../../shared/problem.mjs'

const SECRET = 'cron-secret-0123456789abcdef'
const auth = { Authorization: `Bearer ${SECRET}` }
const minutesAgo = (m) => new Date(Date.now() - m * 60_000).toISOString()
const today = () => localDate(new Date(), slateZone())

/** A data store with a Redis-like NX lock, holding one slate (or none). */
function fakeStore(latest) {
  const locks = new Map()
  return {
    locks,
    listDates: vi.fn(async () => (latest ? [latest.slateDate] : [])),
    getSlate: vi.fn(async () => latest),
    getSlates: vi.fn(async () => []),
    ping: vi.fn(async () => true),
    acquireLock: vi.fn(async (name, owner) => { if (locks.has(name)) return false; locks.set(name, owner); return true }),
    releaseLock: vi.fn(async (name, owner) => { if (locks.get(name) !== owner) return false; locks.delete(name); return true }),
  }
}

function setup({ latest = { slateDate: today(), generatedAt: minutesAgo(90) }, secret = SECRET, runStep = vi.fn(async () => ({ exitCode: 0 })) } = {}) {
  const store = fakeStore(latest)
  const db = createDb(memoryKv(), { log: { warn: () => {} } })
  const logs = []
  const log = (level, msg, extra) => logs.push({ level, msg, ...extra })
  const app = createApp({ store, db, log, cron: { secret, runStep } })
  return { app, store, db, runStep, logs }
}

describe('cron routes and the store', () => {
  it('refuse to start with a store that has no lock calls', () => {
    const { acquireLock: _a, releaseLock: _r, ...noLocks } = fakeStore({ slateDate: today(), generatedAt: minutesAgo(90) })
    const db = createDb(memoryKv(), { log: { warn: () => {} } })
    expect(() => createApp({ store: noLocks, db, log: () => {}, cron: { secret: SECRET, runStep: async () => ({ exitCode: 0 }) } })).toThrow(/acquireLock and releaseLock/)
    expect(() => createApp({ store: noLocks, db, log: () => {} })).not.toThrow()
  })
})

describe('V-4 bearerMatches', () => {
  it('accepts exactly "Bearer <secret>" and nothing else', () => {
    expect(bearerMatches(`Bearer ${SECRET}`, SECRET)).toBe(true)
    for (const h of [undefined, '', SECRET, `bearer ${SECRET}`, `Bearer ${SECRET} `, `Bearer ${SECRET}x`, 'Bearer ', `Basic ${SECRET}`]) {
      expect(bearerMatches(h, SECRET)).toBe(false)
    }
    expect(bearerMatches(`Bearer ${SECRET}`, null)).toBe(false)
  })
})

describe('V-4 /api/cron access', () => {
  it('does not exist when the app has no cron option', async () => {
    const app = createApp({ store: fakeStore(null), log: () => {} })
    expect((await request(app).post('/api/cron/fetch').set(auth).set('X-Requested-With', 'BetPredict')).status).toBe(404)
  })

  it('answers 503 without a secret, and runs nothing', async () => {
    const { app, runStep } = setup({ secret: null })
    const res = await request(app).post('/api/cron/settle').set(auth)
    expect(res.status).toBe(503)
    expect(res.body.type).toBe(problemType('cron_unavailable'))
    expect(runStep).not.toHaveBeenCalled()
  })

  it('answers 401 for a missing or wrong token, logs the attempt without the token', async () => {
    const { app, runStep, logs } = setup()
    expect((await request(app).post('/api/cron/fetch')).status).toBe(401)
    expect((await request(app).post('/api/cron/fetch').set('Authorization', 'Bearer wrong-wrong-wrong-wrong')).status).toBe(401)
    expect(runStep).not.toHaveBeenCalled()
    expect(logs.filter((l) => l.msg === 'cron_unauthorized')).toHaveLength(2)
    expect(JSON.stringify(logs)).not.toMatch(/wrong-wrong|cron-secret/)
  })

  it('needs no CSRF header (a scheduler has no browser), is not cached, and only knows its tasks', async () => {
    const { app } = setup()
    const res = await request(app).post('/api/cron/settle').set(auth)
    expect(res.status).toBe(200)
    expect(res.headers['cache-control']).toBe('no-store')
    expect((await request(app).post('/api/cron/delete-everything').set(auth)).status).toBe(404)
    expect((await request(app).get('/api/cron/settle').set(auth)).status).toBe(404)
  })
})

describe('V-4 /api/cron/fetch is idempotent', () => {
  it('runs when the newest slate is stale, records the job, releases the lock', async () => {
    const { app, store, db, runStep } = setup({ latest: { slateDate: today(), generatedAt: minutesAgo(CRON_FRESH_MINUTES + 1) } })
    const res = await request(app).post('/api/cron/fetch').set(auth)
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ task: 'fetch', status: 'ok' })
    expect(runStep).toHaveBeenCalledWith('fetch')
    const [job] = await db.listJobs(5)
    expect(job).toMatchObject({ id: res.body.jobId, type: 'cron:fetch', status: 'ok', meta: { by: 'schedule' } })
    expect(store.locks.size).toBe(0)
  })

  it('is skipped while the slate is fresh (a duplicate or late delivery does nothing)', async () => {
    const { app, db, runStep } = setup({ latest: { slateDate: today(), generatedAt: minutesAgo(5) } })
    const res = await request(app).post('/api/cron/fetch').set(auth)
    expect(res.body).toMatchObject({ task: 'fetch', status: 'skipped', reason: 'fresh', slateDate: today() })
    expect(runStep).not.toHaveBeenCalled()
    expect(await db.listJobs(5)).toEqual([])
  })

  it('runs on the first call of a new local day even if the last slate is minutes old (midnight tickets)', async () => {
    const { app, runStep } = setup({ latest: { slateDate: addDays(today(), -1), generatedAt: minutesAgo(2) } })
    expect((await request(app).post('/api/cron/fetch').set(auth)).body.status).toBe('ok')
    expect(runStep).toHaveBeenCalledWith('fetch')
  })

  it('runs when there is no slate at all', async () => {
    const { app, runStep } = setup({ latest: null })
    expect((await request(app).post('/api/cron/fetch').set(auth)).body.status).toBe('ok')
    expect(runStep).toHaveBeenCalledOnce()
  })

  it('two overlapping deliveries: one runs, the other is skipped as locked', async () => {
    /** @type {() => void} */
    let finish = () => {}
    const runStep = vi.fn(() => new Promise((resolve) => { finish = () => resolve({ exitCode: 0 }) }))
    const { app, store } = setup({ runStep })
    const first = request(app).post('/api/cron/fetch').set(auth).then((r) => r)
    await vi.waitFor(() => expect(runStep).toHaveBeenCalledOnce())
    const second = await request(app).post('/api/cron/fetch').set(auth)
    expect(second.body).toEqual({ task: 'fetch', status: 'skipped', reason: 'locked' })
    finish()
    expect((await first).body.status).toBe('ok')
    expect(runStep).toHaveBeenCalledOnce()
    expect(store.acquireLock).toHaveBeenCalledWith(CRON_LOCK, expect.any(String), expect.any(Number))
    expect(store.locks.size).toBe(0)
  })
})

describe('V-4 /api/cron failures are reported', () => {
  it('a failed step answers 500 and records the error', async () => {
    const runStep = vi.fn(async () => ({ exitCode: 1, error: 'slate 2026-12-10 not saved: down' }))
    const { app, db, logs } = setup({ runStep })
    const res = await request(app).post('/api/cron/settle').set(auth)
    expect(res.status).toBe(500)
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/)
    expect(res.body).toMatchObject({ type: 'urn:betpredict:problem:cron_step_failed', status: 500, task: 'settle', detail: 'slate 2026-12-10 not saved: down' })
    expect((await db.listJobs(5))[0]).toMatchObject({ type: 'cron:settle', status: 'error', error: 'slate 2026-12-10 not saved: down' })
    expect(logs.some((l) => l.level === 'error' && l.msg === 'cron_finished')).toBe(true)
  })

  it('a throwing runner or store answers 500 cron_failed and still frees the lock', async () => {
    const runStep = vi.fn(async () => { throw new Error('boom') })
    const { app, store, db } = setup({ runStep })
    const res = await request(app).post('/api/cron/settle').set(auth)
    expect(res.status).toBe(500)
    expect(res.body).toMatchObject({ task: 'settle', status: 500, type: 'urn:betpredict:problem:cron_failed' })
    expect((await db.listJobs(5))[0]).toMatchObject({ status: 'error', error: 'boom' })
    expect(store.locks.size).toBe(0)

    const broken = setup()
    broken.store.listDates.mockRejectedValueOnce(new Error('redis down'))
    expect((await request(broken.app).post('/api/cron/fetch').set(auth)).status).toBe(500)
    expect(broken.store.locks.size).toBe(0)
  })

  it('still runs when the job record cannot be written', async () => {
    const store = fakeStore({ slateDate: today(), generatedAt: minutesAgo(90) })
    const runStep = vi.fn(async () => ({ exitCode: 0 }))
    const logs = []
    const db = { createJob: async () => { throw new Error('db down') }, finishJob: vi.fn() }
    const app = createApp({ store, db: partial(db), log: (level, msg) => logs.push(msg), cron: { secret: SECRET, runStep } })
    const res = await request(app).post('/api/cron/settle').set(auth)
    expect(res.body).toMatchObject({ status: 'ok', jobId: null })
    expect(logs).toContain('cron_job_record_failed')
  })
})

describe('a daily job that did not run is caught up the same day (iteration 178, code review G13)', () => {
  // Fake dates only: the requests need real timers. 05:15 on 28 December in Johannesburg.
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T03:15:00Z') }) })
  afterEach(() => { vi.useRealTimers() })
  const daily = (runStep = vi.fn(async () => ({ exitCode: 0 }))) => {
    const store = fakeStore({ slateDate: today(), generatedAt: minutesAgo(1) })
    const db = createDb(memoryKv(), { log: { warn: () => {} } })
    const logs = []
    const app = createApp({ store, db, log: (level, msg, extra) => logs.push({ level, msg, ...extra }), cron: { secret: SECRET, runStep, tasks: CRON_TASKS_DEFERRED } })
    return { store, db, logs, runStep, call: async (task) => (await request(app).post(`/api/cron/${task}`).set(auth)) }
  }

  it.each(['backup', 'accounts'])('%s: skipped at the lock, with a warning; the next call runs it, and the one after does nothing', async (task) => {
    const t = daily()
    t.store.locks.set(CRON_LOCK, 'the hourly run')
    expect((await t.call(task)).body).toEqual({ task, status: 'skipped', reason: 'locked' })
    expect(t.logs).toContainEqual({ level: 'warn', msg: 'cron_skipped', task, reason: 'locked' })
    t.store.locks.clear()
    const res = await t.call(`${task}-missed`)
    expect(res.body).toMatchObject({ task, status: 'ok' })
    expect((await t.db.listJobs(5)).map((j) => j.type)).toEqual([`cron:${task}`])
    expect((await t.call(`${task}-missed`)).body).toEqual({ task, status: 'skipped', reason: 'done' })
    expect(t.runStep.mock.calls).toEqual([[task]])
    expect(t.store.locks.size).toBe(0)
    // One started by hand always runs: a backup before a risky change must not be skipped.
    expect((await t.call(task)).body.status).toBe('ok')
  })
  it('a failed run is tried again, and yesterday\'s success does not count, by the slate day', async () => {
    const t = daily(vi.fn(async () => ({ exitCode: 0 })).mockResolvedValueOnce({ exitCode: 0 }).mockResolvedValueOnce({ exitCode: 1 }))
    vi.setSystemTime(new Date('2026-12-27T21:59:00Z')) // 23:59 the day before in Johannesburg
    expect((await t.call('backup')).status).toBe(200)
    vi.setSystemTime(new Date('2026-12-28T02:15:00Z'))
    expect((await t.call('backup')).status).toBe(500)
    vi.setSystemTime(new Date('2026-12-28T03:15:00Z'))
    expect((await t.call('backup-missed')).body.status).toBe('ok')
  })
  it('runs when the record of the last run cannot be read', async () => {
    const t = daily()
    t.db.lastSuccessfulJob = async () => { throw new Error('down') }
    expect((await t.call('backup-missed')).body.status).toBe('ok')
  })
  it('exists for the daily jobs of the runtime only', async () => {
    expect((await daily().call('fetch-missed')).status).toBe(404)
    const { app } = setup() // the container: no backup task
    expect((await request(app).post('/api/cron/backup-missed').set(auth)).status).toBe(404)
  })
})

describe('V-4 stepRunner', () => {
  it('runs one named step and reports its outcome; busy is a failure', async () => {
    const steps = { fetch: vi.fn(async () => {}), settle: vi.fn(async () => { throw new Error('no results') }) }
    const refresher = createRefresher({ steps })
    expect(await stepRunner(refresher)('fetch')).toEqual({ exitCode: 0 })
    expect(steps.settle).not.toHaveBeenCalled()
    expect(await stepRunner(refresher)('settle')).toEqual({ exitCode: 1, error: 'no results' })
    const busy = { start: () => null }
    expect(await stepRunner(partial(busy))('fetch')).toEqual({ exitCode: -1, error: 'refresh_running' })
  })
})

describe('V-4 CRON_SECRET setting', () => {
  it('accepts a long secret and rejects short or spaced ones without echoing them', () => {
    expect(loadServerConfig({ CRON_SECRET: SECRET }).config.cronSecret).toBe(SECRET)
    expect(loadServerConfig({}).config.cronSecret).toBeNull()
    for (const bad of ['short-secret', `${SECRET} `, `${SECRET}\n`, 'has a space in it 0123']) {
      const { errors } = loadServerConfig({ CRON_SECRET: bad })
      expect(errors.join(' ')).toMatch(/CRON_SECRET must be at least 16 characters/)
      expect(errors.join(' ')).not.toContain(bad.trim())
    }
  })

  it('V-5 only Vercel has the summaries task; the container writes them during the fetch', async () => {
    const env = { CRON_SECRET: SECRET }
    const vercel = buildApp({ env, root: '/nonexistent', runtime: 'vercel', log: partial(() => {}) })
    const server = buildApp({ env, root: '/nonexistent', runtime: 'server', log: partial(() => {}) })
    // Without a token: 401 means the task exists; 404 means it does not.
    expect((await request(vercel.app).post('/api/cron/summaries')).status).toBe(401)
    expect((await request(server.app).post('/api/cron/summaries')).status).toBe(404)
  })

  it('V-5 the summaries task runs its step under the lock, with no freshness check', async () => {
    const store = fakeStore({ slateDate: today(), generatedAt: minutesAgo(1) })
    const runStep = vi.fn(async () => ({ exitCode: 0 }))
    const app = createApp({ store, db: createDb(memoryKv(), { log: { warn: () => {} } }), log: () => {}, cron: { secret: SECRET, runStep, tasks: ['fetch', 'settle', 'summaries'] } })
    expect((await request(app).post('/api/cron/summaries').set(auth)).body).toMatchObject({ task: 'summaries', status: 'ok' })
    expect(runStep).toHaveBeenCalledWith('summaries')
  })

  it('both runtimes mount /api/cron: 503 until the secret is set', async () => {
    for (const runtime of /** @type {const} */ (['vercel', 'server'])) {
      const { app } = buildApp({ env: {}, root: '/nonexistent', runtime, log: partial(() => {}) })
      const res = await request(app).post('/api/cron/settle').set(auth)
      expect(res.status).toBe(503)
    }
  })
})
