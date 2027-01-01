/**
 * BetPredict API — serves prediction slates, history and accuracy stats live from
 * Redis, plus the built frontend (SPA). Stateless; designed to sit behind a LB.
 *
 *   GET /api/health        readiness: Redis connectivity (503 when Redis is down), plus the pipeline's
 *                          service-level objectives (`slo`, M-34; informational, never the status code)
 *   GET /api/live          liveness: the process answers (no dependency checked)
 *   GET /api/metrics       Prometheus metrics; only with a metrics token (Authorization: Bearer)
 *   GET /api/dates         retained dates (last ~31d) with W/L/void/pending counts
 *   GET /api/slate?date=   slate for a date (defaults to the most recent); &tickets=count: without its tickets, with their count (S-14); &mixed=apart or only: without the mixed batches, or just them; &legs=packed: legs' match details sent once
 *   GET /api/stats?days=   accuracy aggregates (match level + prediction level); days = 7, 14 or 31
 *   GET /api/source-record?source=  one source's graded record and its latest picks
 *   GET /api/posted[?fingerprint=]  fingerprints of the accumulators as posted; GET /api/posted-file?fingerprint= the file itself
 *   GET /api/sports?date=  lightweight sport list + counts for a date
 *   GET  /api/accumulators/history?status=&kind=  BetPredict accumulators in the retained window, graded; kind=mixed: the mixed tickets; kind=combos: the same-match combos
 *   GET  /api/assistant    whether the AI assistant is configured (and which model)
 *   POST /api/assistant    { messages, date?, focusId?, slip?, conversationId? } → grounded reply via OpenRouter;
 *                          the assistant may change the slip with tools and return it.
 *   POST /api/assistant/stop   { askId } → 204; ends the answer to the question sent with that askId
 *                          With Accept: text/event-stream: SSE "delta" (text as written) and "step"
 *                          events, then "done" or "error"
 *   POST /api/auth/register | /login | /logout, GET /api/auth/me   accounts (server/auth.mjs)
 *   GET  /api/admin/users  administrators only: the user list (no password hashes)
 *   /api/conversations[/:id]   the signed-in user's assistant conversations (list, read, rename, delete)
 *   /api/accumulators[/:id[/duplicate]|/import]   the signed-in user's saved accumulators (CRUD)
 *
 * Every state-changing /api request must send X-Requested-With: BetPredict (CSRF).
 * POST/PATCH under /api/accumulators, /api/conversations and /api/admin accept an optional
 * Idempotency-Key header: a retry replays the first response (server/idempotency.mjs).
 * Every error is application/problem+json (RFC 7807): type, title, status, detail, instance,
 * requestId, plus the legacy `error` code and `message` (server/problem.mjs).
 */
import { ClientClosedError, ClientOfflineError, ConnectionTimeoutError, DisconnectsClientError, ReconnectStrategyError, SocketClosedUnexpectedlyError } from 'redis'
import { PAGE_PATHS } from '../shared/pages.mjs'
import { randomUUID, timingSafeEqual, createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { gzip as gzipCb, brotliCompress as brotliCb, constants as zlibConstants } from 'node:zlib'
import express from 'express'
import helmet from 'helmet'
import { permissionsPolicy, HELMET_OPTIONS } from './security-headers.mjs'
import compression from 'compression'
import cors from 'cors'
import { rateLimit } from 'express-rate-limit'
import { existsSync } from 'node:fs'
import { join, posix } from 'node:path'
import * as defaultStore from '../scripts/lib/store.mjs'
import { computeStats, summariseSlates, accumulatorHistory, STATS_PERIODS } from '../scripts/lib/stats.mjs'
import { RETAIN_DAYS } from '../scripts/lib/store.mjs'
import { SOURCES } from '../shared/sources.mjs'
import { trackRecordLedger, recentPicks, backtestReport, parseBacktestQuery, withArchive, sourceReport } from '../scripts/lib/track-record.mjs'
import { createAssistant, validateConversation, contextMessages, AssistantError } from './assistant.mjs'
import { normalizeSlate, withoutStatedChances } from '../shared/predictions.mjs'
import { packLegs } from '../shared/legPack.mjs'
import { addDays, localDate, slateZone } from '../shared/dates.mjs'
import { MIXED_DAYS, MAX_BATCHES } from '../shared/mixed.mjs'
import { createAuth, csrfGuard, deviceExclusion } from './auth.mjs'
import { pipelineSlo } from './slo.mjs'
import { loadFootballModel } from '../scripts/lib/models/football-model.mjs'
import { adminRouter } from './admin.mjs'
import { REFRESH_LOCK_TTL_MS } from './auto-update.mjs'
import { getDb as defaultGetDb } from '../scripts/lib/db.mjs'
import { accumulatorsRouter } from './accumulators.mjs'
import { callsRouter } from './calls.mjs'
import { conversationsRouter, titleFrom } from './conversations.mjs'
import { createMetrics, routeLabel } from './metrics.mjs'
import { cronRouter } from './cron.mjs'
import { pushRouter } from './push.mjs'
import { runPushNotices } from './push-notices.mjs'
import { problemDetails } from './problem.mjs'
import { botGuard, DEFAULT_BURST_LIMIT } from './bot-guard.mjs'
import { shareRoute } from './share.mjs'
import { activeExclusion } from '../shared/self-exclusion.mjs'
import { idempotency, memoryIdempotencyStore } from './idempotency.mjs'
import { logger } from '../shared/logger.mjs'
import { checkClientError } from './client-errors.mjs'

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
// Longest gap between scheduled runs (:01, :31, :46) plus slack; each run rebuilds them (2026-12-15).
/** The longest one answer may take, model calls and tools together (the app gives up at 60 s too). */
const REPLY_TIMEOUT_MS = 60_000
const STOP_TTL_SECONDS = 120
/** @param {unknown} v @returns {v is string} */
const isAskId = (v) => typeof v === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v)
export const SUMMARY_MAX_AGE_MS = 35 * 60_000
const gzip = promisify(gzipCb)
const brotli = promisify(brotliCb)
// Quality 6: on the 12 Dec slate (1.53 MB of JSON) 69.6 kB against gzip's 112.6 kB, in about
// the same time (28 ms against 22 ms); 11 is 62 kB but takes 2.9 s (2026-12-15).
const BROTLI = { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 6 } }

