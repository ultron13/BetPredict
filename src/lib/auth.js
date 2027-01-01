// Account API client (server/auth.mjs). Every state-changing call sends the CSRF header.
import { readProblem } from '../../shared/problem.mjs'

/**
 * The signed-in account as the server describes it (server/auth.mjs `publicUser` and `userView`).
 * @typedef {{ id: string, email: string, role?: string, mfaEnabled?: boolean, mfaRecoveryLeft?: number,
 *   adminMfaRequired?: boolean, termsDue?: 'first' | 'changed', createdAt?: string, excludedUntil?: string,
 *   spendLimit?: import('../../shared/spend-limit.mjs').SpendLimit }} AuthUser
 */

export class AuthError extends Error {
  /** @param {string} code @param {string} message @param {string | null} [field] the form field it concerns */
  constructor(code, message, field = null) {
    super(message)
    this.code = code
    /** @type {string | null} */
    this.field = field
  }
}

/** @type {Record<string, string>} */
const MESSAGES = {
  network: 'Could not reach the server. Check your connection and try again.',
  rate_limited: 'Too many sign-in attempts. Wait a few minutes and try again.',
  server: 'Something went wrong on our side. Try again in a moment.',
}

/** @param {string} method @param {string} path @param {Record<string, unknown>} [body] */
async function send(method, path, body) {
  let res
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Requested-With': 'BetPredict' },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new AuthError('network', MESSAGES.network)
  }
  if (res.status === 204) return null
  const data = await res.json().catch(() => null)
  if (res.ok && data) return data
  // The API's problem document (shared/problem.mjs): the code from `type`, the text from `detail`
  // (iteration 77: the legacy `error`/`message` members are no longer sent).
  const problem = readProblem(data)
  const code = problem.code || (res.status === 429 ? 'rate_limited' : 'server')
  const field = data && typeof data === 'object' && typeof data.field === 'string' ? data.field : null
  throw new AuthError(code, problem.message || MESSAGES[code] || MESSAGES.server, field)
}
const post = (/** @type {string} */ path, /** @type {Record<string, unknown> | undefined} */ body = undefined) => send('POST', path, body)

/**
 * The signed-in user: { available: true, user } (user null when signed out), or
 * { available: false } when the account service cannot be reached (static hosting,
 * API down), in which case the UI hides account features. `breakUntil`: a self-exclusion
 * break this browser carries while signed out (server/auth.mjs BREAK_COOKIE).
 * `unreachable`: there are accounts, but the server could not answer, so who is signed in is not known.
 * @param {{ signal?: AbortSignal }} [opts]
 * @returns {Promise<{ available: boolean, unreachable?: boolean, user?: AuthUser | null, breakUntil?: string | null }>}
 */
export async function fetchMe({ signal } = {}) {
  try {
    // /session answers 200 with user null when signed out (no failed request in the console).
    const res = await fetch('/api/auth/session', { signal, credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } })
    if (res.status === 401) return { available: true, user: null }
    if (res.status >= 500 || res.status === 429) return { available: false, unreachable: true }
    const type = res.headers.get('content-type') || ''
    if (!res.ok || !type.includes('json')) return { available: false }
    const data = await res.json()
    return { available: true, user: data.user ?? null, breakUntil: typeof data.breakUntil === 'string' ? data.breakUntil : null }
  } catch {
    return { available: false, unreachable: true }
  }
}

/** With two-step sign-in on, the first call (no code) fails with code `mfa_required` (B-31-b-2). */
/** @param {string} email @param {string} password @param {string} [code] @returns {Promise<AuthUser>} */
export const login = async (email, password, code) => (await post('/api/auth/login', code ? { email, password, code } : { email, password })).user
/** `acceptTerms`: the version of the terms accepted, once they are published (AuthDialog). */
/** @param {string} email @param {string} password @param {string} [acceptTerms] @returns {Promise<AuthUser>} */
export const register = async (email, password, acceptTerms) => (await post('/api/auth/register', { email, password, acceptTerms })).user
export const logout = () => post('/api/auth/logout')
/** B-21: needs the current password; other sessions end, this one is renewed. */
/** @param {string} currentPassword @param {string} newPassword @returns {Promise<AuthUser>} */
export const changePassword = async (currentPassword, newPassword) => (await post('/api/auth/password', { currentPassword, newPassword })).user
/** Needs the password, and a code with two-step sign-in on; other sessions end, this one is renewed. */
/** @param {string} email @param {string} password @param {string} [code] @returns {Promise<AuthUser>} */
export const changeEmail = async (email, password, code) => (await post('/api/auth/email', code ? { email, password, code } : { email, password })).user
/** B-22: deletes the account and everything saved to it. */
/** @param {string} password */
export const deleteAccount = (password) => send('DELETE', '/api/auth/me', { password })
/** The person's own monthly limit: set, removed, or looked at again. */
/** @param {{ amount: number, currency: string } | { remove: true } | { reviewed: true }} change @returns {Promise<AuthUser>} */
export const setSpendLimit = async (change) => (await post('/api/auth/spend-limit', change)).user
/** Everything stored about the account, without its secrets (server/account-export.mjs). */
/** @param {string} password @returns {Promise<Record<string, unknown>>} */
export const exportAccount = (password) => post('/api/auth/export', { password })
/** B-31-b-2: two-step sign-in. setup → { secret, uri }; enable → the 8 recovery codes, shown once. */
/** @param {string} password */
export const mfaSetup = (password) => post('/api/auth/mfa/setup', { password })
/** @param {string} code @returns {Promise<string[]>} */
export const mfaEnable = async (code) => (await post('/api/auth/mfa/enable', { code })).recoveryCodes
/** @param {string} password @param {string} code @returns {Promise<AuthUser>} */
export const mfaDisable = async (password, code) => (await post('/api/auth/mfa/disable', { password, code })).user
/** B-41: 8 new recovery codes, replacing the old ones; also the account with its new count. */
/** @param {string} password @param {string} code @returns {Promise<{ recoveryCodes: string[], user: AuthUser }>} */
export const mfaRenewRecovery = (password, code) => post('/api/auth/mfa/recovery', { password, code })
