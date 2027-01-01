// Live 2026-12-14: 134 matches made a 1.63 MB /api/slate, 1.19 MB of it six mixed batches whose
// legs each repeated their match's teams, kick-off and preview link. ?legs=packed sends those once.
import { describe, it, expect, vi } from 'vitest'
import request from 'supertest'
import { packLegs, unpackLegs, LEG_MATCH_FIELDS } from '../../shared/legPack.mjs'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { createApp } from '../../server/app.mjs'
import { slate, match, clone } from '../fixtures.mjs'
import { problemType } from '../../shared/problem.mjs'

const leg = (id, extra = {}) => ({ matchId: id, sport: 'football', home: `${id} H`, away: `${id} A`, kickoff: '20:00', kickoffUtc: '2026-12-14T18:00:00.000Z', link: `https://example.test/${id}`, market: 'Match Result', pick: `${id} H to win`, group: 'Result', backers: ['sm'], tier: 'expert', prob: null, probFrom: null, date: '2026-12-14', ...extra })
const ticket = (legs, extra = {}) => ({ id: `t-${legs.map((l) => l.matchId).join('-')}`, size: legs.length, status: 'built', legs, ...extra })
function day() {
  const s = slate('2026-12-14', [{ key: 'football', name: 'Football', icon: '⚽', count: 1, matches: [match({ id: 'a' })] }])
  s.accumulators = [ticket([leg('a'), leg('b')]), { id: 'x', size: 3, status: 'not_enough_legs', legs: [] }]
  s.mixed = { batches: [
    { id: '1', batch: 1, days: ['2026-12-14'], tickets: [ticket([leg('a'), leg('c', { result: 'won' })]), ticket([leg('b'), leg('c')])] },
    // Posted earlier, never rebuilt: its copy of c kept the old kick-off and has no link.
    { id: '1', batch: 2, days: ['2026-12-14'], tickets: [ticket([leg('c', { kickoff: '19:00', link: undefined })].map((l) => { delete l.link; return l }))] },
  ] }
  return s
}

describe('packLegs / unpackLegs', () => {
  it('round-trips exactly, keeping a batch whose details differ', () => {
    const s = day()
    const packed = packLegs(clone(s))
    expect(packed.legMatches).toHaveLength(4) // a, b, c, and the earlier c
    for (const l of packed.mixed.batches.flatMap((b) => b.tickets.flatMap((t) => t.legs))) {
      for (const f of LEG_MATCH_FIELDS) expect(l).not.toHaveProperty(f)
      expect(Number.isInteger(l.m)).toBe(true)
    }
    expect(packed.mixed.batches[1].tickets[0].legs[0]).toMatchObject({ m: 3, matchId: 'c' })
    expect(packed.legMatches[3]).toEqual({ sport: 'football', home: 'c H', away: 'c A', kickoff: '19:00', kickoffUtc: '2026-12-14T18:00:00.000Z' })
    expect(unpackLegs(JSON.parse(JSON.stringify(packed)))).toEqual(s)
  })

  it('is much smaller when tickets repeat matches', () => {
    const s = day()
    s.mixed.batches = Array.from({ length: 6 }, (_, i) => ({ id: '1', batch: i + 1, tickets: Array.from({ length: 30 }, () => ticket([leg('a'), leg('b'), leg('c')])) }))
    expect(JSON.stringify(packLegs(s)).length).toBeLessThan(JSON.stringify(s).length * 0.6)
  })

  it('leaves slates without tickets, without the table, or with an unknown index alone', () => {
    const plain = slate('2026-12-14')
    expect(packLegs(plain)).toBe(plain)
    expect(unpackLegs(plain)).toBe(plain)
    expect(unpackLegs({ ...plain, legMatches: [], accumulators: [ticket([{ matchId: 'z', m: 5 }])] }).accumulators[0].legs[0]).toEqual({ matchId: 'z', m: 5 })
  })

  it('normalizeSlate unpacks, so every page reads the legs as before', () => {
    const s = day()
    expect(normalizeSlate(packLegs(clone(s)))).toEqual(normalizeSlate(s))
  })
})

describe('/api/slate?legs=packed', () => {
  const s = day()
  const store = { listDates: vi.fn(async () => ['2026-12-14']), getSlate: vi.fn(async () => clone(s)), getSlates: vi.fn(async () => [clone(s)]), ping: vi.fn(async () => true) }
  const app = createApp({ store, log: () => {} })

  it('sends packed legs only when asked; without it the legs are whole (older tabs)', async () => {
    const packed = (await request(app).get('/api/slate?legs=packed')).body
    expect(packed.legMatches).toHaveLength(4)
    expect(packed.accumulators[0].legs[0]).not.toHaveProperty('home')
    expect(normalizeSlate(packed)).toEqual(normalizeSlate(s))
    const whole = (await request(app).get('/api/slate?date=2026-12-14')).body
    expect(whole.legMatches).toBeUndefined()
    expect(whole.accumulators[0].legs[0].home).toBe('a H')
  })

  it('sends the mixed batches apart: the day without them, then only them, which together are the whole (iteration 194)', async () => {
    const get = async (/** @type {string} */ q) => (await request(app).get(`/api/slate?${q}`)).body
    const apart = await get('legs=packed&mixed=apart')
    expect(apart).not.toHaveProperty('mixed')
    expect(apart.mixedBatches).toBe(s.mixed.batches.length)
    const only = await get('legs=packed&mixed=only')
    expect(Object.keys(only).sort()).toEqual(['generatedAt', 'legMatches', 'mixed', 'slateDate'].filter((k) => k !== 'generatedAt' || s.generatedAt !== undefined))
    const { mixedBatches: _n, ...day } = normalizeSlate(apart)
    expect({ ...day, mixed: normalizeSlate(only).mixed }).toEqual(normalizeSlate(s))
    // Unpacked too, and nothing changes for a tab on the previous bundle.
    expect((await get('mixed=only')).mixed).toEqual(s.mixed)
    expect((await get('legs=packed')).mixed.batches).toHaveLength(s.mixed.batches.length)
    expect((await request(app).get('/api/slate?mixed=no')).body).toMatchObject({ status: 400, type: problemType('invalid_mixed') })
  })

  it('a day without mixed batches says none, and sends an empty list', async () => {
    const { mixed: _m, ...none } = day()
    const plain = createApp({ store: { ...store, getSlate: vi.fn(async () => clone(none)) }, log: () => {} })
    expect((await request(plain).get('/api/slate?mixed=apart')).body.mixedBatches).toBe(0)
    expect((await request(plain).get('/api/slate?mixed=only')).body.mixed).toEqual({ batches: [] })
  })

  it('rejects any other value', async () => {
    const res = await request(app).get('/api/slate?legs=yes')
    expect(res.status).toBe(400)
    expect(res.body.type).toBe(problemType('invalid_legs'))
  })
})
