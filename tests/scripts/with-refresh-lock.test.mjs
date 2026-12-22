// Iteration 84 (code review F9): the host cron script runs its steps under the shared refresh lock.
import { describe, it, expect, vi } from 'vitest'
import { withRefreshLock, EXIT_LOCKED, LOCK_TTL_MS } from '../../scripts/with-refresh-lock.mjs'
import { REFRESH_LOCK_TTL_MS } from '../../server/auto-update.mjs'

/** A lock like scripts/lib/store.mjs acquireLock / releaseLock, in memory. */
function lock(holder = null) {
  const state = { holder }
  return {
    state,
    acquire: vi.fn(async (/** @type {string} */ owner) => { if (state.holder) return false; state.holder = owner; return true }),
    release: vi.fn(async (/** @type {string} */ owner) => { if (state.holder === owner) state.holder = null }),
  }
}

describe('withRefreshLock', () => {
  it('runs the command holding the lock, returns its exit code and releases the lock', async () => {
    const l = lock()
    let heldDuring = null
    const code = await withRefreshLock({ ...l, run: async () => { heldDuring = l.state.holder; return 3 } })
    expect(code).toBe(3)
    expect(heldDuring).toEqual(expect.any(String))
    expect(l.state.holder).toBeNull()
  })

  it('waits while another process holds it, then runs', async () => {
    const l = lock('api')
    const sleep = vi.fn(async () => { l.state.holder = null })
    const run = vi.fn(async () => 0)
    expect(await withRefreshLock({ ...l, run, sleep, pollMs: 5 })).toBe(0)
    expect(sleep).toHaveBeenCalledWith(5)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('gives up after the wait with exit code 75 and runs nothing', async () => {
    const l = lock('api')
    let t = 0
    const run = vi.fn(async () => 0)
    const log = vi.fn()
    const code = await withRefreshLock({ ...l, run, waitMs: 60_000, pollMs: 15_000, sleep: async (ms) => { t += ms }, now: () => t, log })
    expect(code).toBe(EXIT_LOCKED)
    expect(run).not.toHaveBeenCalled()
    expect(l.state.holder).toBe('api')
    expect(log).toHaveBeenLastCalledWith(expect.stringMatching(/gave up after 1 min/))
  })

  it('runs without the lock when Redis cannot be reached, as the cron script did before (review of PR 311)', async () => {
    const release = vi.fn()
    const run = vi.fn(async () => 0)
    const log = vi.fn()
    expect(await withRefreshLock({ acquire: async () => { throw new Error('ECONNREFUSED') }, release, run, log })).toBe(0)
    expect(run).toHaveBeenCalledTimes(1)
    expect(release).not.toHaveBeenCalled()
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/could not reach Redis .*ECONNREFUSED.*running without the lock/))
  })

  it('releases the lock when the command throws', async () => {
    const l = lock()
    await expect(withRefreshLock({ ...l, run: async () => { throw new Error('boom') } })).rejects.toThrow('boom')
    expect(l.state.holder).toBeNull()
  })

  it('holds it as long as the API does', () => {
    expect(LOCK_TTL_MS).toBe(REFRESH_LOCK_TTL_MS)
  })
})
