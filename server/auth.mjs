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
import { scrypt as scryptCb, randomBytes, timingSafeEqual } from 'node:crypto'
import express from 'express'
import { rateLimit, ipKeyGenerator } from 'express-rate-limit'
import { DbError } from '../scripts/lib/db.mjs'

// Not util.promisify: its typing drops the options argument this code always passes.
const scrypt = (password, salt, keylen, opts) =>
  new Promise((resolve, reject) => scryptCb(password, salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key))))

export const SESSION_COOKIE = 'bp_session'
export const CSRF_HEADER = 'x-requested-with'
export const CSRF_VALUE = 'BetPredict'
export const MIN_PASSWORD = 10
export const MAX_PASSWORD = 200
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, keylen: 64 }
const scryptOpts = (N, r, p) => ({ N, r, p, maxmem: 128 * N * r * 2 })

export async function hashPassword(password) {
  const salt = randomBytes(16)
  const key = await scrypt(String(password), salt, SCRYPT.keylen, scryptOpts(SCRYPT.N, SCRYPT.r, SCRYPT.p))
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64url')}$${key.toString('base64url')}`
}

export async function verifyPassword(password, stored) {
  const parts = String(stored ?? '').split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  const [N, r, p] = parts.slice(1, 4).map(Number)
  if (![N, r, p].every((x) => Number.isInteger(x) && x > 0) || N > 2 ** 20) return false
  const salt = Buffer.from(parts[4], 'base64url')
  const want = Buffer.from(parts[5], 'base64url')
  if (!salt.length || !want.length) return false
  const got = await scrypt(String(password), salt, want.length, scryptOpts(N, r, p))
  return timingSafeEqual(got, want)
}

// A real hash of a random password, so a login for an unknown email does the same
// scrypt work as a wrong password (similar timing; AUTH-03).
let dummyHash
const getDummyHash = () => (dummyHash ??= hashPassword(randomBytes(16).toString('hex')))

/** A user as the API returns it: never the password hash. */
export const publicUser = (u) => (u ? { id: u.id, email: u.email, role: u.role, createdAt: u.createdAt } : null)

/** Parse one cookie from the Cookie header (no dependency needed for a single value). */
export function readCookie(header, name) {
  for (const part of String(header ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === name) {
      try { return decodeURIComponent(part.slice(i + 1).trim()) } catch { return null }
    }
  }
  return null
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
/** Validate { email, password } from a request body: { email, password } or { field, message }. */
export function validateCredentials(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { field: null, message: 'body must be a JSON object' }
  const { email, password } = body
  if (typeof email !== 'string' || !EMAIL.test(email.trim()) || email.length > 254) return { field: 'email', message: 'Enter a valid email address.' }
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) return { field: 'password', message: `Use a password of at least ${MIN_PASSWORD} characters.` }
  if (password.length > MAX_PASSWORD) return { field: 'password', message: `Use a password of at most ${MAX_PASSWORD} characters.` }
  return { email: email.trim().toLowerCase(), password }
}

/** Reject state-changing API requests without the custom header (SEC-02). */
export function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next()
  if (req.get(CSRF_HEADER) !== CSRF_VALUE) return res.status(403).json({ error: 'csrf', message: `State-changing requests need the header X-Requested-With: ${CSRF_VALUE}.` })
  next()
}

/**
 * Auth wiring for an app. `getDb` resolves the database lazily (so routes that never
 * touch accounts never connect). Returns { attachUser, requireUser, requireAdmin, router }.
 */
