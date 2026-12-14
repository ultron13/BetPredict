// Account API client (server/auth.mjs). Every state-changing call sends the CSRF header.

export class AuthError extends Error {
  constructor(code, message, field = null) {
    super(message)
    this.code = code
    this.field = field
  }
}

const MESSAGES = {
  network: 'Could not reach the server. Check your connection and try again.',
  rate_limited: 'Too many sign-in attempts. Wait a few minutes and try again.',
  server: 'Something went wrong on our side. Try again in a moment.',
}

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
  const code = data?.error || (res.status === 429 ? 'rate_limited' : 'server')
  throw new AuthError(code, data?.message || MESSAGES[code] || MESSAGES.server, data?.field ?? null)
}
const post = (path, body) => send('POST', path, body)

/**
 * The signed-in user: { available: true, user } (user null when signed out), or
 * { available: false } when the account service cannot be reached (static hosting,
 * API down), in which case the UI hides account features.
 * @param {{ signal?: AbortSignal }} [opts]
 */
export async function fetchMe({ signal } = {}) {
  try {
    // /session answers 200 with user null when signed out (no failed request in the console).
    const res = await fetch('/api/auth/session', { signal, credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } })
    if (res.status === 401) return { available: true, user: null }
    const type = res.headers.get('content-type') || ''
    if (!res.ok || !type.includes('json')) return { available: false }
    const data = await res.json()
    return { available: true, user: data.user ?? null }
  } catch {
    return { available: false }
  }
}

/** With two-step sign-in on, the first call (no code) fails with code `mfa_required` (B-31-b-2). */
export const login = async (email, password, code) => (await post('/api/auth/login', code ? { email, password, code } : { email, password })).user
export const register = async (email, password) => (await post('/api/auth/register', { email, password })).user
export const logout = () => post('/api/auth/logout')
/** B-21: needs the current password; other sessions end, this one is renewed. */
export const changePassword = async (currentPassword, newPassword) => (await post('/api/auth/password', { currentPassword, newPassword })).user
/** B-22: deletes the account and everything saved to it. */
export const deleteAccount = (password) => send('DELETE', '/api/auth/me', { password })
/** B-31-b-2: two-step sign-in. setup → { secret, uri }; enable → the 8 recovery codes, shown once. */
export const mfaSetup = (password) => post('/api/auth/mfa/setup', { password })
export const mfaEnable = async (code) => (await post('/api/auth/mfa/enable', { code })).recoveryCodes
export const mfaDisable = async (password, code) => (await post('/api/auth/mfa/disable', { password, code })).user
/** B-41: 8 new recovery codes, replacing the old ones; also the account with its new count. */
export const mfaRenewRecovery = (password, code) => post('/api/auth/mfa/recovery', { password, code })
