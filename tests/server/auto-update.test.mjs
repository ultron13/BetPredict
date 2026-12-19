// FRESH-03 / FRESH-04: the API keeps its data fresh without cron.
import { describe, it, expect, vi } from 'vitest'
import { createAutoUpdater, decideSteps, autoUpdateMinutes, nextDailyBuild, DAILY_BUILD_TIME, RETRY_MS } from '../../server/auto-update.mjs'
import { partial } from '../fixtures.mjs'

const NOW = new Date('2026-12-07T10:00:00Z') // 12:00 in Johannesburg

/**
 * @param {{ exitCode?: number, error?: string }} [opts]
 * @returns {import('../../server/refresh.mjs').Refresher & { start: import('vitest').Mock }}
 */
function fakeRefresher({ exitCode = 0, error } = {}) {
  /** @type {{ by: string, steps: string[], done?: Promise<unknown> } | null} */
  let current = null
  /** @type {unknown} */
  let last = null
  const start = vi.fn((/** @type {string} */ by, /** @type {string[]} */ names) => {
    if (current) return null
    current = { by, steps: names }
    const run = current
    run.done = Promise.resolve().then(() => {
      last = { exitCode, steps: names.map((n) => ({ name: n, exitCode })), ...(error ? { error } : {}) }
      current = null
      return last
    })
    return run
  })
  return partial({ start, running: () => current, last: () => last })
}

const storeWith = (latest, generatedAt, lock = true) => ({
  listDates: vi.fn(async () => (latest ? [latest] : [])),
  getSlate: vi.fn(async (d) => ({ slateDate: d, generatedAt })),
  acquireLock: vi.fn(async (/** @type {string} */ _name, /** @type {string} */ _owner, /** @type {number} */ _ttl) => lock),
  releaseLock: vi.fn(async () => true),
})

describe('autoUpdateMinutes', () => {
  it('defaults to 60, accepts 0 to disable and rejects junk', () => {
    expect(autoUpdateMinutes({})).toBe(60)
    expect(autoUpdateMinutes({ AUTO_UPDATE_MINUTES: '0' })).toBe(0)
    expect(autoUpdateMinutes({ AUTO_UPDATE_MINUTES: '15' })).toBe(15)
    expect(autoUpdateMinutes({ AUTO_UPDATE_MINUTES: '-3' })).toBe(60)
    expect(autoUpdateMinutes({ AUTO_UPDATE_MINUTES: 'often' })).toBe(60)
  })
})

describe('FRESH-03 deciding what to run', () => {
  it('fetches when there is no slate, or the newest is from an earlier day', () => {
    expect(decideSteps(null, NOW, 60)).toEqual(['fetch', 'settle'])
    expect(decideSteps({ slateDate: '2026-12-05', generatedAt: '2026-12-05T11:50:00Z' }, NOW, 60)).toEqual(['fetch', 'settle'])
  })
  it('settles only when today\'s slate is recent, and refetches when it is older than the interval', () => {
    expect(decideSteps({ slateDate: '2026-12-07', generatedAt: '2026-12-07T09:30:00Z' }, NOW, 60)).toEqual(['settle'])
    expect(decideSteps({ slateDate: '2026-12-07', generatedAt: '2026-12-07T08:30:00Z' }, NOW, 60)).toEqual(['fetch', 'settle'])
    expect(decideSteps({ slateDate: '2026-12-07', generatedAt: 'garbage' }, NOW, 60)).toEqual(['fetch', 'settle'])
  })
  it('uses the local date: 23:30 UTC is already the next day in Johannesburg', () => {
    expect(decideSteps({ slateDate: '2026-12-06', generatedAt: '2026-12-06T23:00:00Z' }, new Date('2026-12-06T23:30:00Z'), 60)).toEqual(['fetch', 'settle'])
  })
})

