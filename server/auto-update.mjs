// Automatic data refresh in the API process (FRESH-03/04), so the app shows today's slate and
// settles finished matches without cron. Every AUTO_UPDATE_MINUTES (default 60; 0 disables):
//   - no slate, the newest slate is from an earlier local day, or it is older than the
//     interval → fetch, then settle;
//   - otherwise → settle only (results land during the day).
// One run at a time: the in-process refresher refuses a second run, and a Redis lock keeps
// two API servers on the same Redis from both running. Failures are logged and reported in
// `status()` (GET /api/admin/refresh), then retried on the next tick; nothing is thrown.
import { randomUUID } from 'node:crypto'
import { FULL_RUN } from './refresh.mjs'
import { localDate, slateZone } from '../shared/dates.mjs'

export const DEFAULT_MINUTES = 60
// Longer than a slow fetch + settle (a few minutes), short enough that a crashed holder clears.
const LOCK_TTL_MS = 30 * 60_000

/** AUTO_UPDATE_MINUTES as a whole number ≥ 0 (0 = off); the default for unset or bad values. */
export function autoUpdateMinutes(env = process.env) {
  const raw = env?.AUTO_UPDATE_MINUTES
  if (raw == null || raw === '') return DEFAULT_MINUTES
  const n = Number(raw)
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_MINUTES
}

/** The steps a tick should run for the newest slate `latest` ({ slateDate, generatedAt } or null). */
export function decideSteps(latest, now = new Date(), minutes = DEFAULT_MINUTES, tz = slateZone()) {
  if (!latest?.slateDate || latest.slateDate < localDate(now, tz)) return FULL_RUN
  const age = now.getTime() - Date.parse(latest.generatedAt)
  if (!Number.isFinite(age) || age >= minutes * 60_000) return FULL_RUN
  return ['settle']
}

export function createAutoUpdater({
  refresher, store, minutes = autoUpdateMinutes(), now = () => new Date(), log = () => {},
  timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (t) => clearTimeout(t) }, firstDelayMs = 5_000,
} = {}) {
  let lastTick = null
  let timer = null
  let nextAt = null
  let ticking = false
  const enabled = minutes > 0

  const record = (entry) => {
    lastTick = { at: now().toISOString(), ...entry }
    return entry
  }

  const self = {
    status: () => ({ enabled, minutes, lastTick, nextAt }),

    /** One check; resolves to what it did. Never throws. */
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
        const latest = dates[0] ? await store.getSlate(dates[0]) : null
        const steps = decideSteps(latest, now(), minutes)
        const run = refresher.start('auto', steps)
        if (!run) return record({ ran: false, reason: 'busy' })
        const done = await run.done
        const out = { ran: true, steps, exitCode: done.exitCode, ...(done.error ? { error: done.error } : {}) }
        if (done.exitCode !== 0) log('error', 'auto_update_failed', { steps, exitCode: done.exitCode, error: done.error })
        return record(out)
      } catch (e) {
        log('error', 'auto_update_failed', { error: e.message })
        return record({ ran: false, reason: 'error', error: e.message })
      } finally {
        ticking = false
        if (locked) await store.releaseLock('refresh', owner).catch(() => {})
      }
    },

    /** Starts the schedule: a first tick shortly after start-up, then one per interval. */
    start() {
      if (!enabled || timer) return false
      // A chain of timeouts, not setInterval: a slow run never overlaps the next tick.
      const loop = (delay) => {
        nextAt = new Date(now().getTime() + delay).toISOString()
        timer = timers.set(async () => {
          await self.tick()
          if (timer) loop(minutes * 60_000)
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
