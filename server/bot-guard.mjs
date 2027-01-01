/**
 * Bot protection for the public prediction reads (ENTERPRISE_PROGRESS.md, Phase 3).
 *
 * The per-minute rate limit on /api lets a scraper take a whole month of slates, statistics and
 * backtests in a few bursts. Two checks sit in front of the public prediction reads
 * (`PROTECTED_PATHS`), on top of that limit:
 *
 *   1. Client shape. A request with no User-Agent, or one from an HTTP automation library
 *      (python-requests, Scrapy, Go's net/http, curl, wget, axios…), is refused with 403
 *      `automated_client`. Browsers (headless ones included, so Playwright keeps working) pass;
 *      so do search-engine crawlers, which never call these JSON routes anyway.
 *   2. Bursts. At most `burstLimit` protected reads per client IP per 10 s (429 with
 *      RateLimit headers), counted in the shared rate-limit store when there is one. The app
 *      makes about six such reads when it opens; a scraper paging through dates makes dozens.
 *
 * `mode`: 'block' (default) refuses; 'log' only logs and counts what it would refuse (to measure
 * before enforcing); 'off' does neither. Health, liveness, metrics, cron, auth and every signed-in
 * route are never checked here: monitors and schedulers use curl on those.
 *
 * Every refusal is logged (`bot_refused`, without the IP) and counted in /api/metrics
 * (`bp_bot_refusals_total{reason}`).
 */
import { rateLimit } from 'express-rate-limit'

/** @typedef {'block' | 'log' | 'off'} BotGuardMode */
/** @typedef {'no_user_agent' | 'automation_library' | 'burst'} BotReason */
export const BOT_GUARD_MODES = /** @type {const} */ (['block', 'log', 'off'])
export const BOT_REASONS = /** @type {const} */ (['no_user_agent', 'automation_library', 'burst'])
export const BURST_WINDOW_MS = 10_000
export const DEFAULT_BURST_LIMIT = 40

/** The public prediction reads (paths under /api; query strings do not matter). */
export const PROTECTED_PATHS = new Set(['/api/slate', '/api/sports', '/api/dates', '/api/stats', '/api/backtest', '/api/source-record', '/api/posted', '/api/posted-file', '/api/accumulators/history'])

// HTTP client libraries and command-line tools, matched at the start of the User-Agent or as a
// product token. Kept to clients that announce themselves; anything posing as a browser passes
// here and meets the burst limit instead.
const AUTOMATION = /(^|[\s(;])(python-requests|python-urllib|python-httpx|httpx|aiohttp|scrapy|go-http-client|okhttp|java\/|apache-httpclient|libwww-perl|lwp::|wget|curl|node-fetch|axios|undici|got\b|guzzlehttp|ruby|php\/|colly|httpie|postmanruntime|insomnia|mechanize|phantomjs|zgrab|masscan|nikto|sqlmap)/i

/**
 * Why a request looks automated, or null.
 * @param {string | undefined} userAgent
 * @returns {Exclude<BotReason, 'burst'> | null}
 */
export function classifyClient(userAgent) {
  const ua = String(userAgent ?? '').trim()
  if (ua.length < 3) return 'no_user_agent'
  if (ua === 'node' || AUTOMATION.test(ua)) return 'automation_library'
  return null
}

const MESSAGES = {
  no_user_agent: 'Requests to the public prediction API must identify their client with a User-Agent header.',
  automation_library: 'Automated clients may not read the public prediction API. Use the BetPredict website.',
  burst: 'Too many prediction requests in a short time. Wait a few seconds and try again.',
}

/**
 * @typedef {{ method: string, path: string, get: (name: string) => string | undefined }} Req
 * @typedef {{ status: (code: number) => Res, set: (name: string, value: string) => Res, json: (body: unknown) => unknown }} Res
 * @typedef {(req: Req, res: Res, next: (err?: unknown) => void) => void} Middleware
 */

/**
 * A path as Express matches it: capitals and a slash at the end make no difference. Compared exactly,
 * `/api/slate/` and `/api/SLATE` answered with the slate and passed the guard (iteration 140).
 * @param {string} path
 */
const pathKey = (path) => path.toLowerCase().replace(/\/$/, '')

/**
 * @param {{
 *   mode?: BotGuardMode,
 *   burstLimit?: number,
 *   store?: import('express-rate-limit').Store,
 *   log?: import('../shared/logger.mjs').LogFn,
 *   onRefuse?: (reason: BotReason) => void,
 * }} [options]
 * @returns {Middleware[]}
 */
export function botGuard({ mode = 'block', burstLimit = DEFAULT_BURST_LIMIT, store, log = () => {}, onRefuse = () => {} } = {}) {
  if (mode === 'off') return []
  const enforce = mode === 'block'
  const isProtected = (/** @type {Req} */ req) => (req.method === 'GET' || req.method === 'HEAD') && PROTECTED_PATHS.has(pathKey(req.path))

  /** @param {Req} req @param {Res} res @param {BotReason} reason @returns {boolean} true when refused */
  const refuse = (req, res, reason) => {
    onRefuse(reason)
    log('warn', 'bot_refused', { reason, path: req.path, enforced: enforce, userAgent: String(req.get('User-Agent') ?? '').slice(0, 120) })
    if (!enforce) return false
    res.status(reason === 'burst' ? 429 : 403).json({ error: reason === 'burst' ? 'too_many_requests' : 'automated_client', reason, message: MESSAGES[reason] })
    return true
  }

  /** @type {Middleware} */
  const shape = (req, res, next) => {
    if (!isProtected(req)) return next()
    const reason = classifyClient(req.get('User-Agent'))
    if (reason && refuse(req, res, reason)) return
    next()
  }

  const burst = /** @type {Middleware} */ (/** @type {unknown} */ (rateLimit({
    windowMs: BURST_WINDOW_MS,
    limit: burstLimit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: (req) => !isProtected(/** @type {Req} */ (/** @type {unknown} */ (req))),
    // Runs only past the limit; in 'log' mode it records the burst and lets the request through.
    handler: (req, res, next) => {
      if (!refuse(/** @type {Req} */ (/** @type {unknown} */ (req)), /** @type {Res} */ (/** @type {unknown} */ (res)), 'burst')) next()
    },
    ...(store ? { store } : {}),
  })))

  return [shape, burst]
}
