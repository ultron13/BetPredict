// Scheduled work as protected endpoints (V-4): Vercel Schedules (or a GitHub Actions schedule)
// POST /api/cron/fetch, /api/cron/settle (and /api/cron/summaries on Vercel, V-5) with `Authorization: Bearer $CRON_SECRET`. They do
// what one auto-updater tick does (server/auto-update.mjs), one step per call so each fits the
// function time limit (docs/vercel/FACTS.md: 300 s on Hobby; fetch took up to 220 s locally).
//
// Scheduled delivery is at least once and may overlap (FACTS.md), so each call:
//   - takes the same Redis lock as the auto-updater; a second caller answers `skipped: locked`;
//   - fetches only when decideSteps says the newest slate is missing or stale, so a duplicate
//     or a late run is a no-op, and the first run of a new local day builds that day's tickets
//     (owner decision 2026-12-08: tickets are built at local midnight);
//   - writes a job record (cron:fetch / cron:settle) that the admin console lists.
// The secret is compared in constant time and never logged. These routes sit before the CSRF
// guard: the caller has no cookies or browser, only the bearer token.
import { createHash, timingSafeEqual, randomUUID } from 'node:crypto'
import express from 'express'
import { decideSteps } from './auto-update.mjs'
import { localDate, slateZone } from '../shared/dates.mjs'

export const CRON_TASKS = ['fetch', 'settle', 'accounts']
// On Vercel the fetch defers the AI summaries to their own step (V-5); the container route
// writes them during the fetch, so it has no such task.
// It also has `backup` (V-12): a daily copy of Redis into the private Blob store.
export const CRON_TASKS_DEFERRED = [...CRON_TASKS, 'summaries', 'backup']
// Once a day, so a run skipped at the lock, failed or never delivered was lost until the next day
// (code review G13). `/api/cron/<task>-missed` runs the task only when it has not succeeded on this
// local day; the schedules call it hourly after the daily run. The plain path always runs, as when
// someone wants a backup before a risky change.
export const CRON_DAILY = ['backup', 'accounts']
const MISSED = '-missed'
// Run by themselves (iteration 151): they change no slate, so they neither wait for the refresh lock nor
// hold it up, and twice an hour they would crowd the other runs out of the job list. Each run is logged.
export const CRON_DIRECT = ['notices']
// A slate younger than this is fresh: the call is skipped. Below the hourly interval, because
// Schedules on Hobby add up to 15 minutes of jitter (FACTS.md): with 60, a run 50 minutes after
// the last would be skipped and the slate would reach two hours old. Duplicate deliveries come
// seconds or minutes apart, well inside it.
export const CRON_FRESH_MINUTES = 45
export const CRON_LOCK = 'refresh'
// Longer than the 300 s function limit, so a running call always holds it; short enough that
// a call cut off at the limit frees it well before the next hourly run.
export const CRON_LOCK_TTL_MS = 6 * 60_000

const digest = (/** @type {unknown} */ s) => createHash('sha256').update(String(s)).digest()

/**
 * True when `header` is exactly `Bearer <secret>`. Equal-length digests: no timing leak.
 * @param {unknown} header @param {string | null | undefined} secret
 */
export function bearerMatches(header, secret) {
  if (!secret || typeof header !== 'string' || !header.startsWith('Bearer ')) return false
  return timingSafeEqual(digest(header.slice('Bearer '.length)), digest(secret))
}

/**
 * The job record calls a run makes (scripts/lib/db.mjs).
 * @typedef {{ createJob(type: string, meta?: object): Promise<{ id: string | number }>,
 *   finishJob(id: string | number, patch: { status: string, error: string | null, meta?: Record<string, unknown> }): Promise<unknown>,
 *   lastSuccessfulJob?(type: string): Promise<{ startedAt: string } | null> }} CronDb
 */

/**
 * @param {{
 *   secret: string | null,
 *   store: import('./auto-update.mjs').SlateStore & { acquireLock(name: string, owner: string, ttlMs: number): Promise<boolean>, releaseLock(name: string, owner: string): Promise<unknown> },
 *   getDb: () => Promise<CronDb>,
 *   runStep: (task: string) => Promise<{ exitCode: number, error?: string, suspect?: boolean }>,
 *   tasks?: string[], direct?: Record<string, () => Promise<object>>,
 *   now?: () => Date, minutes?: number, lockTtlMs?: number,
 *   log?: import('../shared/logger.mjs').LogFn,
 *   afterRun?: ((task: string) => unknown) | null,
 * }} options
 */
