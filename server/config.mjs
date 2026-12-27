/**
 * API server configuration from the environment, checked once at startup.
 *
 * Before this, a typo such as PORT=30O1 or RATE_LIMIT_PER_MIN=abc was silently replaced by
 * the default (`Number(x) || default`), so the server ran with settings nobody chose. Now
 * every bad value is reported together and the process refuses to start (server/index.mjs).
 * Unset values still take the documented defaults (README, "Deploying to production").
 *
 * Returns { config, errors, warnings }: `errors` stop startup, `warnings` are logged.
 */
import { isIP } from 'node:net'
import { LEVELS } from '../shared/logger.mjs'

/** AUTO_UPDATE_MINUTES when unset: the automatic fetch/settle runs hourly (server/auto-update.mjs). */
export const DEFAULT_MINUTES = 60

/**
 * Express's `trust proxy` from the TRUST_PROXY setting. Off by default: trusting
 * X-Forwarded-For without a proxy in front lets any client pick its own IP and
 * so dodge the rate limits. Behind N proxies use N (usually 1); 'loopback' or a
 * comma-separated list of addresses/CIDRs are also accepted.
 * @param {unknown} value
 * @returns {boolean | number | string[]}
 */
export function parseTrustProxy(value) {
  const v = String(value ?? '').trim().toLowerCase()
  if (!v || v === 'false' || v === '0' || v === 'off' || v === 'no') return false
  if (v === 'true') return 1 // a single proxy hop, never "trust every hop"
  if (/^\d+$/.test(v)) return Math.min(Number(v), 10)
  return v.split(',').map((s) => s.trim()).filter(Boolean)
}

const set = (/** @type {unknown} */ v) => v != null && String(v).trim() !== ''
const PROXY_NAMES = new Set(['loopback', 'linklocal', 'uniquelocal'])

/**
 * A trust-proxy entry Express (proxy-addr) accepts: a name, an IP, or an IP/prefix.
 * @param {string} s
 */
function validProxyEntry(s) {
  if (PROXY_NAMES.has(s)) return true
  const [ip = '', bits, extra] = s.split('/')
  const kind = isIP(ip)
  if (!kind || extra !== undefined) return false
  if (bits === undefined) return true
  const n = Number(bits)
  return /^\d+$/.test(bits) && n <= (kind === 4 ? 32 : 128)
}

/**
 * An origin as browsers send it: scheme, host and optional port, nothing else.
 * @param {string} s
 */
function validOrigin(s) {
  try {
    const u = new URL(s)
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.origin === s
  } catch { return false }
}

/**
 * A host on a private network: loopback, RFC 1918 / unique-local addresses, or a single-label
 * name such as a Docker Compose service ("redis"). Dotted names may be public.
 * @param {string} host
 */
export function privateHost(host) {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase()
  if (h === 'localhost' || h === '::1' || /^f[cd][0-9a-f]{2}:/.test(h)) return true
  if (isIP(h) === 4) {
    const [a = -1, b = -1] = h.split('.').map(Number)
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
  }
  return !isIP(h) && !h.includes('.')
}

/** @param {string} tz */
function validZone(tz) {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true } catch { return false }
}

