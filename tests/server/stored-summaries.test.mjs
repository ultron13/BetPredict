// Live 2026-12-14/15: the production smoke test failed its 2 s p95 for /api/stats (3.2-3.5 s) and
// /api/dates (2.1 s). A cold instance read every retained slate (~6 MB) and computed both again.
// They are now stored in Redis and reused while no slate was written since and for 15 minutes.
import { describe, it, expect, vi, afterEach } from 'vitest'
import request from 'supertest'
import { createApp, SUMMARY_MAX_AGE_MS } from '../../server/app.mjs'
import { slate, match } from '../fixtures.mjs'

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
