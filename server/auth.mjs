// Authentication and authorisation (backlog B2; PROMPT.md §3 "Auth").
//
// - Passwords: Node crypto.scrypt (N 2^15, r 8, p 1, 16-byte salt, 64-byte key), stored as
//   "scrypt$N$r$p$salt$hash" (base64url), compared in constant time.
// - Sessions: an opaque 32-byte token in an HttpOnly, SameSite=Lax cookie (Secure in
//   production); only its SHA-256 lives in Redis, with a TTL (scripts/lib/db.mjs).
// - CSRF: every state-changing /api request must carry `X-Requested-With: BetPredict`.
//   A cross-site form or a simple fetch cannot set a custom header without a CORS
//   preflight, and the API's CORS policy allows only GET/HEAD/OPTIONS.
// - Roles: `user`, `admin`. Sign-up always creates `user`; admins come from
//   `npm run create-admin` only.
import { scrypt as scryptCb, randomBytes, timingSafeEqual, createHash, createHmac } from 'node:crypto'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import express from 'express'
import { rateLimit, ipKeyGenerator } from 'express-rate-limit'
import { DbError } from '../scripts/lib/db.mjs'
import { newSecret, checkCode, encryptSecret, decryptSecret, newRecoveryCodes, hashRecoveryCode, looksLikeRecoveryCode } from './mfa.mjs'
import { accountExport } from './account-export.mjs'
import { EXCLUSION_PERIODS, isExclusionPeriod, exclusionEnd, activeExclusion } from '../shared/self-exclusion.mjs'
import { MAX_LIMIT, isCurrency, isValidLimit } from '../shared/spend-limit.mjs'

/** @typedef {import('../scripts/lib/db.mjs').DbUser} DbUser */
/** @typedef {import('../scripts/lib/db.mjs').UserMfa} UserMfa */
/** @typedef {import('../scripts/lib/db.mjs').Db} Db */
/** @typedef {import('express').Request} Req */
/** @typedef {import('express').Response} Res */
/** @typedef {import('express').NextFunction} Next */
/** An account to show: a stored one, or one whose second factor was just turned off. */
/** @typedef {Omit<DbUser, 'mfa'> & { mfa?: UserMfa | null }} ViewUser */

/**
 * The sign-in limiter's key for one network and address (iteration 95, code review F11). It is a
 * Redis key name, and backups copy those, so it holds neither: every address typed at sign-in,
 * registered or not, used to stand there in plain text. Keyed with the server's secret when it
 * has one (MFA_KEY); without it, a guess needs the network and the address together.
 * @param {string} ip @param {unknown} email @param {Buffer | null} secret
 */
export function loginLimitKey(ip, email, secret) {
  const text = `bp-login-limit:${ip}|${String(email ?? '').trim().toLowerCase().slice(0, 254)}`
  return (secret ? createHmac('sha256', secret) : createHash('sha256')).update(text).digest('base64url')
}

/**
 * Not util.promisify: its typing drops the options argument this code always passes.
 * @param {string} password @param {Buffer} salt @param {number} keylen @param {import('node:crypto').ScryptOptions} opts
 * @returns {Promise<Buffer>}
 */
const scrypt = (password, salt, keylen, opts) =>
  new Promise((resolve, reject) => scryptCb(password, salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key))))

export const SESSION_COOKIE = 'bp_session'
/**
 * Self-exclusion on this browser (owner decision, 2026-12-20): the end of a running break,
 * set when an account starts one or signs in during one, and kept after sign-out, so the
 * break still applies here while signed out. It expires with the break.
 */
export const BREAK_COOKIE = 'bp_break'
/** A break cookie further ahead than the longest period (1 year) plus a day is ignored. */
const BREAK_MAX_MS = 366 * 24 * 60 * 60 * 1000
export const CSRF_HEADER = 'x-requested-with'
export const CSRF_VALUE = 'BetPredict'
export const MIN_PASSWORD = 10
export const MAX_PASSWORD = 200
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, keylen: 64 }
/** @param {number} N @param {number} r @param {number} p */
const scryptOpts = (N, r, p) => ({ N, r, p, maxmem: 128 * N * r * 2 })

/** @param {unknown} password */
export async function hashPassword(password) {
  const salt = randomBytes(16)
  const key = await scrypt(String(password), salt, SCRYPT.keylen, scryptOpts(SCRYPT.N, SCRYPT.r, SCRYPT.p))
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64url')}$${key.toString('base64url')}`
}