describe('FRESH-03 the updater', () => {
  it('runs a fetch for a stale slate, under the shared lock, and releases it', async () => {
    const refresher = fakeRefresher()
    const store = storeWith('2026-12-05', '2026-12-05T11:50:00Z')
    const u = createAutoUpdater({ refresher, store, minutes: 60, now: () => NOW, log: () => {} })
    const r = await u.tick()
    expect(r).toMatchObject({ ran: true, steps: ['fetch', 'settle'], exitCode: 0 })
    expect(refresher.start).toHaveBeenCalledWith('auto', ['fetch', 'settle'])
    expect(store.acquireLock).toHaveBeenCalledWith('refresh', expect.any(String), expect.any(Number))
    expect(store.releaseLock).toHaveBeenCalledWith('refresh', store.acquireLock.mock.calls[0][1])
    expect(u.status()).toMatchObject({ enabled: true, minutes: 60, lastTick: { at: NOW.toISOString(), ran: true, steps: ['fetch', 'settle'] } })
  })

  it('settles only when today\'s slate is fresh', async () => {
    const refresher = fakeRefresher()
    const u = createAutoUpdater({ refresher, store: storeWith('2026-12-07', '2026-12-07T09:45:00Z'), minutes: 60, now: () => NOW, log: () => {} })
    expect(await u.tick()).toMatchObject({ ran: true, steps: ['settle'] })
  })

  it('does nothing when disabled', async () => {
    const refresher = fakeRefresher()
    const store = storeWith('2026-12-05', '2026-12-05T11:50:00Z')
    const u = createAutoUpdater({ refresher, store, minutes: 0, log: () => {} })
    expect(await u.tick()).toEqual({ ran: false, reason: 'disabled' })
    expect(u.start()).toBe(false)
    expect(store.listDates).not.toHaveBeenCalled()
    expect(u.status()).toMatchObject({ enabled: false })
  })

  it('never runs twice at once: busy here, or locked by another server', async () => {
    const refresher = fakeRefresher()
    refresher.start('admin', ['fetch'])
    const u = createAutoUpdater({ refresher, store: storeWith('2026-12-05', 'x'), minutes: 60, now: () => NOW, log: () => {} })
    expect(await u.tick()).toEqual({ ran: false, reason: 'busy' })
    const other = createAutoUpdater({ refresher: fakeRefresher(), store: storeWith('2026-12-05', 'x', false), minutes: 60, now: () => NOW, log: () => {} })
    expect(await other.tick()).toEqual({ ran: false, reason: 'locked' })
    // two ticks at once in one process: the second waits out
    const one = createAutoUpdater({ refresher: fakeRefresher(), store: storeWith('2026-12-05', 'x'), minutes: 60, now: () => NOW, log: () => {} })
    const [a, b] = await Promise.all([one.tick(), one.tick()])
    expect([a.ran, b]).toEqual([true, { ran: false, reason: 'busy' }])
  })

  it('works without a lock-capable store (static or test stores)', async () => {
    const refresher = fakeRefresher()
    const store = { listDates: async () => [], getSlate: async () => null }
    const u = createAutoUpdater({ refresher, store, minutes: 60, now: () => NOW, log: () => {} })
    expect(await u.tick()).toMatchObject({ ran: true, steps: ['fetch', 'settle'] })
  })

  it('ticks soon after start, then once per interval, and stops cleanly', async () => {
    /** @type {{ set: import('vitest').Mock<(fn: () => void, ms: number) => number>, clear: import('vitest').Mock, fns: Array<() => void> }} */
    const timers = { set: vi.fn((fn, _ms) => { timers.fns.push(fn); return timers.fns.length }), clear: vi.fn(), fns: [] }
    const u = createAutoUpdater({ refresher: fakeRefresher(), store: storeWith(null), minutes: 30, now: () => NOW, log: () => {}, timers, firstDelayMs: 5 })
    const tick = vi.spyOn(u, 'tick').mockResolvedValue({ ran: false })
    expect(u.start()).toBe(true)
    expect(u.start()).toBe(false) // already started
    expect(timers.set).toHaveBeenCalledTimes(1)
    expect(timers.set.mock.calls[0][1]).toBe(5)
    expect(u.status().nextAt).toBe('2026-12-07T10:00:00.005Z')
    await timers.fns[0]()
    expect(tick).toHaveBeenCalledTimes(1)
    expect(timers.set.mock.calls[1][1]).toBe(30 * 60_000)
    expect(u.status().nextAt).toBe('2026-12-07T10:30:00.000Z')
    u.stop()
    expect(timers.clear).toHaveBeenCalledWith(2)
    expect(u.status().nextAt).toBeNull()
    await timers.fns[1]() // a tick already queued when stopped does not reschedule
    expect(timers.set).toHaveBeenCalledTimes(2)
  })
})

