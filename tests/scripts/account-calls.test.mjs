// Results of people's own calls, filled in daily (iteration 211).
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { settleAccountCalls } from '../../scripts/lib/account-calls.mjs'
import { run } from '../../scripts/settle.mjs'
import { match, slate, partial } from '../fixtures.mjs'

const D = '2026-12-05'
const at = (/** @type {string} */ iso) => () => new Date(iso)
const NOON = at('2026-12-06T12:00:00Z')
const done = (score = '2-1') => slate(D, [{ key: 'football', matches: [match({ id: 'ars-che', kickoffUtc: `${D}T15:00:00.000Z`, result: partial({ status: 'won', score }) })] }])
const call = (over = {}) => ({ date: D, sport: 'football', matchId: 'ars-che', home: 'Arsenal', away: 'Chelsea', kickoffUtc: `${D}T15:00:00.000Z`, at: `${D}T09:00:00.000Z`, p: { home: 50, draw: 30, away: 20 }, ...over })

describe('the daily results of saved calls', () => {
  /** @type {ReturnType<typeof createDb>} */
  let db
  const join = async (/** @type {string} */ name, /** @type {ReturnType<typeof call>[]} */ calls) => {
    const u = await db.createUser({ email: `${name}@example.com`, passwordHash: 'h' })
    if (calls.length) await db.updateCalls(u.id, () => calls)
    return u.id
  }
  beforeEach(() => { db = createDb(memoryKv(), { log: { warn: () => {} } }) })

  it('reach every account that made one, more than one read’s worth, and leave the rest alone', async () => {
    const ids = []
    for (let i = 0; i < 45; i++) ids.push(await join(`u${i}`, [call()]))
    const none = await join('none', [])
    const other = await join('other', [call({ matchId: 'x', home: 'Roma', away: 'Lazio' })])
    const before = await db.getUser(other)
    expect(await settleAccountCalls(db, [done()], { now: NOON })).toEqual({ accounts: 46, updated: 45, failed: 0, done: true })
    for (const id of ids) expect((await db.getCalls(id))[0]).toMatchObject({ outcome: 'home', score: '2-1' })
    expect(await db.getCalls(none)).toEqual([])
    expect(await db.getUser(other)).toEqual(before)
  })

  it('run once a local day, and pick up a corrected score the next', async () => {
    const id = await join('ann', [call()])
    await settleAccountCalls(db, [done()], { now: NOON })
    expect(await settleAccountCalls(db, [done('0-1')], { now: at('2026-12-06T20:00:00Z') })).toBeNull()
    expect((await db.getCalls(id))[0].outcome).toBe('home')
    await settleAccountCalls(db, [done('0-1')], { now: at('2026-12-07T12:00:00Z') })
    expect((await db.getCalls(id))[0]).toMatchObject({ outcome: 'away', score: '0-1' })
  })

  it('go on at the next run when time runs out', async () => {
    for (let i = 0; i < 3; i++) await join(`u${i}`, [call()])
    let t = Date.parse('2026-12-06T12:00:00Z')
    const slow = () => new Date(t += 400)
    expect(await settleAccountCalls(db, [done()], { now: slow, budgetMs: 1300 })).toMatchObject({ done: false })
    expect(await settleAccountCalls(db, [done()], { now: NOON })).toMatchObject({ accounts: 3, done: true })
    for await (const { calls } of db.eachCalls()) expect(calls[0].outcome).toBe('home')
  })

  it('one account that cannot be written does not cost the others theirs, and is tried again', async () => {
    const bad = await join('bad', [call()])
    const ok = await join('ok', [call()])
    const failing = { ...db, updateCalls: vi.fn(async (id, fn) => { if (id === bad) throw new Error('redis gone'); return db.updateCalls(id, fn) }) }
    expect(await settleAccountCalls(failing, [done()], { now: NOON })).toEqual({ accounts: 2, updated: 1, failed: 1, done: false })
    expect((await db.getCalls(ok))[0].outcome).toBe('home')
    await settleAccountCalls(db, [done()], { now: NOON })
    expect((await db.getCalls(bad))[0].outcome).toBe('home')
  })

  it('an account whose calls cannot be read through does not stop the rest (iteration 212)', async () => {
    const ok = await join('ok', [call()])
    const broken = [call()]
    Object.defineProperty(broken[0], 'matchId', { get() { throw new Error('odd data') } })
    const odd = { ...db, eachCalls: async function* () { yield { userId: 'odd', calls: broken }; yield* db.eachCalls() } }
    expect(await settleAccountCalls(odd, [done()], { now: NOON })).toMatchObject({ updated: 1, failed: 1, done: false })
    expect((await db.getCalls(ok))[0].outcome).toBe('home')
  })

  it('a call changed between the read and the write stays changed', async () => {
    const id = await join('ann', [call()])
    const racing = { ...db, updateCalls: async (/** @type {string} */ u, /** @type {Parameters<typeof db.updateCalls>[1]} */ fn) => {
      await db.updateCalls(u, (l) => [...l, call({ matchId: 'new', home: 'Roma', away: 'Lazio' })])
      return db.updateCalls(u, fn)
    } }
    await settleAccountCalls(racing, [done()], { now: NOON })
    expect((await db.getCalls(id)).map((c) => [c.matchId, c.outcome])).toEqual([['ars-che', 'home'], ['new', undefined]])
  })

  it('are part of the settle run, whose own work does not fail with them', async () => {
    const id = await join('ann', [call()])
    const store = { getClient: async () => ({}), listDates: async () => [D], getSlate: async () => done(), saveSlate: async () => {}, closeStore: async () => {} }
    const collect = async () => ({ results: new Map(), list: [], fixtures: [], report: { oddsapi: 0, overrides: 0, footballdata: 0, thesportsdb: 0, errors: [] } })
    const lines = /** @type {string[]} */ ([])
    const log = { log: (/** @type {string} */ m) => { lines.push(m) }, warn: (/** @type {string} */ m) => { lines.push(m) } }
    const go = (/** @type {unknown} */ d) => run(partial({ dataDir: null, store, collect, fetchHtml: async () => '', env: {}, now: NOON, log, db: async () => d }))
    await go({ ...db, cacheGet: async () => { throw new Error('redis gone') } })
    expect(lines.join('\n')).toMatch(/could not add results to saved calls \(redis gone\)/)
    expect((await db.listJobs(5))[0]).toMatchObject({ type: 'settle', status: 'ok' })
    await go(db)
    expect((await db.getCalls(id))[0]).toMatchObject({ outcome: 'home', score: '2-1' })
    expect(lines.join('\n')).not.toContain(id)
  })
})
