// Automatic data refresh in the API process (FRESH-03/04), so the app shows today's slate and
// settles finished matches without cron. Every AUTO_UPDATE_MINUTES (default 60; 0 disables):
//   - no slate, the newest slate is from an earlier local day, or it is older than the
//     interval → fetch, then settle;
//   - otherwise → settle only (results land during the day).
// Besides the interval it wakes at 00:01 local (DAILY_BUILD_TIME), so each day's tickets are
// built and posted at midnight however the hourly ticks drift; a failed run retries in 5 min.
// One run at a time: the in-process refresher refuses a second run, and a Redis lock keeps
// two API servers on the same Redis from both running. Failures are logged and reported in
// `status()` (GET /api/admin/refresh), then retried on the next tick; nothing is thrown.
import { randomUUID } from 'node:crypto'
import { FULL_RUN } from './refresh.mjs'
import { localDate, slateZone, zonedToUtc, addDays } from '../shared/dates.mjs'

// The interval's default lives with the other settings (server/config.mjs); re-exported here.
import { DEFAULT_MINUTES } from './config.mjs'
export { DEFAULT_MINUTES }
// The day's tickets are built and posted at local midnight (user decision 2026-12-08). One
// minute past, so the local date has certainly turned: the first run of a new local day
// fetches (decideSteps), and the fetch builds the tickets for the new date.
export const DAILY_BUILD_TIME = '00:01'
// After a failed run, try again this soon rather than a whole interval later.
export const RETRY_MS = 5 * 60_000
// Longer than a slow fetch + settle (a few minutes), short enough that a crashed holder clears.
export const REFRESH_LOCK_TTL_MS = 30 * 60_000
const LOCK_TTL_MS = REFRESH_LOCK_TTL_MS

/**
 * @typedef {{ slateDate?: string, generatedAt?: string }} LatestSlate the fields of the newest slate a tick reads
 * @typedef {{ acquireLock?(name: string, owner: string, ttlMs: number): Promise<boolean>,
 *   releaseLock?(name: string, owner: string): Promise<unknown>, listDates(): Promise<string[]>,
 *   getSlate(date: string): Promise<unknown> }} SlateStore the Redis store, or a fake; without a lock one process runs alone
 * @typedef {{ ran: boolean, reason?: string, steps?: string[], exitCode?: number, error?: string }} TickResult
 * @typedef {{ set(fn: () => unknown, ms: number): unknown, clear(timer: unknown): void }} Timers
 */

/** AUTO_UPDATE_MINUTES as a whole number ≥ 0 (0 = off); the default for unset or bad values. */
export function autoUpdateMinutes(env = process.env) {
  const raw = env?.AUTO_UPDATE_MINUTES
  if (raw == null || raw === '') return DEFAULT_MINUTES
  const n = Number(raw)
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_MINUTES
}

/**
 * The steps a tick should run for the newest slate `latest` ({ slateDate, generatedAt } or null).
 * @param {LatestSlate | null | undefined} latest
 */
export function decideSteps(latest, now = new Date(), minutes = DEFAULT_MINUTES, tz = slateZone()) {
  if (!latest?.slateDate || latest.slateDate < /** @type {string} */ (localDate(now, tz))) return FULL_RUN
  const age = now.getTime() - Date.parse(String(latest.generatedAt))
  if (!Number.isFinite(age) || age >= minutes * 60_000) return FULL_RUN
  return ['settle']
}

/** The next DAILY_BUILD_TIME in `tz` strictly after `now`, as an ISO instant. */
export function nextDailyBuild(now = new Date(), tz = slateZone()) {
  const today = /** @type {string} */ (localDate(now, tz))
  // Both are valid local times, so neither conversion is null.
  const at = /** @type {string} */ (zonedToUtc(today, DAILY_BUILD_TIME, tz))
  return Date.parse(at) > now.getTime() ? at : /** @type {string} */ (zonedToUtc(addDays(today, 1), DAILY_BUILD_TIME, tz))
}

const failed = (/** @type {TickResult | undefined} */ r) => r?.reason === 'error' || (r?.ran && r.exitCode !== 0)

/**
 * @param {{ refresher: import('./refresh.mjs').Refresher, store: SlateStore, minutes?: number, now?: () => Date,
 *   log?: import('../shared/logger.mjs').LogFn, timers?: Timers, firstDelayMs?: number }} options
 */
export function createAutoUpdater({
  refresher, store, minutes = autoUpdateMinutes(), now = () => new Date(), log = () => {},
  timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (t) => clearTimeout(/** @type {NodeJS.Timeout} */ (t)) }, firstDelayMs = 5_000,
}) {
  /** @type {(TickResult & { at: string }) | null} */
  let lastTick = null
  /** @type {unknown} */
  let timer = null
  /** @type {string | null} */
  let nextAt = null
  let ticking = false
  const enabled = minutes > 0

  const record = (/** @type {TickResult} */ entry) => {
    lastTick = { at: now().toISOString(), ...entry }
    return entry
  }

  const self = {
    status: () => ({ enabled, minutes, lastTick, nextAt, dailyBuildTime: DAILY_BUILD_TIME, dailyBuildAt: enabled ? nextDailyBuild(now()) : null }),

    /**
     * One check; resolves to what it did. Never throws.
     * @returns {Promise<TickResult>}
     */
    async tick() {
      if (!enabled) return { ran: false, reason: 'disabled' }
      if (ticking || refresher.running()) return record({ ran: false, reason: 'busy' })
      ticking = true
      const owner = randomUUID()
      let locked = false
      try {
        if (store.acquireLock) {
          locked = await store.acquireLock('refresh', owner, LOCK_TTL_MS)
          if (!locked) return record({ ran: false, reason: 'locked' })
        }
        const dates = await store.listDates()
        const latest = /** @type {LatestSlate | null} */ (dates[0] ? await store.getSlate(dates[0]) : null)
        const steps = decideSteps(latest, now(), minutes)
        const run = refresher.start('auto', steps)
        if (!run) return record({ ran: false, reason: 'busy' })
        const done = /** @type {import('./refresh.mjs').LastRun} */ (await run.done)
        const out = { ran: true, steps, exitCode: done.exitCode, ...(done.error ? { error: done.error } : {}) }
        if (done.exitCode !== 0) log('error', 'auto_update_failed', { steps, exitCode: done.exitCode, error: done.error })
        return record(out)
      } catch (e) {
        const err = /** @type {Error} */ (e)
        log('error', 'auto_update_failed', { error: err.message })
        return record({ ran: false, reason: 'error', error: err.message })
      } finally {
        ticking = false
        if (locked && store.releaseLock) await store.releaseLock('refresh', owner).catch(() => {})
      }
    },

    /** Starts the schedule: a first tick shortly after start-up, then one per interval. */
    start() {
      if (!enabled || timer) return false
      // A chain of timeouts, not setInterval: a slow run never overlaps the next tick.
      const loop = (/** @type {number} */ delay) => {
        nextAt = new Date(now().getTime() + delay).toISOString()
        timer = timers.set(async () => {
          const r = await self.tick()
          if (!timer) return
          // The interval, cut short by a retry after a failure and by tonight's build time.
          const t = now().getTime()
          const base = failed(r) ? Math.min(RETRY_MS, minutes * 60_000) : minutes * 60_000
          loop(Math.min(base, Date.parse(nextDailyBuild(new Date(t))) - t))
        }, delay)
      }
      loop(firstDelayMs)
      log('info', 'auto_update_started', { minutes })
      return true
    },

    stop() {
      if (timer) timers.clear(timer)
      timer = null
      nextAt = null
    },
  }
  return self
}