/**
 * @typedef {import('express').Request} Request
 * @typedef {import('express').Response} Response
 * @typedef {Awaited<ReturnType<typeof jsonBody>>} Body
 * @typedef {typeof import('../scripts/lib/store.mjs')} StoreModule
 * @typedef {Pick<StoreModule, 'listDates' | 'getSlate' | 'ping'>
 *   & Partial<Pick<StoreModule, 'getSlates' | 'getRev' | 'getSummary' | 'saveSummary' | 'getLedgerArchive' | 'listPosted' | 'getPosted' | 'getPostedFile' | 'acquireLock' | 'releaseLock'>>} AppStore
 *   the slate store: the Redis module, or a fake with the same calls (the lock calls are needed
 *   only with `cron`, and checked when it is given)
 * @typedef {Awaited<ReturnType<typeof defaultGetDb>>} Db
 * @typedef {{ secret: string | null, runStep: (task: string) => Promise<{ exitCode: number, error?: string }>,
 *   tasks?: string[], minutes?: number }} CronOptions
 * @typedef {{
 *   store?: AppStore, trustProxy?: boolean | number | string[], distDir?: string, dataDir?: string,
 *   corsOrigin?: boolean | string | string[], cacheTtlMs?: number, rateLimitPerMin?: number,
 *   botGuardMode?: 'block' | 'log' | 'off', burstLimit?: number,
 *   rateLimitStore?: ((name: string) => import('express-rate-limit').Store) | null,
 *   idempotencyStore?: import('./idempotency.mjs').IdemStore, mfaKey?: Buffer | null, adminRequireMfa?: boolean, termsVersion?: string | null,
 *   healthTimeoutMs?: number, sloCacheMs?: number,
 *   loadModel?: (opts: { warn: (detail: string) => void }) => ReturnType<typeof loadFootballModel>,
 *   backupScheduled?: boolean, assistant?: ReturnType<typeof createAssistant>, assistantRatePerMin?: number,
 *   db?: Db, secureCookie?: boolean, loginLimitPerWindow?: number, registerLimitPerWindow?: number,
 *   refresher?: import('./refresh.mjs').Refresher | null,
 *   autoUpdater?: ReturnType<typeof import('./auto-update.mjs').createAutoUpdater> | null,
 *   refreshLimitPerWindow?: number, accessLog?: boolean, metricsToken?: string | null,
 *   metrics?: ReturnType<typeof createMetrics>, cron?: CronOptions | null, pushNotices?: boolean, siteUrl?: string, log?: import('../shared/logger.mjs').LogFn,
 * }} AppOptions
 */

/**
 * A response body built once (B-37): the JSON text, its Brotli and gzip forms and a strong ETag.
 * @param {unknown} value
 */
export async function jsonBody(value) {
  const text = JSON.stringify(value)
  const [br, gz] = await Promise.all([brotli(text, BROTLI), gzip(text)])
  return { text, br, gz, etag: `"${createHash('sha256').update(text).digest('base64url').slice(0, 27)}"` }
}

/** Send a jsonBody(): 304 when the client has it, Brotli or gzip when accepted, otherwise the text. */
// Public data (slates, dates, stats, history): browsers keep 30 s; the Vercel CDN keeps a
// minute and serves the last copy for up to 5 more while it refreshes (2026-12-12: without it
// every request reached the function, 0.4-5 s). Only 200s set it; errors are never cached.
// The CDN answers from its cache without the break check below, so vercel.json sends a browser
// on a break to /api/on-break first (iterations 164 and 165; a test compares the two).
export const PUBLIC_CACHE = { 'Cache-Control': 'public, max-age=30', 'CDN-Cache-Control': 'max-age=60, stale-while-revalidate=300' }

/** @param {Request} req @param {Response} res @param {Body} body */
export function sendBody(req, res, body) {
  res.set('ETag', body.etag).vary('Accept-Encoding').type('application/json; charset=utf-8')
  if (req.fresh) return res.status(304).end()
  // Already encoded, so the compression middleware leaves it alone.
  // Brotli whenever the client takes it: browsers list it last ("gzip, deflate, br, zstd"), and
  // the negotiator follows the client's order between equal weights.
  if (req.acceptsEncodings('br')) return res.set('Content-Encoding', 'br').send(body.br)
  if (req.acceptsEncodings('gzip', 'identity') === 'gzip') return res.set('Content-Encoding', 'gzip').send(body.gz)
  return res.send(body.text)
}

/**
 * Validate an optional ?date= query value. Returns { date } or { error }.
 * @param {unknown} raw
 * @returns {{ date: string | undefined, error?: undefined } | { error: string, date?: undefined }}
 */
export function parseDateParam(raw) {
  if (raw === undefined) return { date: undefined }
  if (typeof raw !== 'string' || !DATE_RE.test(raw)) return { error: 'invalid_date' }
  const d = new Date(`${raw}T00:00:00Z`)
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== raw) return { error: 'invalid_date' }
  return { date: raw }
}

/** Reject a promise that takes longer than `ms`. */
const STORE_DOWN_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH'])
// By class: node-redis never sets their `name`, which is a plain "Error" (iteration 201, release audit F4).
const STORE_DOWN_ERRORS = [ClientClosedError, ClientOfflineError, ConnectionTimeoutError, DisconnectsClientError, ReconnectStrategyError, SocketClosedUnexpectedlyError]

/** True for errors that mean Redis could not be reached (store.mjs and node-redis), not a bug (V-17). */
export function storeUnavailable(/** @type {unknown} */ err) {
  const e = /** @type {{ message?: unknown, code?: unknown, name?: unknown }} */ (err)
  return Boolean(err) && (/^(?:redis:|LOADING )/.test(String(e.message ?? '')) /* LOADING: started, still reading its data */ || STORE_DOWN_CODES.has(String(e.code)) || STORE_DOWN_ERRORS.some((C) => err instanceof C))
}

/**
 * @template T
 * @param {Promise<T>} p @param {number} ms @param {string} [label]
 * @returns {Promise<T>}
 */
export const withTimeout = (p, ms, label = 'timeout') =>
  Promise.race([p, new Promise((/** @type {(v: never) => void} */ _, rej) => setTimeout(() => rej(new Error(label)), ms).unref?.())])

// Lives in server/config.mjs with the other settings parsers (so the config module imports no
// part of the app); re-exported here for existing callers.
export { parseTrustProxy } from './config.mjs'

export const CACHE_SWEEP_AT = 100
export const CACHE_MAX = 500

