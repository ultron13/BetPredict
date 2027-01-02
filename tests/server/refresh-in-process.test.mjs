// V-3: on Vercel the refresh steps run in the API process, because a function cannot spawn the
// scripts. In-process steps must never close the shared Redis client, a failed step stops the run
// with its message, and the container route keeps spawning.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const fetchRun = vi.fn(async (/** @type {{ requireSave?: boolean, out?: string | null, deferSummaries?: boolean, close: () => Promise<void> }} */ _opts) => ({}))
const fillSummaries = vi.fn(async () => ({ status: 'nothing' }))
const settleRun = vi.fn(async (/** @type {{ store: { closeStore: () => Promise<void> }, dataDir: string }} */ _opts) => ({}))
vi.mock('../../scripts/fetch-predictions.mjs', () => ({ run: fetchRun, fillSummaries }))
vi.mock('../../scripts/settle.mjs', () => ({ run: settleRun }))
const runBackup = vi.fn(async () => ({ status: 'ok', suspect: false }))
vi.mock('../../server/backup.mjs', () => ({ runBackup }))

const { createRefresher, IN_PROCESS_STEPS, STEPS } = await import('../../server/refresh.mjs')
const { CRON_TASKS, stepRunner } = await import('../../server/cron.mjs')
const store = await import('../../scripts/lib/store.mjs')

beforeEach(() => { fetchRun.mockClear(); settleRun.mockClear() })

describe('V-3 in-process refresh steps', () => {
  it('runs function steps in order in this process, without spawning', async () => {
    const order = []
    const spawn = vi.fn()
    const r = createRefresher({ spawn, steps: { fetch: async () => { order.push('fetch') }, settle: async () => { order.push('settle') } } })
    const last = await r.start('admin-1').done
    expect(order).toEqual(['fetch', 'settle'])
    expect(spawn).not.toHaveBeenCalled()
    expect(last).toMatchObject({ exitCode: 0, by: 'admin-1', steps: [{ name: 'fetch', exitCode: 0 }, { name: 'settle', exitCode: 0 }] })
    expect(r.running()).toBeNull()
  })

  it('a failed step stops the run with its message; the next step does not run', async () => {
    const settle = vi.fn(async () => {})
    const r = createRefresher({ steps: { fetch: async () => { throw new Error('slate 2026-12-10 not saved: down') }, settle } })
    const last = await r.start(null).done
    expect(last).toMatchObject({ exitCode: 1, error: 'slate 2026-12-10 not saved: down', steps: [{ name: 'fetch', exitCode: 1 }] })
    expect(settle).not.toHaveBeenCalled()
  })

  it('a non-Error throw is still reported, and one run at a time', async () => {
    /** @type {() => void} */
    let release = () => {}
    const r = createRefresher({ steps: { fetch: () => new Promise((_, rej) => { release = () => rej('plain string') }), settle: async () => {} } })
    const run = r.start(null)
    expect(r.start(null)).toBeNull()
    await vi.waitFor(() => expect(release).toBeTypeOf('function'))
    release()
    expect(await run.done).toMatchObject({ exitCode: 1, error: 'plain string' })
  })

  it('a step this server does not have fails the run: nothing may look done that was not (iteration 212)', async () => {
    const settle = vi.fn(async () => {})
    const last = await createRefresher({ steps: { settle } }).start('cron', ['nope', 'settle']).done
    expect(last).toMatchObject({ exitCode: -1, error: 'this server has no step "nope"', steps: [{ name: 'nope', exitCode: -1 }] })
    expect(settle).not.toHaveBeenCalled()
  })

  it('every task a server of our own is asked for has a step there too (iteration 212)', () => {
    for (const t of CRON_TASKS) expect(STEPS, t).toHaveProperty(t)
  })

  it('the container steps are still child-process arguments', () => {
    expect(Array.isArray(STEPS.fetch)).toBe(true)
    expect(Array.isArray(STEPS.settle)).toBe(true)
  })
})

describe('V-3 IN_PROCESS_STEPS', () => {
  it('fetch keeps the shared client open and fails when the slate is not saved', async () => {
    await IN_PROCESS_STEPS.fetch()
    const opts = fetchRun.mock.calls[0][0]
    expect(opts.requireSave).toBe(true)
    expect(opts.out).toBeNull() // V-7: no snapshot file on Vercel's read-only filesystem
    expect(opts.deferSummaries).toBe(true) // V-5: summaries are their own step
    expect(opts.close).not.toBe(store.close)
    await expect(opts.close()).resolves.toBeUndefined()
  })

  it('settle uses the shared store but never closes it', async () => {
    await IN_PROCESS_STEPS.settle()
    const { store: s, dataDir } = settleRun.mock.calls[0][0]
    expect(dataDir).toBeNull() // V-7: no materialised files on Vercel
    expect(s).toMatchObject({ getClient: store.getClient, getSlate: store.getSlate, listDates: store.listDates, saveSlate: store.saveSlate, saveLedgerDay: store.saveLedgerDay })
    expect(s.closeStore).not.toBe(store.close)
    await expect(s.closeStore()).resolves.toBeUndefined()
  })

  it('V-5 the summaries step runs fillSummaries; its errors fail the step', async () => {
    await IN_PROCESS_STEPS.summaries()
    expect(fillSummaries).toHaveBeenCalledOnce()
    fillSummaries.mockRejectedValueOnce(new Error('redis down'))
    expect(await createRefresher({ steps: IN_PROCESS_STEPS }).start('cron', ['summaries']).done).toMatchObject({ exitCode: 1, error: 'redis down' })
  })

  it('V-12 the backup step runs runBackup with the shared store client; its errors fail the step', async () => {
    await IN_PROCESS_STEPS.backup()
    expect(runBackup).toHaveBeenCalledWith({ getClient: expect.any(Function), log: expect.any(Function) })
    runBackup.mockResolvedValueOnce({ status: 'ok', suspect: true })
    expect(await stepRunner(createRefresher({ steps: IN_PROCESS_STEPS }))('backup')).toEqual({ exitCode: 0, suspect: true }) // iteration 216
    runBackup.mockRejectedValueOnce(new Error('BLOB_READ_WRITE_TOKEN is not set: connect the backup Blob store'))
    expect(await createRefresher({ steps: IN_PROCESS_STEPS }).start('cron', ['backup']).done).toMatchObject({ exitCode: 1, error: 'BLOB_READ_WRITE_TOKEN is not set: connect the backup Blob store' })
  })

  it('a step error reaches the refresher as a failed step', async () => {
    fetchRun.mockRejectedValueOnce(new Error('slate 2026-12-10 not saved: ECONNREFUSED'))
    const last = await createRefresher({ steps: IN_PROCESS_STEPS }).start('cron').done
    expect(last).toMatchObject({ exitCode: 1, error: 'slate 2026-12-10 not saved: ECONNREFUSED' })
    expect(settleRun).not.toHaveBeenCalled()
  })
})
