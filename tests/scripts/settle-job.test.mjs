// Iteration 72: a settle run records its own `settle` job, with what it graded, where the final
// scores came from and what results validation refused or found in conflict, for the admin
// console. Before, those totals reached only the log.
import { describe, it, expect, vi } from 'vitest'
import { run, JOB_REASONS, deadlineBudget, SETTLE_DEADLINE_MS } from '../../scripts/settle.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'
import { tip, match, slate, clone, partial } from '../fixtures.mjs'

const quiet = { log: () => {}, warn: () => {}, error: () => {} }
const sm = (home, away, pick) => match({ id: `${home}-${away}`, home, away, tips: [tip('sm', 'Match Result', pick)] })

function setup({ report = {}, list = [], dates = ['2026-12-05'] } = {}) {
  const slates = { '2026-12-05': slate('2026-12-05', [{ key: 'football', matches: [sm('Nottm Forest', 'Brighton', 'Brighton to win'), sm('Celtic', 'St Johnstone', 'Celtic to win')] }]) }
  const store = partial({
    getClient: async () => {}, closeStore: async () => {},
    listDates: async () => dates,
    getSlate: async (d) => clone(slates[d]),
    saveSlate: async (d, s) => { slates[d] = s },
  })
  const collect = partial(async () => ({
    results: new Map(), list, fixtures: [],
    report: { oddsapi: 2, overrides: 1, footballdata: list.length, thesportsdb: 0, errors: [], validation: { rejected: 0, conflicts: 0, reasons: [] }, ...report },
  }))
  const db = createDb(memoryKv(), { log: quiet })
  return { store, collect, db, fetchHtml: async () => '' }
}

const forest = { home: 'Nottingham Forest FC', away: 'Brighton & Hove Albion FC', hg: 0, ag: 1, date: '2026-12-05' }