describe('FRESH-04 failures are reported, never thrown', () => {
  it('records a failed run with its error and keeps going', async () => {
    const log = vi.fn()
    const u = createAutoUpdater({ refresher: fakeRefresher({ exitCode: 1, error: 'boom' }), store: storeWith('2026-12-05', 'x'), minutes: 60, now: () => NOW, log })
    expect(await u.tick()).toMatchObject({ ran: true, exitCode: 1, error: 'boom' })
    expect(u.status().lastTick).toMatchObject({ exitCode: 1, error: 'boom' })
    expect(log).toHaveBeenCalledWith('error', 'auto_update_failed', expect.objectContaining({ exitCode: 1 }))
  })

  it('a store failure is caught, logged and reported; the lock is still released', async () => {
    const log = vi.fn()
    const store = { ...storeWith('2026-12-05', 'x'), listDates: async () => { throw new Error('redis down') } }
    const u = createAutoUpdater({ refresher: fakeRefresher(), store, minutes: 60, now: () => NOW, log })
    expect(await u.tick()).toEqual({ ran: false, reason: 'error', error: 'redis down' })
    expect(u.status().lastTick).toMatchObject({ ran: false, error: 'redis down' })
    expect(store.releaseLock).toHaveBeenCalled()
    expect(log).toHaveBeenCalledWith('error', 'auto_update_failed', { error: 'redis down' })
    // a lock that cannot be taken because Redis is down is an error too, not a crash
    const down = { ...storeWith('2026-12-05', 'x'), acquireLock: async () => { throw new Error('ECONNREFUSED') } }
    expect(await createAutoUpdater({ refresher: fakeRefresher(), store: down, minutes: 60, now: () => NOW, log }).tick()).toEqual({ ran: false, reason: 'error', error: 'ECONNREFUSED' })
  })

  it('a refresher already started by an admin between checks counts as busy', async () => {
    const refresher = fakeRefresher()
    refresher.start = vi.fn(() => null)
    const u = createAutoUpdater({ refresher, store: storeWith('2026-12-05', 'x'), minutes: 60, now: () => NOW, log: () => {} })
    expect(await u.tick()).toEqual({ ran: false, reason: 'busy' })
  })
})

