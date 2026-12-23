// Live 2026-12-14/15: the production smoke test failed its 2 s p95 for /api/stats (3.2-3.5 s) and
// /api/dates (2.1 s). A cold instance read every retained slate (~6 MB) and computed both again.
// They are now stored in Redis and reused while no slate was written since and for 35 minutes; every scheduled run stores fresh ones.
import { describe, it, expect, vi, afterEach } from 'vitest'
import request from 'supertest'
import { createApp, SUMMARY_MAX_AGE_MS } from '../../server/app.mjs'
import { slate, match, partial } from '../fixtures.mjs'

const D = '2026-12-02'
const day = slate(D, [{ key: 'football', name: 'Football', icon: '⚽', count: 1, matches: [match({ id: 'a' })] }])
function store({ rev = 7, summaries = {}, failRev = false } = {}) {
  const saved = new Map(Object.entries(summaries))
  return {
    saved,
    listDates: vi.fn(async () => [D]),
    getSlate: vi.fn(async (d) => (d === D ? day : null)),
    getSlates: vi.fn(async () => [day]),
    ping: vi.fn(async () => true),
    getRev: vi.fn(async () => { if (failRev) throw new Error('redis down'); return rev }),
    getSummary: vi.fn(async (n) => saved.get(n) ?? null),
    saveSummary: vi.fn(async (n, s) => { saved.set(n, s) }),
  }
}
const app = (s) => createApp({ store: s, log: () => {} })
afterEach(() => vi.restoreAllMocks())

describe('stored summaries for /api/stats and /api/dates', () => {
  it('a cold instance with a current summary answers without reading a slate', async () => {
    const s = store({ summaries: { stats: { rev: 7, at: Date.now(), value: { windowDays: 31, marker: 'stored' } }, dates: { rev: 7, at: Date.now(), value: [{ date: D, marker: 'stored' }] } } })
    expect((await request(app(s)).get('/api/stats')).body).toEqual({ windowDays: 31, marker: 'stored' })
    expect((await request(app(s)).get('/api/dates')).body).toEqual([{ date: D, marker: 'stored' }])
    expect(s.getSlates).not.toHaveBeenCalled()
    expect(s.getSlate).not.toHaveBeenCalled()
  })

  it('computes and stores one when none is stored, at the revision read first', async () => {
    const s = store()
    const res = await request(app(s)).get('/api/stats')
    expect(res.body).toMatchObject({ windowDays: 31, totalMatches: 1 })
    expect(s.getSlates).toHaveBeenCalled()
    expect(s.saved.get('stats')).toMatchObject({ rev: 7, value: { windowDays: 31, totalMatches: 1 } })
    await request(app(s)).get('/api/dates')
    expect(s.saved.get('dates')).toMatchObject({ rev: 7, value: [{ date: D }] })
  })

  it('a slate written since (another revision) or an old summary is computed again', async () => {
    for (const old of [{ rev: 6, at: Date.now() }, { rev: 7, at: Date.now() - SUMMARY_MAX_AGE_MS - 1 }]) {
      const s = store({ summaries: { stats: { ...old, value: { marker: 'stale' } } } })
      const res = await request(app(s)).get('/api/stats')
      expect(res.body.marker).toBeUndefined()
      expect(res.body.totalMatches).toBe(1)
      expect(s.saved.get('stats').rev).toBe(7)
    }
  })

  it('a shorter period is never stored; a store failure falls back to computing', async () => {
    const s = store()
    await request(app(s)).get('/api/stats?days=7')
    expect(s.saveSummary).not.toHaveBeenCalled()
    const broken = store({ failRev: true })
    expect((await request(app(broken)).get('/api/stats')).body.totalMatches).toBe(1)
    expect(broken.saveSummary).not.toHaveBeenCalled()
  })

  it('a store without summaries (static or older) computes as before', async () => {
    const { getRev: _a, getSummary: _b, saveSummary: _c, ...plain } = store()
    expect((await request(app(plain)).get('/api/stats')).body.totalMatches).toBe(1)
  })
})