export function cronRouter({ secret, store, getDb, runStep, tasks = CRON_TASKS, direct = {}, now = () => new Date(), minutes = CRON_FRESH_MINUTES, lockTtlMs = CRON_LOCK_TTL_MS, log = () => {}, afterRun = null }) {
  const r = express.Router()
  /** Whether a run of `task` started on this local day succeeded; false when that cannot be read. @param {string} task */
  const doneToday = async (task) => {
    try {
      const last = await (await getDb()).lastSuccessfulJob?.(`cron:${task}`)
      return Boolean(last) && localDate(new Date(last?.startedAt ?? 0), slateZone()) === localDate(now(), slateZone())
    } catch (e) {
      log('warn', 'cron_last_run_unknown', { task, error: /** @type {Error} */ (e).message })
      return false
    }
  }
  r.post('/:task', async (req, res) => {
    const catchUp = req.params.task.endsWith(MISSED)
    const task = catchUp ? req.params.task.slice(0, -MISSED.length) : req.params.task
    if (catchUp && !CRON_DAILY.includes(task)) return res.status(404).json({ error: 'not_found' })
    const alone = Object.hasOwn(direct, task) ? direct[task] : null
    if (!alone && !tasks.includes(task)) return res.status(404).json({ error: 'not_found' })
    res.set('Cache-Control', 'no-store')
    if (!secret) return res.status(503).json({ error: 'cron_unavailable', message: 'CRON_SECRET is not set.' })
    if (!bearerMatches(req.get('authorization'), secret)) {
      log('warn', 'cron_unauthorized', { task, ip: req.ip, requestId: req.id })
      return res.status(401).json({ error: 'unauthorized' })
    }

    if (alone) {
      try {
        return res.json({ task, status: 'ok', ...await alone() })
      } catch (e) {
        log('error', 'cron_failed', { task, error: /** @type {Error} */ (e).message })
        return res.status(500).json({ task, status: 'error', error: 'cron_failed' })
      }
    }

    const owner = randomUUID()
    let locked = false
    /** @type {CronDb | null} */
    let db = null
    /** @type {{ id: string | number } | null} */
    let job = null
    const startedAt = Date.now()
    try {
      locked = await store.acquireLock(CRON_LOCK, owner, lockTtlMs)
      if (!locked) {
        log(CRON_DAILY.includes(task) ? 'warn' : 'info', 'cron_skipped', { task, reason: 'locked' })
        return res.json({ task, status: 'skipped', reason: 'locked' })
      }
      if (catchUp && await doneToday(task)) return res.json({ task, status: 'skipped', reason: 'done' })
      if (task === 'fetch') {
        const dates = await store.listDates()
        const latest = /** @type {import('./auto-update.mjs').LatestSlate | null} */ (dates[0] ? await store.getSlate(dates[0]) : null)
        if (!decideSteps(latest, now(), minutes).includes('fetch')) {
          log('info', 'cron_skipped', { task, reason: 'fresh', slateDate: latest?.slateDate })
          return res.json({ task, status: 'skipped', reason: 'fresh', slateDate: latest?.slateDate ?? null })
        }
      }
      try {
        db = await getDb()
        job = await db.createJob(`cron:${task}`, { by: 'schedule' })
      } catch (e) {
        log('warn', 'cron_job_record_failed', { task, error: /** @type {Error} */ (e).message })
      }
      log('info', 'cron_started', { task, jobId: job?.id ?? null })
      const out = await runStep(task)
      const status = out.exitCode === 0 ? 'ok' : 'error'
      // Rebuild what the run changed (the stored stats and dates) before answering, so the first
      // reader after a run is not the one who waits for them (2026-12-15). Never fails the run.
      if (status === 'ok' && afterRun) await Promise.resolve().then(() => afterRun(task)).catch((/** @type {Error} */ e) => log('warn', 'cron_after_run_failed', { task, error: e.message }))
      const durationMs = Date.now() - startedAt
      if (job && db) await db.finishJob(job.id, { status, error: out.error ?? null, ...(out.suspect ? { meta: { suspect: true } } : {}) }).catch((/** @type {Error} */ e) => log('warn', 'cron_job_record_failed', { task, error: e.message }))
      log(status === 'ok' ? 'info' : 'error', 'cron_finished', { task, status, durationMs, jobId: job?.id ?? null, ...(out.error ? { error: out.error } : {}) })
      // A failed run is a problem document (server/problem.mjs): its numeric status replaces the
      // run's 'error'; the job id, duration and the step's error stay as extension members.
      return status === 'ok'
        ? res.json({ task, status, durationMs, jobId: job?.id ?? null })
        : res.status(500).json({ error: 'cron_step_failed', message: out.error ?? 'The step failed.', task, durationMs, jobId: job?.id ?? null })
    } catch (e) {
      const err = /** @type {Error} */ (e)
      log('error', 'cron_failed', { task, error: err.message })
      if (job && db) await db.finishJob(job.id, { status: 'error', error: err.message }).catch(() => {})
      return res.status(500).json({ task, status: 'error', error: 'cron_failed' })
    } finally {
      if (locked) await store.releaseLock(CRON_LOCK, owner).catch((/** @type {Error} */ e) => log('warn', 'cron_unlock_failed', { task, error: e.message }))
    }
  })
  return r
}

/**
 * runStep for cronRouter from a refresher: one named step, waited for. Never rejects.
 * @param {import('./refresh.mjs').Refresher} refresher
 * @returns {(task: string) => Promise<{ exitCode: number, error?: string, suspect?: boolean }>}
 */
export const stepRunner = (refresher) => async (task) => {
  const run = refresher.start('cron', [task])
  if (!run) return { exitCode: -1, error: 'refresh_running' }
  const last = /** @type {import('./refresh.mjs').LastRun} */ (await run.done)
  return { exitCode: last.exitCode, ...(last.error ? { error: last.error } : {}), ...(last.steps.some((s) => s.suspect) ? { suspect: true } : {}) }
}