// I-11 (user decision 2026-12-08): the day's tickets are built at local midnight and posted in
// the app, every day, without anyone pressing Refresh. The hourly tick drifts, so the updater
// also wakes at 00:01 local; the first run of a new local day fetches, which builds the tickets.
describe('IMP-11 daily tickets at midnight', () => {
  const timersFor = () => {
    /** @type {{ set: import('vitest').Mock<(fn: () => void, ms: number) => number>, clear: import('vitest').Mock, fns: Array<() => void> }} */
    const t = { set: vi.fn((fn, _ms) => { t.fns.push(fn); return t.fns.length }), clear: vi.fn(), fns: [] }
    return t
  }

  it('IMP-11-1 the next build is 00:01 local (Johannesburg, UTC+2), today if not yet past, else tomorrow', () => {
    expect(DAILY_BUILD_TIME).toBe('00:01')
    expect(nextDailyBuild(new Date('2026-12-07T10:00:00Z'))).toBe('2026-12-07T22:01:00.000Z') // 12:00 → 00:01 on 8 Dec
    expect(nextDailyBuild(new Date('2026-12-07T21:59:30Z'))).toBe('2026-12-07T22:01:00.000Z') // 23:59:30
    expect(nextDailyBuild(new Date('2026-12-07T22:00:30Z'))).toBe('2026-12-07T22:01:00.000Z') // 00:00:30, 8 Dec
    expect(nextDailyBuild(new Date('2026-12-07T22:01:00Z'))).toBe('2026-12-08T22:01:00.000Z') // at 00:01 → next night
    expect(nextDailyBuild(new Date('2026-12-07T10:00:00Z'), 'UTC')).toBe('2026-12-08T00:01:00.000Z')
  })

  it('IMP-11-2 the updater wakes at 00:01 even when the hourly tick would come later', async () => {
    let clock = new Date('2026-12-07T21:30:00Z') // 23:30 local
    const timers = timersFor()
    const u = createAutoUpdater({ refresher: fakeRefresher(), store: storeWith(null), minutes: 60, now: () => clock, log: () => {}, timers, firstDelayMs: 5 })
    vi.spyOn(u, 'tick').mockResolvedValue({ ran: true, exitCode: 0 })
    u.start()
    await timers.fns[0]()
    expect(timers.set.mock.calls[1][1]).toBe(31 * 60_000) // 23:30 → 00:01, not 00:30
    expect(u.status()).toMatchObject({ nextAt: '2026-12-07T22:01:00.000Z', dailyBuildAt: '2026-12-07T22:01:00.000Z', dailyBuildTime: '00:01' })
    clock = new Date('2026-12-07T22:01:00Z')
    await timers.fns[1]()
    expect(timers.set.mock.calls[2][1]).toBe(60 * 60_000) // back to hourly after midnight
    expect(u.status().dailyBuildAt).toBe('2026-12-08T22:01:00.000Z')
    u.stop()
  })

  it('IMP-11-3 the 00:01 tick sees yesterday\'s slate and fetches, which builds and posts the new day\'s tickets', async () => {
    const refresher = fakeRefresher()
    const midnight = new Date('2026-12-07T22:01:00Z')
    // yesterday's slate was refreshed 31 minutes ago: still a new local day, so a full run
    const u = createAutoUpdater({ refresher, store: storeWith('2026-12-07', '2026-12-07T21:30:00Z'), minutes: 60, now: () => midnight, log: () => {} })
    expect(await u.tick()).toMatchObject({ ran: true, steps: ['fetch', 'settle'] })
  })

  it('IMP-11-4 a failed run is retried after a few minutes, not an hour (the night\'s tickets must not wait)', async () => {
    const timers = timersFor()
    const u = createAutoUpdater({ refresher: fakeRefresher(), store: storeWith(null), minutes: 60, now: () => new Date('2026-12-07T22:01:00Z'), log: () => {}, timers, firstDelayMs: 5 })
    const tick = vi.spyOn(u, 'tick').mockResolvedValueOnce({ ran: true, exitCode: 1 }).mockResolvedValueOnce({ ran: false, reason: 'error' }).mockResolvedValue({ ran: false, reason: 'locked' })
    u.start()
    await timers.fns[0]()
    expect(RETRY_MS).toBe(5 * 60_000)
    expect(timers.set.mock.calls[1][1]).toBe(RETRY_MS)
    await timers.fns[1]()
    expect(timers.set.mock.calls[2][1]).toBe(RETRY_MS)
    await timers.fns[2]() // locked: another server is running it, back to the normal interval
    expect(timers.set.mock.calls[3][1]).toBe(60 * 60_000)
    expect(tick).toHaveBeenCalledTimes(3)
    u.stop()
  })
})