export function createAuth({ getDb, secureCookie = false, loginLimitPerWindow = 10, loginWindowMs = 15 * 60_000, registerLimitPerWindow = 5, registerWindowMs = 60 * 60_000, log = (..._args) => {}, sharedStore = (/** @type {string} */ _name) => ({}) }) {
  const cookieOpts = (maxAgeMs) => ({ httpOnly: true, sameSite: 'lax', secure: secureCookie, path: '/', ...(maxAgeMs != null ? { maxAge: maxAgeMs } : {}) })
  const setSession = (res, s) => res.cookie(SESSION_COOKIE, s.token, cookieOpts(Date.parse(s.expiresAt) - Date.now()))

  /** Sets req.user (or null) from the session cookie. Never throws for a bad cookie. */
  async function attachUser(req, _res, next) {
    req.user = null
    const token = readCookie(req.headers.cookie, SESSION_COOKIE)
    if (!token) return next()
    try {
      const db = await getDb()
      const s = await db.getSession(token)
      if (s) {
        const u = await db.getUser(s.userId)
        req.user = u && !u.disabled ? u : null // a disabled account is treated as signed out
      }
      req.sessionToken = req.user ? token : null
      next()
    } catch (e) {
      next(e)
    }
  }
  const requireUser = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'unauthenticated', message: 'Sign in to continue.' }))
  const requireAdmin = (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'unauthenticated', message: 'Sign in to continue.' })
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'forbidden', message: 'Administrators only.' })
    next()
  }

  const route = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next)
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
    keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? '')}|${String(req.body?.email ?? '').trim().toLowerCase().slice(0, 254)}`,
    handler: (_req, res) => res.status(429).json({ error: 'rate_limited', message: 'Too many sign-in attempts. Wait a few minutes and try again.' }),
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

  router.post('/register', registerLimit, route(async (req, res) => {
    const v = validateCredentials(req.body)
    if (!v.email) return res.status(400).json({ error: 'invalid_request', field: v.field, message: v.message })
    const db = await getDb()
    let user
    try {
      // `role` in the body is ignored: sign-up can never create an admin.
      user = await db.createUser({ email: v.email, passwordHash: await hashPassword(v.password) })
    } catch (e) {
      if (e instanceof DbError && e.code === 'email_taken') return res.status(409).json({ error: 'email_taken', field: 'email', message: 'That email is already registered. Sign in instead.' })
      throw e
    }
    setSession(res, await db.createSession(user.id))
    log('info', 'user_registered', { userId: user.id })
    res.status(201).json({ user: publicUser(user) })
  }))

  router.post('/login', loginLimit, route(async (req, res) => {
    const v = validateCredentials(req.body)
    const fail = () => res.status(401).json({ error: 'invalid_credentials', message: 'Email or password is incorrect.' })
    if (!v.email) {
      if (v.field === 'password' && typeof req.body?.email === 'string') { await verifyPassword('x', await getDummyHash()); return fail() }
      return res.status(400).json({ error: 'invalid_request', field: v.field, message: v.message })
    }
    const db = await getDb()
    const user = await db.getUserByEmail(v.email)
    const ok = await verifyPassword(v.password, user?.passwordHash ?? (await getDummyHash()))
    if (!user || !ok) return fail()
    if (user.disabled) return res.status(403).json({ error: 'account_disabled', message: 'This account has been disabled. Contact the site administrator.' })
    setSession(res, await db.createSession(user.id))
    log('info', 'user_login', { userId: user.id })
    res.json({ user: publicUser(user) })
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
    keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? '')}|${req.user.id}`,
    handler: (_req, res) => res.status(429).json({ error: 'rate_limited', message: 'Too many attempts. Wait a few minutes and try again.' }),
  })
  const confirmPassword = async (req, res, field) => {
    const given = req.body?.[field]
    if (typeof given === 'string' && given.length <= MAX_PASSWORD && (await verifyPassword(given, req.user.passwordHash))) return true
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
    const user = await db.updateUser(req.user.id, { passwordHash: await hashPassword(next) })
    await db.revokeUserSessions(req.user.id)
    setSession(res, await db.createSession(req.user.id))
    log('info', 'password_changed', { userId: req.user.id })
    res.json({ user: publicUser(user) })
  }))

  // Delete my account (B-22): the user and everything they own, in one transaction (B-18).
  router.delete('/me', requireUser, accountLimit, route(async (req, res) => {
    if (!(await confirmPassword(req, res, 'password'))) return
    const db = await getDb()
    if (req.user.role === 'admin') {
      const admins = (await db.listUsers()).filter((u) => u.role === 'admin' && !u.disabled)
      if (admins.length <= 1) return res.status(409).json({ error: 'last_admin', message: 'You are the only administrator. Make someone else an administrator first.' })
    }
    await db.deleteUser(req.user.id)
    res.clearCookie(SESSION_COOKIE, cookieOpts(null))
    log('info', 'account_deleted', { userId: req.user.id })
    res.status(204).end()
  }))

  router.get('/me', requireUser, (req, res) => res.json({ user: publicUser(req.user) }))
  // The app's session check (I-10): signed out is an answer, not an error, so a visitor's
  // browser console shows no failed request. /me keeps answering 401 for API clients.
  router.get('/session', (req, res) => res.json({ user: req.user ? publicUser(req.user) : null }))

  return { attachUser, requireUser, requireAdmin, router }
}