describe('the settle job record', () => {
  it('records the counts, the scores by source and the validation totals', async () => {
    const { store, collect, db, fetchHtml } = setup({
      list: [forest],
      report: { validation: { rejected: 2, conflicts: 1, reasons: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] } },
    })
    await run({ dataDir: null, store, collect, fetchHtml, log: partial(quiet), db: async () => db })
    const [job] = await db.listJobs(5)
    expect(job).toMatchObject({ type: 'settle', status: 'ok', error: null })
    const full = await db.getJob(job.id)
    expect(full?.meta).toEqual({
      settled: 1, backfilled: 0, days: 1, finals: 0,
      sources: { oddsapi: 2, overrides: 1, footballdata: 1, thesportsdb: 0, openligadb: 0, soccervital: 0, statarea: 0 },
      validation: { rejected: 2, conflicts: 1, reasons: ['a', 'b', 'c', 'd', 'e'] },
      sourceErrors: 0, archivedDays: null, deadlineHit: false, skipped: [],
    })
    expect(JOB_REASONS).toBe(5)
  })

  it('iteration 83 (code review F6): past the deadline it stops asking sources, still grades and saves, and closes as partial', async () => {
    const { store, db } = setup({ list: [forest] })
    // A clock that has already used up the run's time once the scores are collected.
    let t = Date.parse('2026-12-06T06:00:00Z')
    const now = () => new Date(t)
    /** @type {unknown[]} */
    const seen = []
    const collect = partial(async (_dates, opts) => {
      seen.push(opts.expired())
      t += SETTLE_DEADLINE_MS
      seen.push(opts.expired())
      return { results: new Map(), list: [forest], fixtures: [], report: { oddsapi: 0, overrides: 0, footballdata: 1, thesportsdb: 0, errors: [], skipped: ['TheSportsDB (31 of 31 days)'], validation: { rejected: 0, conflicts: 0, reasons: [] } } }
    })
    const saved = vi.fn(store.saveSlate)
    const fetchHtml = vi.fn(async () => '')
    const out = await run({ dataDir: null, store: { ...store, saveSlate: saved }, collect, fetchHtml, now, log: partial(quiet), db: async () => db })
    expect(seen).toEqual([false, true])
    expect(out).toMatchObject({ settled: 1, deadlineHit: true })
    expect(saved).toHaveBeenCalled()
    const [job] = await db.listJobs(5)
    expect(job).toMatchObject({ type: 'settle', status: 'partial', error: 'deadline reached: skipped TheSportsDB (31 of 31 days)' })
    expect((await db.getJob(job.id))?.meta).toMatchObject({ deadlineHit: true, skipped: ['TheSportsDB (31 of 31 days)'] })
    expect(SETTLE_DEADLINE_MS).toBe(240_000)
  })

  it('iteration 83: a page budget reads as spent once the deadline passes, and says whether that cut a loop short', () => {
    let late = false
    const b = deadlineBudget(3, () => late)
    expect(b.left).toBe(3)
    b.left--
    late = true
    expect(b.left).toBe(0)
    expect(b.cutShort).toBe(true)
    const spent = deadlineBudget(0, () => true)
    expect(spent.left).toBe(0)
    expect(spent.cutShort).toBe(false)
  })

  it('is partial when a result source failed, with its error', async () => {
    const { store, collect, db, fetchHtml } = setup({ report: { errors: ['thesportsdb 2026-12-05: HTTP 429'] } })
    await run({ dataDir: null, store, collect, fetchHtml, log: partial(quiet), db: async () => db })
    const [job] = await db.listJobs(5)
    expect(job).toMatchObject({ type: 'settle', status: 'partial', error: 'thesportsdb 2026-12-05: HTTP 429' })
    expect((await db.getJob(job.id))?.meta).toMatchObject({ sourceErrors: 1 })
  })

  it('records an empty run when there is no slate yet', async () => {
    const { store, collect, db } = setup({ dates: [] })
    await run({ store, collect, log: partial(quiet), db: async () => db })
    const [job] = await db.listJobs(5)
    expect(job).toMatchObject({ type: 'settle', status: 'ok' })
    expect((await db.getJob(job.id))?.meta).toMatchObject({ days: 0, settled: 0, validation: { rejected: 0, conflicts: 0 } })
  })

  it('records a run that failed, and still throws', async () => {
    const { store, db } = setup()
    const collect = partial(async () => { throw new Error('results unreachable') })
    await expect(run({ dataDir: null, store, collect, log: partial(quiet), db: async () => db })).rejects.toThrow('results unreachable')
    const [job] = await db.listJobs(5)
    expect(job).toMatchObject({ type: 'settle', status: 'error', error: 'results unreachable' })
  })

  it('settles without a record when the database is unavailable, or when it cannot write', async () => {
    const { store, collect, fetchHtml } = setup({ list: [forest] })
    const warn = vi.fn()
    const out = await run({ dataDir: null, store, collect, fetchHtml, log: partial({ log: () => {}, warn }), db: async () => { throw new Error('no database') } })
    expect(out.settled).toBe(1)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('database unavailable (no database): run not recorded'))

    const again = setup({ list: [forest] })
    const failing = { createJob: async () => ({ id: 'j1' }), finishJob: async () => { throw new Error('write refused') } }
    const warn2 = vi.fn()
    expect((await run({ dataDir: null, store: again.store, collect: again.collect, fetchHtml, log: partial({ log: () => {}, warn: warn2 }), db: async () => failing })).settled).toBe(1)
    expect(warn2).toHaveBeenCalledWith(expect.stringContaining('could not record the job (write refused)'))
  })

  it('opens no database of its own on a store it was given', async () => {
    const { store, collect, fetchHtml } = setup({ list: [forest] })
    // No `db`: the default is the database only with the default store, so this run records
    // nothing and opens no connection.
    expect((await run({ dataDir: null, store, collect, fetchHtml, log: partial(quiet) })).settled).toBe(1)
  })
})