/** @param {AppOptions} [options] */
export function createApp({
  store = /** @type {AppStore} */ (defaultStore),
  trustProxy = /** @type {boolean | number | string[]} */ (false),
  distDir = undefined,
  // Where fetch/settle write the static fallback snapshots (public/data). Served at /data ahead
  // of dist/, whose copies are frozen at build time (B-27).
  dataDir = undefined,
  corsOrigin = /** @type {boolean | string | string[]} */ ('*'),
  cacheTtlMs = 15_000,
  rateLimitPerMin = 120,
  // Bot protection on the public prediction reads (server/bot-guard.mjs): 'block', 'log' or
  // 'off'. Off unless asked for; the production wiring (server/build.mjs) turns it on (BOT_GUARD).
  botGuardMode = /** @type {'block' | 'log' | 'off'} */ ('off'),
  burstLimit = DEFAULT_BURST_LIMIT,
  // (name) => an express-rate-limit store shared by every API process (B-29); omitted, each
  // limiter counts in this process's memory.
  rateLimitStore = null,
  // Idempotency-Key records (server/idempotency.mjs): Redis in production, memory by default.
  idempotencyStore = memoryIdempotencyStore(),
  // 32-byte key that encrypts second-factor secrets (MFA_KEY, B-31-b-1); null: no enrolment.
  mfaKey = /** @type {Buffer | null} */ (null),
  // Administrators must have two-step sign-in on to use /api/admin (ADMIN_REQUIRE_MFA); off by default.
  adminRequireMfa = false,
  pushNotices = true, // notices to phones (server/push-notices.mjs); each person asks for them
  siteUrl = 'https://betpredict-xi.vercel.app', // the site's address, for share previews and for push services to reach the sender; APP_URL replaces it
  termsVersion = null, // the terms accounts must accept (server/build.mjs); null asks nobody
  healthTimeoutMs = 2000,
  sloCacheMs = 60_000,
  loadModel = (opts) => loadFootballModel(undefined, opts),
  // S-10: a daily backup runs here (the cron:backup schedule needs the Blob store's token), so
  // its age is an objective; elsewhere it is off.
  backupScheduled = Boolean(process.env.BLOB_READ_WRITE_TOKEN),
  assistant = createAssistant(),
  assistantRatePerMin = 10,
  db = undefined,
  secureCookie = false,
  loginLimitPerWindow = 10,
  registerLimitPerWindow = 5,
  refresher = null,
  autoUpdater = null,
  refreshLimitPerWindow = 3,
  // Observability: one JSON line per /api request (off in tests), and /api/metrics behind a
  // bearer token (no token = the route does not exist).
  accessLog = false,
  metricsToken = null,
  metrics = createMetrics(),
  // Scheduled work (V-4): { secret, runStep, minutes? }. Without it /api/cron/* does not exist.
  cron = /** @type {null | { secret: string | null, runStep: (task: string) => Promise<{ exitCode: number, error?: string }>, tasks?: string[], minutes?: number }} */ (null),
  log = /** @type {import('../shared/logger.mjs').LogFn} */ (logger),
} = {}) {
  // Tiny in-process cache so bursts of traffic don't re-read Redis. The promise is cached, so
  // requests arriving while an entry is being built share that one build (B-32); a failed
  // build is dropped, so the next request tries again.
  // Bounded (B-38): any valid date makes a key, and on Vercel an instance that never runs a
  // refresh never clears its map. Past CACHE_SWEEP_AT entries an insert drops the expired ones;
  // the map never holds more than CACHE_MAX (oldest dropped first).
  /** @type {Map<string, { v: Promise<unknown>, t: number }>} */
  const cache = new Map()
  /**
   * @template T
   * @param {string} key @param {() => T | Promise<T>} fn
   * @returns {Promise<T>}
   */
  function cached(key, fn) {
    const now = Date.now()
    const hit = cache.get(key)
    if (hit && now - hit.t < cacheTtlMs) return /** @type {Promise<T>} */ (hit.v)
    if (cache.size >= CACHE_SWEEP_AT) {
      for (const [k, e] of cache) if (now - e.t >= cacheTtlMs) cache.delete(k)
      while (cache.size >= CACHE_MAX) cache.delete(/** @type {string} */ (cache.keys().next().value))
    }
    const entry = { v: Promise.resolve().then(fn), t: now }
    entry.v.catch(() => { if (cache.get(key) === entry) cache.delete(key) })
    cache.delete(key) // re-inserted last, so the oldest entry is the first one dropped
    cache.set(key, entry)
    return entry.v
  }
  // Answers computed from the retained slates (B-32): ~0.5 s of CPU for the stats on a month of
  // live data, so they are cached like the slates themselves (same TTL, same clearCache()).
  // A cold instance had to read every retained slate (~6 MB) and compute them again: /api/stats
  // and /api/dates took 2-3.5 s on a cache miss (the production smoke test failed its 2 s p95,
  // 2026-12-14/15). The default stats and the dates index are also stored in Redis, reused while
  // no slate was written since (`slate:rev`) and for at most SUMMARY_MAX_AGE_MS, as the stats
  // depend on the clock too (the 48 h no-result-source mark).
  /**
   * @template T
   * @param {string} name @param {(slates: Slate[]) => T | Promise<T>} from @param {{ fresh?: boolean }} [opts]
   * @returns {Promise<T>}
   */
  const summarised = async (name, from, { fresh = false } = {}) => {
    const compute = async () => from((await loadRetained()).slates)
    if (!store.getRev || !store.getSummary || !store.saveSummary) return compute()
    let rev
    try {
      rev = await store.getRev()
      const s = fresh ? null : await store.getSummary(name)
      // Stored by this function under the same name, so it is compute's result.
      if (s && s.rev === rev && Date.now() - s.at < SUMMARY_MAX_AGE_MS) return /** @type {T} */ (s.value)
    } catch {
      return compute()
    }
    // Iteration 91 (code review F7): this instance's copy of the slates can be older than `rev`.
    // Read them again then, and store the summary under the revision its own slates were read at:
    // old figures used to be stored under the new revision, and every instance served them.
    const kept = cache.get('retained')
    let retained = await loadRetained()
    if (retained.rev !== rev && kept) {
      // Only the copy found old: another summary may already be reading the new one.
      if (cache.get('retained') === kept) cache.delete('retained')
      retained = await loadRetained()
    }
    const value = await from(retained.slates)
    if (retained.rev == null) return value
    const saved = store.saveSummary(name, { rev: retained.rev, at: Date.now(), value }).catch(() => {})
    if (fresh) await saved
    return value
  }
  const statsFor = async (/** @type {number} */ days, /** @type {{ fresh?: boolean }} */ opts = {}) => cached(`stats:${days}`, () => {
    const from = (/** @type {Slate[]} */ slates) => computeStats(slates, new Date(), { days })
    return days === RETAIN_DAYS ? summarised('stats', from, opts) : loadRetained().then((r) => from(r.slates))
  })
  const datesIndex = (/** @type {{ fresh?: boolean }} */ opts = {}) => cached('dates:summary', () => summarised('dates', (slates) => summariseSlates(slates).sort((a, b) => b.date.localeCompare(a.date)), opts))
  // After a scheduled run: drop this instance's copies and store freshly computed summaries, so
  // readers on cold instances find them instead of waiting 2-3 s to compute them.
  const warmSummaries = async (/** @type {string} */ task) => {
    if (task === 'backup' || task === 'accounts') return // neither changes a slate
    cache.clear()
    await Promise.all([statsFor(RETAIN_DAYS, { fresh: true }), datesIndex({ fresh: true })])
  }
  /** @typedef {import('../scripts/lib/slate.mjs').SlSlate} Slate a stored slate (store.mjs reads it checked) */
  /** @param {Slate | null | undefined} s @returns {s is Slate} */
  const isSlate = (s) => s != null
  const loadRetained = () =>
    cached('retained', async () => {
      // Read before the slates, so it is never newer than they are; null when it is not known.
      const rev = store.getRev ? await store.getRev().catch(() => null) : null
      const dates = await store.listDates()
      const raw = store.getSlates ? await store.getSlates(dates) : (await Promise.all(dates.map((d) => store.getSlate(d)))).filter(isSlate)
      // Normalised on read: the assistant, its tools and the stats never see the retired
      // placeholder model's seeded numbers (shared/predictions.mjs).
      return { rev, dates, slates: raw.map(normalizeSlate) }
    })
  // The next two days' slates, saved ahead outside the dated index (I-20): the app shows them
  // as Tomorrow and the day after, so the assistant's tools can reach them too.
  const loadAhead = (/** @type {string | undefined} */ latest) =>
    cached(`ahead:${latest}`, async () => {
      if (!latest) return []
      const raw = await Promise.all([1, 2].map((n) => store.getSlate(addDays(latest, n)).catch(() => null)))
      return raw.filter(isSlate).map(normalizeSlate)
    })
  const resolveDate = async (/** @type {Request} */ req, /** @type {Response} */ res) => {
    const { date, error } = parseDateParam(req.query.date)
    if (error) { res.status(400).json({ error, message: 'date must be YYYY-MM-DD' }); return null }
    if (date) return date
    const dates = await cached('dates', () => store.listDates())
    if (!dates[0]) { res.status(404).json({ error: 'no_slates' }); return null }
    return dates[0]
  }

  const app = express()
  app.disable('x-powered-by')
  // Client IPs (rate limits, logs) come from X-Forwarded-For only behind a configured proxy.
  app.set('trust proxy', trustProxy)
  // Request id (B-05): a well-formed one from a proxy is kept, anything else replaced. It is
  // returned on every response and in 500 bodies, and logged with failures, so a user's
  // report can be matched to the log line.
  app.use((req, res, next) => {
    const incoming = req.get('X-Request-Id')
    req.id = incoming && /^[A-Za-z0-9._-]{8,64}$/.test(incoming) ? incoming : randomUUID()
    res.setHeader('X-Request-Id', req.id)
    next()
  })
  // Every 4xx/5xx JSON body is sent as RFC 7807 problem details (server/problem.mjs).
  app.use(problemDetails)
  // Request metrics and the access log, recorded when the response is finished. The path is
  // logged without its query string; health checks and scrapes are counted but not logged.
  const QUIET = new Set(['/api/health', '/api/live', '/api/metrics'])
  app.use((req, res, next) => {
    const t0 = metrics.now()
    res.on('finish', () => {
      const seconds = (metrics.now() - t0) / 1000
      const route = routeLabel(req)
      metrics.observe(req.method, route, res.statusCode, seconds)
      if (accessLog && route !== 'static' && !QUIET.has(req.path)) {
        log(res.statusCode >= 500 ? 'error' : 'info', 'request', {
          method: req.method, path: req.path, route, status: res.statusCode, ms: Math.round(seconds * 1000),
          requestId: req.id, ...(req.user ? { userId: req.user.id } : {}),
        })
      }
    })
    next()
  })
  app.use(helmet(HELMET_OPTIONS))
  app.use(permissionsPolicy) // S-12
  // Event streams must reach the client as they are written, so they are never compressed.
  app.use(compression({ filter: (req, res) => !String(res.getHeader('Content-Type') ?? '').startsWith('text/event-stream') && compression.filter(req, res) }))
  app.use(cors({ origin: corsOrigin, methods: ['GET', 'HEAD', 'OPTIONS'] }))
  const sharedStore = (/** @type {string} */ name) => (rateLimitStore ? { store: rateLimitStore(name) } : {})
  app.use('/api', rateLimit({ windowMs: 60_000, limit: rateLimitPerMin, standardHeaders: 'draft-7', legacyHeaders: false, ...sharedStore('api') }))
  for (const mw of botGuard({ mode: botGuardMode, burstLimit, ...sharedStore('burst'), log, onRefuse: (reason) => metrics.botRefusal(reason) })) app.use(mw)
  // Notices to phones (iteration 151). The container's own timer calls this too (server/index.mjs).
  const sendNotices = async () => (pushNotices ? runPushNotices({ getDb: () => (db ? Promise.resolve(db) : defaultGetDb()), store, contact: siteUrl, log }) : { status: 'skipped', reason: 'off' })
  app.locals.sendNotices = sendNotices
  // Before the CSRF guard: a scheduler has no browser or cookies, only its bearer token (V-4).
  if (cron) {
    const { acquireLock, releaseLock } = store
    if (!acquireLock || !releaseLock) throw new Error('createApp: the cron routes need a store with acquireLock and releaseLock')
    app.use('/api/cron', cronRouter({ secret: cron.secret, runStep: cron.runStep, direct: { notices: sendNotices }, ...(cron.tasks ? { tasks: cron.tasks } : {}), ...(cron.minutes ? { minutes: cron.minutes } : {}), store: { ...store, acquireLock, releaseLock }, getDb: () => (db ? Promise.resolve(db) : defaultGetDb()), log, afterRun: warmSummaries }))
  }
  app.use('/api', csrfGuard)

  // Accounts. The database is resolved on first use, so read-only routes never need it.
  const getDb = db ? async () => db : defaultGetDb
  const auth = createAuth({ getDb, secureCookie, loginLimitPerWindow, registerLimitPerWindow, log, sharedStore, mfaKey, adminRequireMfa, termsVersion, onAuthFailure: (reason) => metrics.authFailure(reason) })
  // An accumulator's share link; on Vercel /share is rewritten to /api/share. Before the session and the
  // break check: it reads no database and shows no prediction, and the app it opens keeps the break.
  app.get(['/share', '/api/share'], shareRoute({ siteUrl }))
  // The service checks never read the account (iteration 201): a signed-in person's browser got an error from
  // them while the database was down, which is when they are for.
  const NO_ACCOUNT = new Set(['/api/health', '/api/live', '/api/metrics'])
  app.use('/api', (req, res, next) => (NO_ACCOUNT.has(req.baseUrl + req.path) ? next() : auth.attachUser(req, res, next)))
  app.use('/api/auth', auth.router)
  // Self-exclusion (Phase 4, shared/self-exclusion.mjs): while an account's break runs, every
  // other /api route refuses it, except the service checks. The break also holds in a browser
  // the account used, signed out or not (the bp_break cookie, server/auth.mjs; owner decision
  // 2026-12-20). Administrators keep the admin console, which runs the service, not betting.
  const EXCLUSION_OPEN = new Set(['/api/health', '/api/live', '/api/metrics', '/api/client-errors', '/api/assistant/stop'])
  /** @param {Response} res @param {string} until */
  const refuseBreak = (res, until) => res.set('Cache-Control', 'no-store').status(403).json({ error: 'self_excluded', until, message: `You chose a break from BetPredict until ${until}. Predictions, statistics, accumulators and the assistant are closed to this account and this browser until then.` })
  app.use('/api', (req, res, next) => {
    const until = activeExclusion(req.user) ?? deviceExclusion(req.headers.cookie)
    if (!until || EXCLUSION_OPEN.has(req.baseUrl + req.path) || (req.user?.role === 'admin' && req.path.startsWith('/admin'))) return next()
    refuseBreak(res, until)
  })

  /** @type {(fn: (req: Request, res: Response) => unknown) => import('express').RequestHandler} */
  const route = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next)

  // M-34: the pipeline's objectives, from the latest slate's build time and match count, the recent job records
  // and the model file. Cached for a minute: a health check must stay cheap.
  /** @type {{ at: number, value: ReturnType<typeof pipelineSlo> | null }} */
  let sloCache = { at: 0, value: null }
  const readSlo = async () => {
    if (sloCache.value && Date.now() - sloCache.at < sloCacheMs) return sloCache.value
    const dates = await store.listDates()
    const latest = dates[0] ? await store.getSlate(dates[0]) : null
    /** @type {import('./slo.mjs').JobRecord[] | null} */
    let jobs = null
    try {
      // S-10: the last success of each type (kept however many jobs follow), plus the recent
      // jobs for records written before those copies existed.
      const db = await getDb()
      const last = db.lastSuccessfulJob ? await Promise.all(['cron:settle', 'cron:backup'].map((t) => db.lastSuccessfulJob(t))) : []
      // The recent-jobs list only when a copy is missing (2026-12-17): it cost the health check,
      // called on every page load, 200 reads.
      jobs = last.length && last.every(Boolean) ? last : [...last.filter(Boolean), ...(await db.listJobs(200))]
    } catch { /* unknown */ }
    const value = pipelineSlo({ slateGeneratedAt: latest?.generatedAt ?? null, slateMatches: latest ? (latest.sports ?? []).reduce((/** @type {number} */ n, /** @type {{ matches?: unknown[] }} */ s) => n + (s.matches?.length ?? 0), 0) : null, jobs, model: await loadModel({ warn: () => {} }), backups: backupScheduled, now: Date.now() })
    sloCache = { at: Date.now(), value }
    return value
  }

  app.get('/api/health', route(async (_req, res) => {
    let redis = false
    try { redis = await withTimeout(store.ping(), healthTimeoutMs, 'redis ping timeout') } catch { /* down */ }
    let slo = null
    if (redis) try { slo = await withTimeout(readSlo(), healthTimeoutMs, 'slo timeout') } catch { /* reported as null */ }
    res.set('Cache-Control', 'no-store')
      .status(redis ? 200 : 503)
      .json({ status: redis ? 'ok' : 'degraded', redis, slo, time: new Date().toISOString() })
  }))

  app.get('/api/live', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ status: 'ok', time: new Date().toISOString() })
  })

  // Prometheus scrape. The token is compared by hash in constant time.
  if (metricsToken) {
    const want = createHash('sha256').update(metricsToken).digest()
    app.get('/api/metrics', route(async (req, res) => {
      const got = /^Bearer (.+)$/.exec(req.get('authorization') ?? '')?.[1] ?? ''
      if (!timingSafeEqual(createHash('sha256').update(got).digest(), want)) {
        return res.status(401).set('WWW-Authenticate', 'Bearer').json({ error: 'unauthenticated' })
      }
      /** @type {import('./metrics.mjs').Gauge[]} */
      const gauges = []
      try {
        const { slates } = await loadRetained()
        const newest = slates.map((s) => Date.parse(s.generatedAt ?? '')).filter(Number.isFinite).sort((a, b) => b - a)[0]
        gauges.push(['bp_slate_age_seconds', 'Seconds since the newest retained slate was generated.', newest ? (Date.now() - newest) / 1000 : null])
        gauges.push(['bp_slates_retained', 'Slates in the retained window.', slates.length])
        gauges.push(['bp_store_up', '1 when the slate store answered this scrape.', 1])
      } catch {
        gauges.push(['bp_store_up', '1 when the slate store answered this scrape.', 0])
      }
      const auto = autoUpdater?.status?.()
      if (auto) {
        const tick = auto.lastTick
        const failed = tick && (tick.reason === 'error' || (tick.ran && tick.exitCode !== 0))
        gauges.push(['bp_auto_update_enabled', '1 when the automatic fetch/settle schedule is on.', auto.enabled ? 1 : 0])
        gauges.push(['bp_auto_update_last_failed', '1 when the last automatic update failed.', tick ? (failed ? 1 : 0) : null])
        gauges.push(['bp_auto_update_last_tick_timestamp_seconds', 'When the automatic update last ran (Unix time).', tick ? Date.parse(tick.at) / 1000 : null])
      }
      res.set('Cache-Control', 'no-store').type('text/plain; version=0.0.4').send(metrics.render(gauges))
    }))
  }

  const publicSlate = async (/** @type {string} */ date) => {
    const slate = normalizeSlate(await store.getSlate(date))
    return slate && withoutStatedChances(slate)
  }

  app.get('/api/dates', route(async (_req, res) => {
    const index = await datesIndex()
    res.set(PUBLIC_CACHE).json(index)
  }))

  app.get('/api/slate', route(async (req, res) => {
    const date = await resolveDate(req, res)
    if (!date) return
    // S-14: ?tickets=count drops the tickets and says how many were built. The app loads the
    // next days' slates for their matches and ticket counts only; tomorrow's tickets were
    // 330 kB of the 465 kB it downloaded and parsed on every visit.
    const ticketCount = req.query.tickets === 'count'
    if (req.query.tickets !== undefined && !ticketCount) return res.status(400).json({ error: 'invalid_tickets', message: 'tickets must be "count" or absent' })
    // ?legs=packed: each ticket leg's match details sent once (shared/legPack.mjs). Opt-in, so a
    // tab still running the previous bundle keeps getting the legs it can read.
    const packed = req.query.legs === 'packed'
    if (req.query.legs !== undefined && !packed) return res.status(400).json({ error: 'invalid_legs', message: 'legs must be "packed" or absent' })
    // The mixed batches are over half of a day's bytes and one view shows them (iteration 194). ?mixed=apart leaves them
    // out and says how many there are; ?mixed=only sends just them. Opt-in, for tabs on the previous bundle.
    const { mixed } = req.query
    if (mixed !== undefined && mixed !== 'apart' && mixed !== 'only') return res.status(400).json({ error: 'invalid_mixed', message: 'mixed must be "apart", "only" or absent' })
    const slate = await cached(`slate:${date}`, () => publicSlate(date))
    // The app asks for each coming day on every load. One with nothing saved yet is no error:
    // a 404 put an error in every visitor's console and failed the daily smoke run (2026-12-25).
    if (!slate && ticketCount) {
      const today = /** @type {string} */ (localDate(new Date(), slateZone()))
      if (date > today && date < addDays(today, MIXED_DAYS)) {
        return res.set(PUBLIC_CACHE).json({ slateDate: date, sports: [], totals: { sports: 0, matches: 0, tips: 0 }, accumulators: [], ticketCount: 0 })
      }
    }
    if (!slate) return res.status(404).json({ error: 'not_found', date })
    // 1.29 MB of JSON on live data: serialised and compressed once per cache period (B-37).
    const body = ticketCount
      ? await cached(`slate-body-count:${date}`, () => jsonBody({ ...slate, accumulators: [], mixed: undefined, combos: undefined, ticketCount: (slate.accumulators || []).filter((/** @type {{ status?: string }} */ a) => a.status === 'built').length }))
      : await cached(`slate-body${packed ? '-packed' : ''}${mixed ? `-${mixed}` : ''}:${date}`, () => {
        const part = mixed === 'only' ? { slateDate: slate.slateDate, generatedAt: slate.generatedAt, mixed: slate.mixed ?? { batches: [] } }
          : mixed === 'apart' ? { ...slate, mixed: undefined, mixedBatches: slate.mixed?.batches?.length ?? 0 } : slate
        return jsonBody(packed ? packLegs(part) : part)
      })
    sendBody(req, res.set(PUBLIC_CACHE), body)
  }))

  app.get('/api/sports', route(async (req, res) => {
    const date = await resolveDate(req, res)
    if (!date) return
    const slate = await cached(`slate:${date}`, () => publicSlate(date))
    if (!slate) return res.status(404).json({ error: 'not_found', date })
    res.set(PUBLIC_CACHE)
      .json(slate.sports.map((/** @type {{ key: string, name?: string, icon?: string, count?: number }} */ s) => ({ key: s.key, name: s.name, icon: s.icon, count: s.count })))
  }))

  app.get('/api/stats', route(async (req, res) => {
    const days = req.query.days === undefined ? RETAIN_DAYS : Number(req.query.days)
    if (!STATS_PERIODS.includes(days)) return res.status(400).json({ error: 'invalid_days', message: `days must be one of ${STATS_PERIODS.join(', ')}` })
    res.set(PUBLIC_CACHE).json(await statsFor(days))
  }))

  // Every graded prediction with each source's latest ones, built once per cache period.
  const loadLedger = () => cached('backtest:ledger', async () => {
    const { dates, slates } = await loadRetained()
    const live = trackRecordLedger(slates)
    const windowFrom = dates.length ? [...dates].sort()[0] : null
    /** @type {'ok' | 'none' | 'unavailable'} */
    let archive = 'none'
    /** @type {Array<{ date: string, rows: unknown[] }>} */
    let archived = []
    if (store.getLedgerArchive) {
      try {
        archived = await store.getLedgerArchive(windowFrom ? { before: windowFrom } : {})
        archive = 'ok'
      } catch (e) {
        archive = 'unavailable'
        log('warn', 'ledger_archive_failed', { error: e instanceof Error ? e.message : String(e) })
      }
    }
    const merged = withArchive(archived, live, windowFrom)
    if (merged.dropped) log('warn', 'ledger_archive_rows_dropped', { dropped: merged.dropped })
    return { rows: merged.rows, recent: recentPicks(slates), history: { archive, archivedDays: merged.archivedDays, windowFrom } }
  })

  // The backtesting dashboard (Phase 3): every graded prediction over the retained history and
  // the archived days before it (written at settlement), filtered by sport, league, market,
  // source and slate dates, with hit rate and flat-stake yield (scripts/lib/track-record.mjs).
  // The ledger is built once per cache period; each filter combination is a cheap pass over it,
  // cached in the same bounded map. An unreadable archive leaves the retained window alone.
  app.get('/api/backtest', route(async (req, res) => {
    const q = parseBacktestQuery(req.query)
    if (q.error) return res.status(400).json({ error: q.error, message: q.message })
    const filters = /** @type {import('../scripts/lib/track-record.mjs').BacktestFilters} */ (q.filters)
    const key = `backtest:${JSON.stringify(Object.entries(filters).sort())}`
    const body = await cached(key, async () => {
      const { rows, history } = await loadLedger()
      return jsonBody({ updatedAt: new Date().toISOString(), windowDays: RETAIN_DAYS, history, ...backtestReport(rows, filters) })
    })
    sendBody(req, res.set(PUBLIC_CACHE), body)
  }))

  // One source's public record (iteration 131): the backtest report over its own picks, and its
  // latest graded picks with when each was first seen.
  const RECORD_SOURCES = new Set([...SOURCES.flatMap((x) => x.tipSources), 'model'])
  app.get('/api/source-record', route(async (req, res) => {
    const source = req.query.source
    if (typeof source !== 'string' || !RECORD_SOURCES.has(source)) return res.status(404).json({ error: 'not_found', message: 'source must be the id of a source that gives picks' })
    const body = await cached(`source-record:${source}`, async () => {
      const { rows, recent, history } = await loadLedger()
      return jsonBody({ updatedAt: new Date().toISOString(), source, windowDays: RETAIN_DAYS, history, ...sourceReport(rows, source), recent: recent.get(source) ?? [] })
    })
    sendBody(req, res.set(PUBLIC_CACHE), body)
  }))

  // The fingerprints of what was posted (iteration 195, scripts/lib/posted-record.mjs): the retained days', or
  // the one asked for, which may be older than its file.
  /** @param {unknown} v @returns {v is string} */
  const isFingerprint = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v)
  app.get('/api/posted', route(async (req, res) => {
    const { fingerprint: wanted } = req.query
    if (wanted !== undefined && !isFingerprint(wanted)) return res.status(400).json({ error: 'invalid_fingerprint', message: 'fingerprint must be 64 characters, 0-9 and a-f' })
    const shown = (/** @type {import('../scripts/lib/posted-record.mjs').PostedEntry[]} */ list) => list.map(({ content: _, ...e }) => e)
    if (isFingerprint(wanted)) {
      const entry = await store.getPosted?.(wanted)
      return res.set(PUBLIC_CACHE).json({ entries: shown(entry ? [entry] : []) })
    }
    const entries = await cached('posted', async () => {
      const from = addDays(/** @type {string} */ (localDate(new Date(), slateZone())), 1 - RETAIN_DAYS)
      return shown(((await store.listPosted?.(from)) ?? []).filter((e) => e.date >= from).reverse())
    })
    res.set(PUBLIC_CACHE).json({ entries })
  }))
  app.get('/api/posted-file', route(async (req, res) => {
    const { fingerprint: wanted } = req.query
    if (!isFingerprint(wanted)) return res.status(400).json({ error: 'invalid_fingerprint', message: 'fingerprint must be 64 characters, 0-9 and a-f' })
    const entry = await store.getPosted?.(wanted)
    const text = entry && store.getPostedFile ? await store.getPostedFile(entry.hash) : null
    if (!entry || text == null) return res.status(404).json({ error: 'not_found', message: `No file with this fingerprint. Files are kept for ${RETAIN_DAYS} days.` })
    const name = ['betpredict', entry.date, entry.kind, entry.batch, entry.version > 1 ? `v${entry.version}` : null].filter((x) => x != null).join('-')
    res.set(PUBLIC_CACHE).set('Content-Disposition', `attachment; filename="${name}.json"`).type('application/json; charset=utf-8').send(text)
  }))

  const HISTORY_STATUS = new Set(['won', 'lost', 'void', 'pending'])
  app.get('/api/accumulators/history', route(async (req, res) => {
    const status = req.query.status
    if (status !== undefined && (typeof status !== 'string' || !HISTORY_STATUS.has(status))) return res.status(400).json({ error: 'invalid_status', message: 'status must be won, lost, void or pending' })
    // kind=mixed: the mixed batches' tickets, without legs; with date and batch, that batch's with legs.
    const { kind = 'daily', date, batch } = req.query
    if (kind !== 'daily' && kind !== 'mixed' && kind !== 'combos') return res.status(400).json({ error: 'invalid_kind', message: 'kind must be daily, mixed or combos' })
    const n = batch === undefined ? undefined : Number(batch)
    const oneBatch = date !== undefined || batch !== undefined
    if (oneBatch && !(kind === 'mixed' && typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= MAX_BATCHES)) {
      return res.status(400).json({ error: 'invalid_batch', message: `one mixed batch needs kind=mixed, date as YYYY-MM-DD and batch from 1 to ${MAX_BATCHES}` })
    }
    const wanted = /** @type {string | undefined} */ (status)
    const body = await cached(`history:${kind}:${wanted ?? 'all'}${oneBatch ? `:${date}:${n}` : ''}`, async () =>
      jsonBody(accumulatorHistory((await loadRetained()).slates, { status: wanted, kind, ...(oneBatch ? { date: /** @type {string} */ (date), batch: n } : {}) })))
    sendBody(req, res.set(PUBLIC_CACHE), body)
  }))

  // The signed-in user's saved accumulators (server/accumulators.mjs), graded from the
  // retained slates.
  const loadSlates = async () => new Map((await loadRetained()).slates.map((s) => [s.slateDate, s]))
  const idempotent = idempotency({ store: idempotencyStore, log })
  app.use('/api/accumulators', accumulatorsRouter({ getDb, requireUser: auth.requireUser, loadSlates, idempotent }))
  app.use('/api/calls', callsRouter({ getDb, requireUser: auth.requireUser, loadSlates, log }))
  app.use('/api/push', pushRouter({ getDb, requireUser: auth.requireUser, enabled: pushNotices }))
  app.use('/api/conversations', conversationsRouter({ getDb, requireUser: auth.requireUser, idempotent }))

  // Assistant settings an admin can change (ADM-07), read per request (cached briefly).
  // Without the database the server's own configuration applies.
  /** @type {() => Promise<Partial<import('../scripts/lib/db.mjs').Settings>>} */
  const aiSettings = () => cached('ai-settings', async () => {
    try {
      return await (await getDb()).getSettings()
    } catch (e) {
      log('warn', 'settings_unavailable', { error: /** @type {Error} */ (e).message })
      return {}
    }
  })
  const aiState = async () => {
    const s = await aiSettings()
    return {
      enabled: s['assistant.enabled'] !== false,
      model: s['assistant.model'] || assistant.model,
      ratePerMin: s['assistant.ratePerMin'] ?? assistantRatePerMin,
      maxToolRounds: s['assistant.maxToolRounds'] ?? undefined,
    }
  }

  // The free model's daily allowance (shared by every user): once a question meets the limit,
  // the status says so until midnight UTC, so the panel says it before a question is typed,
  // and later questions are answered at once instead of each reaching the model (2026-12-14).
  const QUOTA_KEY = 'assistant-quota'
  const quotaUntil = async () => {
    try {
      const q = await (await getDb()).cacheGet(QUOTA_KEY)
      return q?.until && Date.parse(q.until) > Date.now() ? q.until : null
    } catch { return null }
  }
  const noteQuota = async () => {
    const now = new Date()
    const until = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
    try {
      await (await getDb()).cacheSet(QUOTA_KEY, { until: until.toISOString() }, Math.max(60, Math.ceil((until.getTime() - now.getTime()) / 1000)))
    } catch (e) { log('warn', 'assistant_quota_not_recorded', { error: /** @type {Error} */ (e).message }) }
  }

  app.get('/api/assistant', route(async (_req, res) => {
    const ai = await aiState()
    const on = assistant.configured && ai.enabled
    const until = on ? await quotaUntil() : null
    res.set('Cache-Control', 'no-store').json({ configured: on, model: on ? ai.model : null, ...(until ? { quotaUntil: until } : {}) })
  }))

  // Browser crash reports (server/client-errors.mjs): one `client_error` log line each, 10 a
  // minute per client, 16 kB at most. Open to everyone, a break included: it serves no data.
  const clientErrorLimit = rateLimit({
    windowMs: 60_000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false, ...sharedStore('client-errors'),
    handler: (_req, res) => res.status(429).json({ error: 'rate_limited', message: 'Too many error reports.' }),
  })
  app.post('/api/client-errors', clientErrorLimit, express.json({ limit: '16kb' }), (req, res) => {
    const checked = checkClientError(req.body)
    if ('error' in checked) return res.status(400).json({ error: 'invalid_request', message: checked.error })
    metrics.clientError(checked.report.kind)
    log(checked.report.kind === 'chunk' ? 'warn' : 'error', 'client_error', { ...checked.report, requestId: req.id, ...(req.user ? { userId: req.user.id } : {}) })
    res.status(204).end()
  })

  // Model calls are slow and metered: a tighter per-IP limit and a small JSON body.
  const assistantLimit = rateLimit({
    windowMs: 60_000, limit: async () => (await aiState()).ratePerMin, standardHeaders: 'draft-7', legacyHeaders: false, ...sharedStore('assistant'),
    handler: (_req, res) => res.status(429).json({ error: 'rate_limited', message: 'Too many questions. Wait a minute and try again.' }),
  })
  // Closing the panel ends the answer (iteration 93). The stop may reach another instance than
  // the one answering, and Vercel does not report a closed connection to a function unless every
  // route of it may be killed that way (the cron runs included), so it is a flag in the database,
  // read after each model call. The id is the browser's random one: only it can stop its question.
  const stopKey = (/** @type {string} */ askId) => `assistant-stop:${askId}`
  const stopLimit = rateLimit({
    windowMs: 60_000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false, ...sharedStore('assistant-stop'),
    handler: (_req, res) => res.status(429).json({ error: 'rate_limited', message: 'Too many requests.' }),
  })
  app.post('/api/assistant/stop', stopLimit, express.json({ limit: '1kb' }), route(async (req, res) => {
    const askId = req.body?.askId
    if (!isAskId(askId)) return res.status(400).json({ error: 'invalid_request', message: 'askId must be a UUID' })
    await (await getDb()).cacheSet(stopKey(askId), true, STOP_TTL_SECONDS)
    res.status(204).end()
  }))
  app.post('/api/assistant', assistantLimit, express.json({ limit: '64kb' }), route(async (req, res) => {
    res.set('Cache-Control', 'no-store')
    const checked = validateConversation(req.body?.messages)
    if (checked.error) return res.status(400).json({ error: 'invalid_request', message: checked.error })
    const sent = /** @type {import('./assistant.mjs').Turn[]} */ (checked.messages)
    const question = /** @type {import('./assistant.mjs').Turn} */ (sent.at(-1))
    const convId = req.body?.conversationId
    if (convId != null && (typeof convId !== 'string' || convId.length > 64)) return res.status(400).json({ error: 'invalid_request', message: 'conversationId must be a string' })
    const { date, error: dateError } = parseDateParam(req.body?.date ?? undefined)
    if (dateError) return res.status(400).json({ error: 'invalid_request', message: 'date must be YYYY-MM-DD' })
    const askId = req.body?.askId
    if (askId != null && !isAskId(askId)) return res.status(400).json({ error: 'invalid_request', message: 'askId must be a UUID' })
    const focusId = typeof req.body?.focusId === 'string' && req.body.focusId.length <= 200 ? req.body.focusId : undefined
    if (!assistant.configured) return res.status(503).json({ error: 'assistant_not_configured' })
    const ai = await aiState()
    if (!ai.enabled) return res.status(503).json({ error: 'assistant_disabled' })
    if (await quotaUntil()) return res.status(429).json({ error: 'assistant_quota' })

    // Signed in: continue a stored conversation, whose stored messages (not the client's
    // copy) are the context, or start one when the answer arrives. Signed out: the
    // client's messages, as before; nothing is stored.
    let conv = null
    if (convId != null) {
      if (!req.user) return res.status(401).json({ error: 'unauthenticated' })
      conv = await (await getDb()).getConversation(req.user.id, convId)
      if (!conv) return res.status(404).json({ error: 'conversation_not_found' })
    }
    const messages = conv ? contextMessages(conv.messages, question) : sent
    /** Store the question and answer (and the slip as it now stands). Never fails the reply. */
    const persist = async (/** @type {{ reply: string, slip?: unknown }} */ out) => {
      if (!req.user) return null
      try {
        const db = await getDb()
        const c = conv ?? await db.createConversation(req.user.id, { title: titleFrom(question.content) })
        await db.appendMessages(req.user.id, c.id, [question, { role: 'assistant', content: out.reply }], { slip: out.slip ?? req.body?.slip ?? null })
        return c.id
      } catch (e) {
        log('error', 'conversation_not_saved', { error: /** @type {Error} */ (e).message })
        return conv?.id ?? null
      }
    }

    const { dates, slates } = await loadRetained()
    const ahead = await loadAhead(dates[0])
    const day = date ?? dates[0]
    const slate = day ? [...slates, ...ahead].find((s) => s.slateDate === day) ?? null : null
    // A closed connection (where the host reports it) or the stop flag ends the reply, as does
    // the longest the app itself waits for one.
    const gone = new AbortController()
    if (res.destroyed) gone.abort()
    res.on('close', () => gone.abort())
    const checkStop = async () => {
      if (!askId) return
      try {
        if (await (await getDb()).cacheGet(stopKey(askId))) gone.abort()
      } catch { /* the reply goes on; its time limit still holds */ }
    }
    const args = {
      signal: AbortSignal.any([gone.signal, AbortSignal.timeout(REPLY_TIMEOUT_MS)]), checkStop,
      messages, slate, stats: await statsFor(RETAIN_DAYS), focusId, slip: req.body?.slip, retained: { dates, slates, ahead }, user: req.user ?? null, getDb,
      options: { model: ai.model, maxToolRounds: ai.maxToolRounds },
    }

    // Accept: text/event-stream (or ?stream=1, for clients that cannot set Accept) →
    // Server-Sent Events: "delta" { round, text } as the model writes, a "step"
    // { tool, ok } per tool the assistant runs, then "done" with the same body as the
    // JSON reply, or "error" with { error }.
    if (req.query.stream === '1' || String(req.get('accept') ?? '').includes('text/event-stream')) {
      res.status(200).set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' })
      res.flushHeaders()
      const send = (/** @type {string} */ event, /** @type {unknown} */ data) => { if (!res.writableEnded && !res.destroyed) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`) }
      try {
        const out = await assistant.reply({ ...args, onStep: (step) => send('step', step), onText: (delta) => send('delta', delta) })
        send('done', { ...out, slateDate: slate?.slateDate ?? null, conversationId: await persist(out) })
      } catch (e) {
        if (!(e instanceof AssistantError)) log('error', 'request_failed', { path: req.path, error: /** @type {Error} */ (e).message })
        if (e instanceof AssistantError && e.code === 'assistant_quota') await noteQuota()
        send('error', { error: e instanceof AssistantError ? e.code : 'assistant_unavailable' })
      }
      return res.end()
    }

    try {
      const out = await assistant.reply(args)
      res.json({ ...out, slateDate: slate?.slateDate ?? null, conversationId: await persist(out) })
    } catch (e) {
      if (!(e instanceof AssistantError)) throw e
      if (e.code === 'assistant_quota') await noteQuota()
      res.status(e.status).json({ error: e.code })
    }
  }))

  // Iteration 84: the admin refresh takes the same lock as the automatic updater and the cron
  // routes (REFRESH_LOCK_TTL_MS outlasts a fetch and a settle; the lock is released when the run ends).
  const { acquireLock, releaseLock } = store
  const refreshLock = acquireLock && releaseLock
    ? { acquire: (/** @type {string} */ owner) => acquireLock('refresh', owner, REFRESH_LOCK_TTL_MS), release: (/** @type {string} */ owner) => releaseLock('refresh', owner) }
    : null
  app.use('/api/admin', adminRouter({ getDb, requireAdmin: auth.requireAdmin, loadRetained, readSlo: () => readSlo(), refresher, autoUpdater, refreshLimitPerWindow, log, sharedStore, onSettingsChanged: () => cache.delete('ai-settings'), idempotent, lock: refreshLock }))

  // B-44: on Vercel a missing /assets file (an old bundle name after a deploy) is rewritten
  // here (rewrites apply only when no file exists). The /assets header rule would mark the 404
  // immutable for a year; a function's Cache-Control takes priority (vercel.com/docs/caching/cache-control-headers).
  app.all('/api/missing-asset', (_req, res) => res.status(404).set('Cache-Control', 'no-store').type('text/plain').send('Not found'))

  app.use('/api', (_req, res) => res.status(404).json({ error: 'not_found' }))

  if (distDir && existsSync(distDir)) {
    // The day's snapshots are closed during a break too (iteration 202). The path is read as express.static reads it:
    // it decodes and tidies, so /%64ata/... and //data/... name the same files. These files are for when the database
    // is down, so an account that cannot be read is not an error here: the browser's own mark still counts.
    app.use((req, res, next) => {
      let path = req.path
      try { path = posix.normalize(decodeURIComponent(path)) } catch { /* express.static refuses it */ }
      if (!/^\/+data(\/|$)/i.test(path)) return next()
      const marked = deviceExclusion(req.headers.cookie)
      if (marked) return refuseBreak(res, marked)
      auth.attachUser(req, res, () => {
        const until = activeExclusion(req.user)
        if (until) refuseBreak(res, until)
        else next()
      })
    })
    // Vite names built files by content hash, so /assets can be cached for good;
    // other files for an hour; index.html is revalidated so a deploy shows at once.
    app.use('/assets', express.static(join(distDir, 'assets'), { maxAge: '1y', immutable: true, index: false }))
    // A missing asset (an old bundle name after a deploy) is a 404, never index.html.
    app.use('/assets', (_req, res) => res.status(404).set('Cache-Control', 'no-store').type('text/plain').send('Not found'))
    // Snapshots change through the day: revalidated on every load (ETag), never cached blind.
    if (dataDir && existsSync(dataDir)) app.use('/data', express.static(dataDir, { maxAge: 0, index: false, setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }))
    app.use('/data', express.static(join(distDir, 'data'), { maxAge: 0, index: false, setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }))
    app.use('/data', (_req, res) => res.status(404).type('text/plain').send('Not found'))
    app.use(express.static(distDir, { maxAge: '1h', index: false }))
    // SPA fallback for non-API GETs (Express 5 dropped the bare '*' route).
    app.use((req, res, next) => {
      if ((req.method === 'GET' || req.method === 'HEAD') && !req.path.startsWith('/api')) {
        res.set('Cache-Control', 'no-cache')
        // A page is 200; any other path gets the same shell with 404, as on Vercel (404.html).
        if (!PAGE_PATHS.includes(req.path)) res.status(404)
        return res.sendFile(join(distDir, 'index.html'))
      }
      next()
    })
  }

  // Central error handler: log the detail, return a stable shape.
  app.use(/** @type {import('express').ErrorRequestHandler} */ ((err, req, res, _next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_request', message: 'body must be valid JSON' })
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'payload_too_large' })
    log('error', 'request_failed', { path: req.path, error: err.message, requestId: req.id })
    // V-17: the database being out of reach is temporary, not a bug: 503 tells clients to retry.
    if (storeUnavailable(err)) return res.set({ 'Retry-After': '30', 'Cache-Control': 'no-store' }).status(503).json({ error: 'service_unavailable', message: 'BetPredict cannot reach its database just now. Try again in a minute.', requestId: req.id })
    res.status(500).json({ error: 'internal_error', requestId: req.id })
  }))

  app.locals.clearCache = () => cache.clear()
  app.locals.cacheSize = () => cache.size
  return app
}