// The schedules run at :01, :31 and :46; a summary only stored by a reader expired 15 minutes in,
// so readers between runs still computed them (the smoke test at 04:00 UTC failed again).
describe('scheduled runs store fresh summaries before answering', () => {
  const SECRET = 'cron-secret-0123456789abcdef'
  const cronApp = (s, { exitCode = 0, log = () => {} } = {}) => {
    const runStep = vi.fn(async () => ({ exitCode }))
    // The cron routes record a job; nothing else of the database is used here.
    const db = partial({ createJob: vi.fn(async () => ({ id: 'j' })), finishJob: vi.fn(async () => {}) })
    return { runStep, app: createApp({ store: { ...s, acquireLock: async () => true, releaseLock: async () => true }, db, log, cron: { secret: SECRET, runStep, tasks: ['fetch', 'settle', 'summaries', 'backup'] } }) }
  }
  const post = (a, task) => request(a).post(`/api/cron/${task}`).set('Authorization', `Bearer ${SECRET}`)

  it('a successful run replaces even a current summary with one computed now', async () => {
    for (const task of ['settle', 'summaries']) {
      const s = store({ summaries: { stats: { rev: 7, at: Date.now() - 60_000, value: { marker: 'old' } }, dates: { rev: 7, at: Date.now() - 60_000, value: [{ marker: 'old' }] } } })
      const { app: a } = cronApp(s)
      expect((await post(a, task)).body).toMatchObject({ task, status: 'ok' })
      expect(s.saved.get('stats')).toMatchObject({ rev: 7, value: { windowDays: 31, totalMatches: 1 } })
      expect(s.saved.get('dates')).toMatchObject({ rev: 7, value: [{ date: D }] })
      expect(Date.now() - s.saved.get('stats').at).toBeLessThan(5_000)
    }
  })

  it('a failed run or the backup stores nothing', async () => {
    const failed = store()
    await post(cronApp(failed, { exitCode: 1 }).app, 'settle')
    const backup = store()
    await post(cronApp(backup).app, 'backup')
    expect(failed.saveSummary).not.toHaveBeenCalled()
    expect(backup.saveSummary).not.toHaveBeenCalled()
  })

  it('a failure while storing them is logged and the run still succeeds', async () => {
    const logs = []
    const s = { ...store(), listDates: vi.fn(async () => { throw new Error('redis down') }) }
    const res = await post(cronApp(s, { log: (level, msg, extra) => logs.push({ level, msg, ...extra }) }).app, 'settle')
    expect(res.status).toBe(200)
    expect(res.body.status).toBe('ok')
    expect(logs).toContainEqual(expect.objectContaining({ level: 'warn', msg: 'cron_after_run_failed', task: 'settle', error: 'redis down' }))
  })

  it('summaries last for the longest gap between scheduled runs (30 minutes)', () => {
    expect(SUMMARY_MAX_AGE_MS).toBeGreaterThan(30 * 60_000)
  })
})

// Iteration 91 (code review F7): an instance holding slates read before a settle run stored the
// old figures under the new revision, and every instance served them for up to 35 minutes.
describe('a summary is never stored under a newer revision than its slates', () => {
  /** A store whose slates and revision a settle run on another instance can change. */
  const shared = () => {
    const s = store()
    let rev = 7
    let slates = [day]
    s.getRev.mockImplementation(async () => rev)
    s.getSlates.mockImplementation(async () => slates)
    const settle = () => {
      const m = match({ id: 'a', result: { status: 'won', score: '2-0', tip: { source: 'sm', market: 'Match Result', pick: 'x' }, tipResults: [] } })
      slates = [slate(D, [{ key: 'football', name: 'Football', icon: '⚽', count: 1, matches: [m] }])]
      rev = 13
    }
    return { s, settle }
  }

  it('an instance with an older copy in memory reads the slates again, for the reader and for the store', async () => {
    const { s, settle } = shared()
    const a = app(s)
    await request(a).get('/api/accumulators/history') // the slates are now in this instance's memory
    expect(s.getSlates).toHaveBeenCalledTimes(1)
    settle()
    const [stats, dates] = await Promise.all([request(a).get('/api/stats'), request(a).get('/api/dates')])
    expect(stats.body.overall.won).toBe(1)
    expect(dates.body[0].won).toBe(1)
    expect(s.saved.get('stats')).toMatchObject({ rev: 13, value: { overall: { won: 1 } } })
    expect(s.saved.get('dates')).toMatchObject({ rev: 13, value: [{ won: 1 }] })
    expect(s.getSlates).toHaveBeenCalledTimes(2) // read again once, shared by both
  })

  it('a write that lands while the slates are read leaves the summary at the older revision, so the next reader computes again', async () => {
    const { s, settle } = shared()
    const old = [day]
    s.getSlates.mockImplementationOnce(async () => { settle(); return old })
    await request(app(s)).get('/api/stats')
    expect(s.saved.get('stats')).toMatchObject({ rev: 7, value: { overall: { won: 0 } } })
    expect((await request(app(s)).get('/api/stats')).body.overall.won).toBe(1) // another instance
    expect(s.saved.get('stats')).toMatchObject({ rev: 13, value: { overall: { won: 1 } } })
  })

  it('slates whose revision could not be read are not stored', async () => {
    const { s } = shared()
    s.getRev.mockImplementationOnce(async () => 7).mockImplementationOnce(async () => { throw new Error('redis down') })
    expect((await request(app(s)).get('/api/stats')).body.totalMatches).toBe(1)
    expect(s.saveSummary).not.toHaveBeenCalled()
  })
})