/** @param {Record<string, string | undefined>} [env] */
export function loadServerConfig(env = process.env) {
  /** @type {string[]} */
  const errors = []
  /** @type {string[]} */
  const warnings = []
  const production = env.NODE_ENV === 'production'

  /** A whole number in [min, max], or the default when unset. */
  // Each value is passed in as a property read (not looked up by name) so tests/scripts/docs.test.mjs
  // sees every setting read here and checks it is documented.
  /** @param {string} name @param {unknown} value @param {number} def @param {number} min @param {number} [max] */
  const int = (name, value, def, min, max = Number.MAX_SAFE_INTEGER) => {
    if (!set(value)) return def
    const raw = String(value).trim()
    const n = Number(raw)
    if (!/^\d+$/.test(raw) || n < min || n > max) {
      errors.push(`${name} must be a whole number from ${min} to ${max} (got "${value}")`)
      return def
    }
    return n
  }

  const port = int('PORT', env.PORT, 3001, 1, 65535)
  const rateLimitPerMin = int('RATE_LIMIT_PER_MIN', env.RATE_LIMIT_PER_MIN, 120, 1)
  const burstLimit = int('BOT_BURST_LIMIT', env.BOT_BURST_LIMIT, 40, 5, 10_000)
  let botGuardMode = /** @type {'block' | 'log' | 'off'} */ ('block')
  if (set(env.BOT_GUARD)) {
    const v = String(env.BOT_GUARD).trim().toLowerCase()
    if (v === 'block' || v === 'log' || v === 'off') botGuardMode = v
    else errors.push(`BOT_GUARD must be block, log or off (got "${env.BOT_GUARD}")`)
  }
  if (production && botGuardMode === 'off') warnings.push('BOT_GUARD=off: the public prediction API is open to scrapers beyond the per-minute rate limit')
  const assistantRatePerMin = int('ASSISTANT_RATE_PER_MIN', env.ASSISTANT_RATE_PER_MIN, 10, 1)
  const autoUpdateMinutes = int('AUTO_UPDATE_MINUTES', env.AUTO_UPDATE_MINUTES, DEFAULT_MINUTES, 0)

  const redisUrl = set(env.REDIS_URL) ? String(env.REDIS_URL).trim() : 'redis://127.0.0.1:6379'
  // V-17: the localhost default only works with Redis on the same machine. On Vercel (which
  // sets VERCEL=1) that can never be true, so say so instead of failing every request later.
  if (!set(env.REDIS_URL)) {
    const missing = 'REDIS_URL is not set: the default redis://127.0.0.1:6379 only reaches a Redis on this machine'
    if (set(env.VERCEL)) errors.push(`${missing}, which never exists on Vercel (connect the Redis integration)`)
    else if (production) warnings.push(missing)
  }
  try {
    const u = new URL(redisUrl)
    if (u.protocol !== 'redis:' && u.protocol !== 'rediss:') throw new Error('scheme')
    if (production && u.protocol === 'redis:' && !privateHost(u.hostname)) {
      warnings.push('REDIS_URL uses plain redis:// to a public host; use rediss:// (TLS) unless the network is private')
    }
  } catch {
    errors.push('REDIS_URL must be a redis:// or rediss:// URL')
  }

  const trustProxy = parseTrustProxy(env.TRUST_PROXY)
  if (Array.isArray(trustProxy)) {
    const bad = trustProxy.filter((s) => !validProxyEntry(s))
    if (bad.length) errors.push(`TRUST_PROXY: not a hop count, address, CIDR or loopback/linklocal/uniquelocal: ${bad.join(', ')}`)
  }

  // CORS (B-17). The site and the API share one origin, so no cross-origin reader is needed
  // unless one is named. Development keeps "*" for tools; production defaults to none.
  /** @type {boolean | string | string[]} */
  let corsOrigin
  if (!set(env.CORS_ORIGIN)) {
    corsOrigin = production ? false : '*'
  } else if (String(env.CORS_ORIGIN).trim() === '*') {
    corsOrigin = '*'
    if (production) warnings.push('CORS_ORIGIN=* lets any site read the public API (GET only, no cookies); name the origins instead')
  } else {
    const origins = String(env.CORS_ORIGIN).split(',').map((s) => s.trim()).filter(Boolean)
    corsOrigin = origins
    const bad = origins.filter((s) => !validOrigin(s))
    if (bad.length) errors.push(`CORS_ORIGIN entries must be origins like https://example.com (no path or trailing slash): ${bad.join(', ')}`)
  }

  if (set(env.APP_URL)) {
    try { new URL(String(env.APP_URL)) } catch { errors.push('APP_URL must be an absolute URL') }
  }
  // Push services want an address to reach the sender at: the site's own, when it is a public one.
  const siteUrl = set(env.APP_URL) && /^https:\/\/[^/]+\.[^/]+/.test(String(env.APP_URL)) ? String(env.APP_URL).trim() : null
  // Notices to phones (iteration 151): on, but each person has to ask for them; 0 stops all of them.
  let pushNotices = true
  if (set(env.PUSH_NOTICES)) {
    const v = String(env.PUSH_NOTICES).trim()
    if (v === '0') pushNotices = false
    else if (v !== '1') errors.push('PUSH_NOTICES must be 1 or 0 (unset means 1)')
  }
  if (set(env.SLATE_TZ) && !validZone(String(env.SLATE_TZ))) {
    errors.push(`SLATE_TZ must be an IANA time zone such as Africa/Johannesburg (got "${env.SLATE_TZ}")`)
  }

  // GET /api/metrics exists only with a token; a short one is guessable.
  const metricsToken = set(env.METRICS_TOKEN) ? String(env.METRICS_TOKEN) : null
  if (metricsToken && metricsToken.length < 24) errors.push('METRICS_TOKEN must be at least 24 characters (e.g. openssl rand -hex 24)')
  // Encrypts second-factor secrets (B-31-b-1): 32 bytes, as 64 hex digits or base64.
  let mfaKey = null
  if (set(env.MFA_KEY)) {
    const raw = String(env.MFA_KEY).trim()
    const key = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : /^[A-Za-z0-9+/_-]+={0,2}$/.test(raw) ? Buffer.from(raw, 'base64') : null
    if (key?.length === 32) mfaKey = key
    else errors.push('MFA_KEY must be 32 bytes as 64 hex digits or base64 (e.g. openssl rand -base64 32)')
  } else {
    warnings.push('MFA_KEY is not set: two-step sign-in cannot be turned on')
  }

  // Two-step sign-in required for administrators (owner, 2026-12-12): off by default and to be
  // switched on once the app is fully developed. On, an admin without it gets 403 from
  // /api/admin/* until they turn it on; that needs MFA_KEY, or no admin could ever get back in.
  let adminRequireMfa = false
  if (set(env.ADMIN_REQUIRE_MFA)) {
    const v = String(env.ADMIN_REQUIRE_MFA).trim()
    if (v === '1') adminRequireMfa = true
    else if (v !== '0') errors.push('ADMIN_REQUIRE_MFA must be 1 or 0 (unset means 0)')
  }
  if (adminRequireMfa && !mfaKey) errors.push('ADMIN_REQUIRE_MFA=1 needs MFA_KEY: without it no administrator could turn two-step sign-in on')

  // Bearer token for the scheduled endpoints /api/cron/* (V-4). Vercel sends it as given, so
  // whitespace would never match; its docs ask for at least 16 characters (docs/vercel/FACTS.md).
  // The structured logger (shared/logger.mjs) reads these itself; a typo would silently log at
  // the default level, so it is caught here like any other setting.
  if (set(env.LOG_LEVEL) && !/** @type {readonly string[]} */ (LEVELS).includes(String(env.LOG_LEVEL).trim().toLowerCase())) {
    errors.push(`LOG_LEVEL must be one of ${LEVELS.join(', ')} (got "${env.LOG_LEVEL}")`)
  }
  if (set(env.LOG_FORMAT) && !['json', 'pretty'].includes(String(env.LOG_FORMAT).trim())) {
    errors.push(`LOG_FORMAT must be json or pretty (got "${env.LOG_FORMAT}")`)
  }

  const cronSecret = set(env.CRON_SECRET) ? String(env.CRON_SECRET) : null
  if (cronSecret && (cronSecret.length < 16 || /\s/.test(cronSecret))) {
    errors.push('CRON_SECRET must be at least 16 characters with no spaces or line breaks (e.g. openssl rand -hex 32)')
  }

  const secureCookie = production || env.SECURE_COOKIES === '1'
  if (!production && env.SECURE_COOKIES !== '1') {
    warnings.push('NODE_ENV is not production: session cookies are sent over plain HTTP (development only)')
  }
  if (!set(env.OPENROUTER_API_KEY)) warnings.push('OPENROUTER_API_KEY is not set: the assistant is off')

  return {
    config: { port, rateLimitPerMin, botGuardMode, burstLimit, assistantRatePerMin, autoUpdateMinutes, redisUrl, trustProxy, corsOrigin, secureCookie, production, metricsToken, mfaKey, adminRequireMfa, cronSecret, siteUrl, pushNotices },
    errors,
    warnings,
  }
}