/** @param {unknown} password @param {unknown} stored */
export async function verifyPassword(password, stored) {
  const parts = String(stored ?? '').split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  const [N = 0, r = 0, p = 0] = parts.slice(1, 4).map(Number)
  if (![N, r, p].every((x) => Number.isInteger(x) && x > 0) || N > 2 ** 20) return false
  const salt = Buffer.from(parts[4] ?? '', 'base64url')
  const want = Buffer.from(parts[5] ?? '', 'base64url')
  if (!salt.length || !want.length) return false
  const got = await scrypt(String(password), salt, want.length, scryptOpts(N, r, p))
  return timingSafeEqual(got, want)
}

// A real hash of a random password, so a login for an unknown email does the same
// scrypt work as a wrong password (similar timing; AUTH-03).
/** @type {Promise<string> | undefined} */
let dummyHash
const getDummyHash = () => (dummyHash ??= hashPassword(randomBytes(16).toString('hex')))

/**
 * A user as the API returns it: never the password hash.
 * @param {ViewUser | null | undefined} u
 */
export const publicUser = (u) => {
  if (!u) return null
  const until = activeExclusion(u)
  return { id: u.id, email: u.email, role: u.role, mfaEnabled: Boolean(u.mfa?.enabledAt), createdAt: u.createdAt, ...(until ? { excludedUntil: until } : {}) }
}

/**
 * Parse one cookie from the Cookie header (no dependency needed for a single value).
 * @param {string | null | undefined} header @param {string} name
 */
export function readCookie(header, name) {
  for (const part of String(header ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === name) {
      try { return decodeURIComponent(part.slice(i + 1).trim()) } catch { return null }
    }
  }
  return null
}

/**
 * The end of the break this browser carries (ISO), or null when there is none, it is over, or
 * the cookie is not a plausible break end.
 * @param {string | null | undefined} header the Cookie header
 * @param {number} [now]
 * @returns {string | null}
 */
export function deviceExclusion(header, now = Date.now()) {
  const until = readCookie(header, BREAK_COOKIE)
  const t = Date.parse(until ?? '')
  if (!until || !Number.isFinite(t) || t > now + BREAK_MAX_MS) return null
  return activeExclusion({ excludedUntil: new Date(t).toISOString() }, now)
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
/**
 * Validate { email, password } from a request body: { email, password } or { field, message }.
 * @param {unknown} body
 * @returns {{ email: string, password: string } | { field: string | null, message: string }}
 */
export function validateCredentials(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { field: null, message: 'body must be a JSON object' }
  const { email, password } = /** @type {{ email?: unknown, password?: unknown }} */ (body)
  if (typeof email !== 'string' || !EMAIL.test(email.trim()) || email.length > 254) return { field: 'email', message: 'Enter a valid email address.' }
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) return { field: 'password', message: `Use a password of at least ${MIN_PASSWORD} characters.` }
  if (password.length > MAX_PASSWORD) return { field: 'password', message: `Use a password of at most ${MAX_PASSWORD} characters.` }
  return { email: email.trim().toLowerCase(), password }
}

/**
 * Reject state-changing API requests without the custom header (SEC-02).
 * @param {Req} req @param {Res} res @param {Next} next
 */
export function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next()
  if (req.get(CSRF_HEADER) !== CSRF_VALUE) return res.status(403).json({ error: 'csrf', message: `State-changing requests need the header X-Requested-With: ${CSRF_VALUE}.` })
  next()
}

/** How long a request waits to learn who is signed in. A first connection may take this long (store.mjs). */
const ACCOUNT_TIMEOUT_MS = 6000
/**
 * `p`, or an error that reads as the database being away (app.mjs `storeUnavailable`): a Redis that holds its
 * connections but answers nothing left every signed-in request waiting for good (iteration 204).
 * @template T @param {Promise<T>} p @param {number} ms @returns {Promise<T>}
 */
function inTime(p, ms) {
  /** @type {ReturnType<typeof setTimeout>} */
  let t
  return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('redis: no answer in time')), ms) })]).finally(() => clearTimeout(t))
}

/**
 * Auth wiring for an app. `getDb` resolves the database lazily (so routes that never
 * touch accounts never connect). Returns { attachUser, requireUser, requireAdmin, router }.
 * `sharedStore(name)` gives a rate limiter its shared counts ({ store }), or {} to count in memory.
 * @param {{
 *   getDb: () => Promise<Db>, secureCookie?: boolean, loginLimitPerWindow?: number, loginWindowMs?: number,
 *   registerLimitPerWindow?: number, registerWindowMs?: number, log?: import('../shared/logger.mjs').LogFn,
 *   sharedStore?: (name: string) => Partial<import('express-rate-limit').Options>, mfaKey?: Buffer | null,
 *   adminRequireMfa?: boolean, onAuthFailure?: (reason: string) => void, mfaFailLimit?: number, mfaFailWindowMs?: number,
 *   termsVersion?: string | null, accountTimeoutMs?: number,
 * }} deps `termsVersion`: the terms every account must accept; null (not published yet) asks nobody
 */
export function createAuth({ getDb, secureCookie = false, loginLimitPerWindow = 10, loginWindowMs = 15 * 60_000, registerLimitPerWindow = 5, registerWindowMs = 60 * 60_000, log = () => {}, sharedStore = () => ({}), mfaKey = null, adminRequireMfa = false, onAuthFailure = () => {}, mfaFailLimit = 10, mfaFailWindowMs = 60 * 60_000, termsVersion = null, accountTimeoutMs = ACCOUNT_TIMEOUT_MS }) {
  /** @param {number | null} maxAgeMs @returns {import('express').CookieOptions} */
  const cookieOpts = (maxAgeMs) => ({ httpOnly: true, sameSite: 'lax', secure: secureCookie, path: '/', ...(maxAgeMs != null ? { maxAge: maxAgeMs } : {}) })
  /** @param {Res} res @param {{ token: string, expiresAt: string }} s */
  const setSession = (res, s) => res.cookie(SESSION_COOKIE, s.token, cookieOpts(Date.parse(s.expiresAt) - Date.now()))
  /**
   * Make this browser carry the account's running break, unless it already carries one that
   * ends as late. Sign-out leaves the cookie, so the break holds here while signed out.
   * @param {Req} req @param {Res} res @param {string | null} until
   */
  const rememberBreak = (req, res, until) => {
    if (!until) return
    const carried = deviceExclusion(req.headers.cookie)
    if (carried && Date.parse(carried) >= Date.parse(until)) return
    res.cookie(BREAK_COOKIE, until, cookieOpts(Date.parse(until) - Date.now()))
  }

  /**
   * Sets req.user (or null) from the session cookie. Never throws for a bad cookie.
   * @param {Req} req @param {Res} res @param {Next} next
   */
  async function attachUser(req, res, next) {
    req.user = null
    const token = readCookie(req.headers.cookie, SESSION_COOKIE)
    if (!token) return next()
    try {
      req.user = await inTime((async () => {
        const db = await getDb()
        const s = await db.getSession(token)
        const u = s && await db.getUser(s.userId)
        return u && !u.disabled ? u : null // a disabled account is treated as signed out
      })(), accountTimeoutMs)
      req.sessionToken = req.user ? token : null
      // An account on a break marks the browser it uses, for the time after it signs out.
      rememberBreak(req, res, activeExclusion(req.user))
      next()
    } catch (e) {
      next(e)
    }
  }
  /** @type {import('express').RequestHandler} */
  const requireUser = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'unauthenticated', message: 'Sign in to continue.' }))
  // With ADMIN_REQUIRE_MFA on, an administrator without two-step sign-in is refused here until
  // they turn it on (the setup routes need only a signed-in user, so they can).
  const needsAdminMfa = (/** @type {ViewUser | null | undefined} */ u) => Boolean(adminRequireMfa && u?.role === 'admin' && !u.mfa?.enabledAt)
  /** @type {import('express').RequestHandler} */
  const requireAdmin = (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'unauthenticated', message: 'Sign in to continue.' })
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'forbidden', message: 'Administrators only.' })
    if (needsAdminMfa(req.user)) return res.status(403).json({ error: 'admin_mfa_required', message: 'Administrators must turn on two-step sign-in first: open your account menu, then Two-step sign-in.' })
    next()
  }
  /** The public view of an account, flagged when the admin pages are closed to it until it turns two-step sign-in on. */
  // The account's own view also says how many recovery codes are left (B-41); the admin user
  // list (publicUser) does not. `termsDue` (iteration 136): the current terms are not accepted yet;
  // `changed` when an earlier version was.
  const termsDue = (/** @type {ViewUser} */ u) => (termsVersion && u.terms?.at(-1)?.version !== termsVersion ? { termsDue: u.terms?.length ? 'changed' : 'first' } : {})
  const userView = (/** @type {ViewUser | null | undefined} */ u) => (u ? { ...publicUser(u), ...(u.mfa?.enabledAt ? { mfaRecoveryLeft: u.mfa.recovery?.length ?? 0 } : {}), ...(needsAdminMfa(u) ? { adminMfaRequired: true } : {}), ...(u.spendLimit ? { spendLimit: u.spendLimit } : {}), ...termsDue(u) } : null)

  // Routes after requireUser read the account through me(req): it is always set there.
  const me = (/** @type {Req} */ req) => /** @type {DbUser} */ (req.user)
  /** @param {(req: Req, res: Res) => unknown} fn @returns {import('express').RequestHandler} */
  const route = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next)

  // Failed sign-ins and password checks are security events (B-40, OWASP A09): one warn line with
  // the reason, the action, the client address (as TRUST_PROXY resolves it) and the request id,
  // never the email, password or code. A wrong password and an unknown email share the reason
  // `credentials` and carry no user id, so the log does not tell which emails are registered.
  /** @type {Record<string, string>} */
  const ACTIONS = { 'POST /login': 'login', 'POST /password': 'password_change', 'POST /email': 'email_change', 'DELETE /me': 'account_delete', 'POST /export': 'account_export', 'POST /mfa/setup': 'mfa_setup', 'POST /mfa/enable': 'mfa_enable', 'POST /mfa/disable': 'mfa_disable', 'POST /mfa/recovery': 'mfa_recovery_renew' }
  /** @param {Req} req @param {string} reason @param {string | null} [userId] */
  const authFailed = (req, reason, userId = null) => {
    onAuthFailure(reason)
    log('warn', 'auth_failed', { reason, action: ACTIONS[`${req.method} ${req.path}`] ?? req.path, ip: req.ip, requestId: req.id, ...(userId ? { userId } : {}) })
  }
  const router = express.Router()
  router.use(express.json({ limit: '4kb' }))
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })

  // Per IP and email: guessing one account's password from one address is capped, and
  // one address cannot spray many accounts faster than the general API limit.
  const loginLimit = rateLimit({
    windowMs: loginWindowMs,
    limit: loginLimitPerWindow,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    ...sharedStore('login'),
    keyGenerator: (req) => loginLimitKey(ipKeyGenerator(req.ip ?? ''), req.body?.email, mfaKey),
    handler: (req, res) => { authFailed(req, 'throttled'); res.status(429).json({ error: 'rate_limited', message: 'Too many sign-in attempts. Wait a few minutes and try again.' }) },
  })

  // Per IP (B-03): each sign-up costs a scrypt hash and Redis keys; the general API limit
  // (120/min) let one address create thousands of accounts an hour.
  const registerLimit = rateLimit({
    windowMs: registerWindowMs,
    limit: registerLimitPerWindow,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    ...sharedStore('register'),
    keyGenerator: (req) => ipKeyGenerator(req.ip ?? ''),
    handler: (_req, res) => res.status(429).json({ error: 'rate_limited', message: 'Too many sign-ups from this network. Try again later.' }),
  })

  /**
   * Why `given` does not accept the current terms, or null. The app sends the version it showed, so
   * a page opened before the terms changed can never record a version its reader did not see.
   * @param {unknown} given
   */
  const termsProblem = (given) => {
    if (given === termsVersion) return null
    return typeof given === 'string' && given
      ? { status: 409, body: { error: 'terms_changed', field: 'acceptTerms', message: 'The terms have changed. Reload the page to read the current ones.' } }
      : { status: 400, body: { error: 'invalid_request', field: 'acceptTerms', message: 'Accept the terms of use to continue.' } }
  }

  router.post('/register', registerLimit, route(async (req, res) => {
    const v = validateCredentials(req.body)
    if (!('email' in v)) return res.status(400).json({ error: 'invalid_request', field: v.field, message: v.message })
    const refused = termsVersion ? termsProblem(req.body?.acceptTerms) : null
    if (refused) return res.status(refused.status).json(refused.body)
    const db = await getDb()
    let user
    try {
      // `role` in the body is ignored: sign-up can never create an admin.
      user = await db.createUser({ email: v.email, passwordHash: await hashPassword(v.password), terms: termsVersion })
    } catch (e) {
      if (e instanceof DbError && e.code === 'email_taken') return res.status(409).json({ error: 'email_taken', field: 'email', message: 'That email is already registered. Sign in instead.' })
      // A self-exclusion break kept after its account was deleted (scripts/lib/db.mjs
      // exclusionKey). The answer names no break or date: anyone can type an address here.
      if (e instanceof DbError && e.code === 'email_excluded') {
        log('info', 'register_refused_excluded', {})
        return res.status(409).json({ error: 'email_unavailable', field: 'email', message: 'That email cannot be used for a new account right now.' })
      }
      throw e
    }
    setSession(res, await db.createSession(user.id))
    log('info', 'user_registered', { userId: user.id })
    res.status(201).json({ user: userView(user) })
  }))

  router.post('/login', loginLimit, route(async (req, res) => {
    const v = validateCredentials(req.body)
    const fail = () => { authFailed(req, 'credentials'); return res.status(401).json({ error: 'invalid_credentials', message: 'Email or password is incorrect.' }) }
    if (!('email' in v)) {
      if (v.field === 'password' && typeof req.body?.email === 'string') { await verifyPassword('x', await getDummyHash()); return fail() }
      return res.status(400).json({ error: 'invalid_request', field: v.field, message: v.message })
    }
    const db = await getDb()
    const user = await db.getUserByEmail(v.email)
    const ok = await verifyPassword(v.password, user?.passwordHash ?? (await getDummyHash()))
    if (!user || !ok) return fail()
    if (user.disabled) {
      authFailed(req, 'disabled', user.id)
      return res.status(403).json({ error: 'account_disabled', message: 'This account has been disabled. Contact the site administrator.' })
    }
    // Second factor (B-31-b-1): asked for only after the password is right.
    if (user.mfa?.enabledAt) {
      if (req.body?.code == null || req.body.code === '') return res.status(401).json({ error: 'mfa_required', message: 'Enter the code from your authenticator app, or a recovery code.' })
      const second = await useSecondFactor(db, user, req.body.code)
      if (second === 'locked') return mfaLocked(req, res, user.id)
      if (!second) {
        authFailed(req, 'code', user.id)
        return res.status(401).json({ error: 'invalid_code', message: 'That code is not valid. Codes work once and change every 30 seconds.' })
      }
    }
    setSession(res, await db.createSession(user.id))
    log('info', 'user_login', { userId: user.id })
    rememberBreak(req, res, activeExclusion(user))
    res.json({ user: userView(user) })
  }))

  router.post('/logout', route(async (req, res) => {
    const token = readCookie(req.headers.cookie, SESSION_COOKIE)
    if (token) await (await getDb()).revokeSession(token)
    res.clearCookie(SESSION_COOKIE, cookieOpts(null))
    res.status(204).end()
  }))

  // Password-confirmed account changes (B-21, B-22), throttled per account like sign-in, so
  // a stolen session cannot be used to guess the password.
  const accountLimit = rateLimit({
    windowMs: loginWindowMs,
    limit: loginLimitPerWindow,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    ...sharedStore('account'),
    keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? '')}|${me(req).id}`,
    handler: (req, res) => { authFailed(req, 'throttled', me(req).id); res.status(429).json({ error: 'rate_limited', message: 'Too many attempts. Wait a few minutes and try again.' }) },
  })
  /**
   * Applies `use` to the account as it is now. False when the two-step sign-in it belongs to was
   * turned off, or set up anew, since the account was read.
   * @param {Db} db @param {string} id @param {{ secret: string, step?: number, recovery?: string, renew?: string[] }} use
   * @returns {Promise<UserMfa | false>}
   */
  const recordMfaUse = async (db, id, use) => {
    const now = (await db.updateUser(id, { mfaUse: use }))?.mfa
    return now?.secret === use.secret ? now : false
  }
  /**
   * Checks a TOTP or recovery code for `user` and records its use (the time step, or the spent
   * recovery code), so each works once. Returns the updated record, or false when it is not valid.
   * @param {Db} db @param {ViewUser} user @param {unknown} code
   * @returns {Promise<UserMfa | false>}
   */
  const spendSecondFactor = async (db, user, code) => {
    const m = user.mfa
    if (!m?.enabledAt || typeof code !== 'string') return false
    if (looksLikeRecoveryCode(code)) {
      const h = hashRecoveryCode(code)
      const i = m.recovery.findIndex((x) => timingSafeEqual(Buffer.from(x), Buffer.from(h)))
      if (i < 0) return false
      // A day is far longer than the record write that removes the code takes.
      if (!(await db.claimMfaUse(user.id, 'r', h, 86_400))) return false
      const next = await recordMfaUse(db, user.id, { secret: m.secret, recovery: h })
      if (next) log('warn', 'mfa_recovery_code_used', { userId: user.id, left: next.recovery.length })
      return next
    }
    if (!mfaKey) return false // codes cannot be checked without the key; recovery codes still work
    const check = checkCode(decryptSecret(m.secret, mfaKey), code.trim(), { lastStep: m.lastStep })
    if (!check.ok) return false
    // A code is accepted for one step either side (90 s), so a claim kept for 3 minutes outlives it.
    if (!(await db.claimMfaUse(user.id, 't', String(check.step), 180))) return false
    return recordMfaUse(db, user.id, { secret: m.secret, step: check.step })
  }

  /**
   * useSecondFactor with a per-account limit (iteration 80, code review F8): after
   * `mfaFailLimit` wrong codes within `mfaFailWindowMs` the account takes no codes, from any
   * address, until the oldest falls out of the window. Checked before the code, so guesses made
   * while locked are not checked at all. A right code clears the count.
   * @param {Db} db @param {ViewUser} user @param {unknown} code
   * @returns {Promise<UserMfa | false | 'locked'>}
   */
  const useSecondFactor = async (db, user, code) => {
    if ((await db.mfaFailures(user.id, mfaFailWindowMs)) >= mfaFailLimit) {
      log('warn', 'mfa_locked', { userId: user.id })
      return 'locked'
    }
    const r = await spendSecondFactor(db, user, code)
    if (r) await db.clearMfaFailures(user.id)
    else await db.noteMfaFailure(user.id)
    return r
  }
  /** @param {Req} req @param {Res} res @param {string} [userId] */
  const mfaLocked = (req, res, userId) => {
    authFailed(req, 'throttled', userId)
    return res.status(429).json({ error: 'mfa_locked', message: 'Too many wrong codes for this account. Wait an hour, then try again.' })
  }

  /** @param {Req} req @param {Res} res @param {string} field */
  const confirmPassword = async (req, res, field) => {
    const given = req.body?.[field]
    if (typeof given === 'string' && given.length <= MAX_PASSWORD && (await verifyPassword(given, me(req).passwordHash))) return true
    authFailed(req, 'credentials', me(req).id)
    res.status(401).json({ error: 'invalid_credentials', field, message: 'That password is not correct.' })
    return false
  }

  // Change password (B-21): every session ends, then this browser gets a new one.
  router.post('/password', requireUser, accountLimit, route(async (req, res) => {
    if (!(await confirmPassword(req, res, 'currentPassword'))) return
    const next = req.body?.newPassword
    if (typeof next !== 'string' || next.length < MIN_PASSWORD) return res.status(400).json({ error: 'invalid_request', field: 'newPassword', message: `Use a password of at least ${MIN_PASSWORD} characters.` })
    if (next.length > MAX_PASSWORD) return res.status(400).json({ error: 'invalid_request', field: 'newPassword', message: `Use a password of at most ${MAX_PASSWORD} characters.` })
    if (next === req.body.currentPassword) return res.status(400).json({ error: 'invalid_request', field: 'newPassword', message: 'Choose a password different from the current one.' })
    const db = await getDb()
    const user = await db.updateUser(me(req).id, { passwordHash: await hashPassword(next) })
    await db.revokeUserSessions(me(req).id)
    setSession(res, await db.createSession(me(req).id))
    log('info', 'password_changed', { userId: me(req).id })
    res.json({ user: userView(user) })
  }))

  // Change email (iteration 135): the password, and a code with two-step sign-in on. The address
  // is not verified, as at sign-up (no email delivery, B-12). Every session ends, then this
  // browser gets a new one. Open during a break, which stays in force for both addresses.
  router.post('/email', requireUser, accountLimit, route(async (req, res) => {
    if (!(await confirmPassword(req, res, 'password'))) return
    const given = req.body?.email
    const email = typeof given === 'string' ? given.trim().toLowerCase() : ''
    const refuse = (/** @type {number} */ status, /** @type {string} */ error, /** @type {string} */ message) => res.status(status).json({ error, field: 'email', message })
    if (!EMAIL.test(email) || email.length > 254) return refuse(400, 'invalid_request', 'Enter a valid email address.')
    if (email === me(req).email) return refuse(400, 'invalid_request', 'That is already your email address.')
    const taken = () => refuse(409, 'email_taken', 'That email is already registered to another account.')
    const db = await getDb()
    // Checked before the code, so a taken address does not use one up.
    if (await db.getUserByEmail(email)) return taken()
    if (me(req).mfa?.enabledAt) {
      const second = await useSecondFactor(db, me(req), req.body?.code)
      if (second === 'locked') return mfaLocked(req, res, me(req).id)
      if (!second) return badCode(req, res)
    }
    let user
    try {
      user = await db.updateUser(me(req).id, { email })
    } catch (e) {
      if (e instanceof DbError && e.code === 'email_taken') return taken()
      if (e instanceof DbError && e.code === 'email_excluded') return refuse(409, 'email_unavailable', 'That email cannot be used right now.')
      throw e
    }
    await db.revokeUserSessions(me(req).id)
    setSession(res, await db.createSession(me(req).id))
    log('info', 'email_changed', { userId: me(req).id })
    res.json({ user: userView(user) })
  }))

  // Delete my account (B-22): the user and everything they own, in one transaction (B-18).
  router.delete('/me', requireUser, accountLimit, route(async (req, res) => {
    if (!(await confirmPassword(req, res, 'password'))) return
    const db = await getDb()
    if (me(req).role === 'admin') {
      const admins = (await db.listUsers()).filter((u) => u.role === 'admin' && !u.disabled)
      if (admins.length <= 1) return res.status(409).json({ error: 'last_admin', message: 'You are the only administrator. Make someone else an administrator first.' })
    }
    await db.deleteUser(me(req).id)
    res.clearCookie(SESSION_COOKIE, cookieOpts(null))
    log('info', 'account_deleted', { userId: me(req).id })
    res.status(204).end()
  }))

  // Download my data (iteration 121). A POST, so the password is never in a URL; open during a
  // break, as the other account routes are.
  router.post('/export', requireUser, accountLimit, route(async (req, res) => {
    if (!(await confirmPassword(req, res, 'password'))) return
    const parts = await accountExport(await getDb(), me(req), userView(me(req)))
    res.type('json').set('Content-Disposition', 'attachment; filename="betpredict-my-data.json"')
    try {
      await pipeline(Readable.from(parts), res)
      log('info', 'account_exported', { userId: me(req).id })
    } catch (e) {
      // The answer has begun, so it can only be cut off (pipeline ends the connection): what
      // arrived is not valid JSON, and the app reports a failure instead of saving part of it.
      log('error', 'account_export_failed', { userId: me(req).id, error: e instanceof Error ? e.message : String(e) })
    }
  }))

  router.get('/me', requireUser, (req, res) => res.json({ user: userView(me(req)) }))

  // Accept the current terms (iteration 136): for an account made before them, or before they changed.
  router.post('/terms', requireUser, route(async (req, res) => {
    if (!termsVersion) return res.status(409).json({ error: 'terms_not_published', message: 'There are no terms to accept yet.' })
    const refused = termsProblem(req.body?.acceptTerms)
    if (refused) return res.status(refused.status).json(refused.body)
    const user = await (await getDb()).updateUser(me(req).id, { acceptTerms: termsVersion })
    log('info', 'terms_accepted', { userId: me(req).id, version: termsVersion })
    res.json({ user: userView(user) })
  }))

  // The person's own monthly limit (iteration 155). The amount is theirs alone: never logged, and
  // not in the administrators' list (publicUser).
  router.post('/spend-limit', requireUser, accountLimit, route(async (req, res) => {
    const { amount, currency, remove, reviewed } = req.body ?? {}
    const spendLimit = remove === true ? null : reviewed === true ? 'reviewed' : { amount, currency }
    if (typeof spendLimit === 'object' && spendLimit) {
      if (!isValidLimit(amount)) return res.status(400).json({ error: 'invalid_request', field: 'amount', message: `amount must be a number above 0 and up to ${MAX_LIMIT}` })
      if (!isCurrency(currency)) return res.status(400).json({ error: 'invalid_request', field: 'currency', message: 'currency must be one the tracker offers' })
    }
    res.json({ user: userView(await (await getDb()).updateUser(me(req).id, { spendLimit })) })
  }))

  // Self-exclusion (Phase 4): a break from every prediction, statistic, accumulator and
  // assistant route for a chosen period, enforced in server/app.mjs. It can be lengthened, never
  // shortened or ended from the account; `confirm: true` guards against a stray click.
  // Its own limit, and a wide one: wrong passwords must not stand in the way of a break (iteration
  // 173, code review G7). It takes no password, so there is nothing here to guess.
  const breakLimit = rateLimit({
    windowMs: loginWindowMs,
    limit: 30,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    ...sharedStore('break'),
    keyGenerator: (req) => me(req).id,
    handler: (_req, res) => res.status(429).json({ error: 'rate_limited', message: 'Too many attempts. Wait a few minutes and try again.' }),
  })
  router.post('/self-exclusion', requireUser, breakLimit, route(async (req, res) => {
    const period = req.body?.period
    if (!isExclusionPeriod(period)) return res.status(400).json({ error: 'invalid_request', field: 'period', message: `period must be one of ${EXCLUSION_PERIODS.map((p) => p.id).join(', ')}` })
    if (req.body?.confirm !== true) return res.status(400).json({ error: 'invalid_request', field: 'confirm', message: 'Confirm that you understand the break cannot be ended early.' })
    const db = await getDb()
    const user = await db.updateUser(me(req).id, { excludedUntil: exclusionEnd(period, activeExclusion(me(req))) })
    log('info', 'self_exclusion_set', { userId: me(req).id, period, until: user?.excludedUntil })
    rememberBreak(req, res, activeExclusion(user))
    res.json({ user: userView(user) })
  }))

  // ---- second factor (B-31-b-1): optional TOTP with recovery codes, for any account.
  const mfaUnavailable = (/** @type {Res} */ res) => res.status(503).json({ error: 'mfa_unavailable', message: 'Two-step sign-in is not set up on this server (MFA_KEY).' })
  /** @param {Req} req @param {Res} res */
  const badCode = (req, res) => { authFailed(req, 'code', me(req).id); return res.status(400).json({ error: 'invalid_code', field: 'code', message: 'That code is not valid. Check the time on your device and try the current code.' }) }

  router.post('/mfa/setup', requireUser, accountLimit, route(async (req, res) => {
    if (!mfaKey) return mfaUnavailable(res)
    if (!(await confirmPassword(req, res, 'password'))) return
    if (me(req).mfa?.enabledAt) return res.status(409).json({ error: 'mfa_enabled', message: 'Two-step sign-in is already on.' })
    const { secret, uri } = newSecret(me(req).email)
    await (await getDb()).updateUser(me(req).id, { mfaPending: { secret: encryptSecret(secret, mfaKey), createdAt: new Date().toISOString() } })
    // The only response that carries the secret: shown once, to be added to an authenticator app.
    res.set('Cache-Control', 'no-store').json({ secret, uri })
  }))

  router.post('/mfa/enable', requireUser, accountLimit, route(async (req, res) => {
    if (!mfaKey) return mfaUnavailable(res)
    const pending = me(req).mfaPending
    if (!pending || me(req).mfa?.enabledAt) return res.status(409).json({ error: 'mfa_not_set_up', message: 'Start two-step sign-in setup first.' })
    const secret = decryptSecret(pending.secret, mfaKey)
    const check = checkCode(secret, req.body?.code)
    if (!check.ok) return badCode(req, res)
    const codes = newRecoveryCodes()
    await (await getDb()).updateUser(me(req).id, {
      mfa: { secret: pending.secret, enabledAt: new Date().toISOString(), lastStep: check.step, recovery: codes.map(hashRecoveryCode) },
      mfaPending: null,
    })
    log('info', 'mfa_enabled', { userId: me(req).id })
    res.set('Cache-Control', 'no-store').json({ recoveryCodes: codes })
  }))

  router.post('/mfa/disable', requireUser, accountLimit, route(async (req, res) => {
    if (!(await confirmPassword(req, res, 'password'))) return
    if (!me(req).mfa?.enabledAt) return res.status(409).json({ error: 'mfa_not_enabled', message: 'Two-step sign-in is not on.' })
    const db = await getDb()
    const second = await useSecondFactor(db, me(req), req.body?.code)
    if (second === 'locked') return mfaLocked(req, res, me(req).id)
    if (!second) return badCode(req, res)
    await db.updateUser(me(req).id, { mfa: null, mfaPending: null })
    log('info', 'mfa_disabled', { userId: me(req).id })
    res.json({ user: userView({ ...me(req), mfa: null }) })
  }))
  // B-41: new recovery codes (password and a current code), replacing every old one. Without
  // this, a user down to their last codes had to turn two-step sign-in off and on again.
  router.post('/mfa/recovery', requireUser, accountLimit, route(async (req, res) => {
    if (!(await confirmPassword(req, res, 'password'))) return
    if (!me(req).mfa?.enabledAt) return res.status(409).json({ error: 'mfa_not_enabled', message: 'Two-step sign-in is not on.' })
    const db = await getDb()
    const m = await useSecondFactor(db, me(req), req.body?.code)
    if (m === 'locked') return mfaLocked(req, res, me(req).id)
    if (!m) return badCode(req, res)
    const codes = newRecoveryCodes()
    const mfa = await recordMfaUse(db, me(req).id, { secret: m.secret, renew: codes.map(hashRecoveryCode) })
    if (!mfa) return res.status(409).json({ error: 'mfa_not_enabled', message: 'Two-step sign-in is not on.' })
    log('info', 'mfa_recovery_renewed', { userId: me(req).id })
    res.set('Cache-Control', 'no-store').json({ recoveryCodes: codes, user: userView({ ...me(req), mfa }) })
  }))
  // The app's session check (I-10): signed out is an answer, not an error, so a visitor's
  // browser console shows no failed request. /me keeps answering 401 for API clients.
  // `breakUntil`: a break this browser carries while no account on a break is signed in (the
  // signed-in account's own break is its `excludedUntil`).
  router.get('/session', (req, res) => {
    const breakUntil = activeExclusion(req.user) ? null : deviceExclusion(req.headers.cookie)
    res.json({ user: req.user ? userView(req.user) : null, ...(breakUntil ? { breakUntil } : {}) })
  })

  return { attachUser, requireUser, requireAdmin, router }
}
