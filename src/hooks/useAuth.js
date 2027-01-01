// Account state for the app: who is signed in, and the actions that change it.
import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { changePassword as changePasswordApi, deleteAccount as deleteAccountApi, fetchMe, login, logout, mfaDisable as mfaDisableApi, mfaEnable as mfaEnableApi, mfaRenewRecovery as mfaRenewRecoveryApi, mfaSetup, register } from '../lib/auth.js'
import { BREAK_EVENT } from '../lib/api.js'

/**
 * @typedef {import('../lib/auth.js').AuthUser} AuthUser
 * @typedef {ReturnType<typeof useAuthState>} AuthState
 */

/** Null outside the provider (tests render pages without one). */
export const AuthContext = createContext(/** @type {AuthState | null} */ (null))
export const useAuth = () => useContext(AuthContext)

/**
 * Whether the account's saved accumulators are missing because the server did not answer, so an empty list
 * must not read as "none" (iteration 201).
 * @param {{ sync?: { status: string } | null } | null | undefined} slip
 */
export const useAccountAway = (slip) => Boolean(useAuth()?.unreachable) || slip?.sync?.status === 'error'

export const BREAK_KEY = 'betpredict.break'
/** How often an account that could not be reached is asked for again. */
const RETRY_MS = 30_000
/** The break this browser last knew of, while it still runs. */
function storedBreak() {
  try {
    const until = window.localStorage.getItem(BREAK_KEY)
    return until && Date.parse(until) > Date.now() ? until : null
  } catch { return null }
}

export function useAuthState() {
  // `breakUntil`: a self-exclusion break this browser keeps while signed out (owner decision,
  // 2026-12-20). The server sets it on load; signing out or deleting the account during a
  // break carries the account's break over to it, as the server's cookie does (the server's
  // own value, the later one, applies from the next load).
  // The remembered break holds from the first paint: with a slow answer the matches showed until it
  // came (iteration 149). An answer that there is none lifts it.
  const [state, setState] = useState(() => /** @type {{ status: string, available: boolean, unreachable?: boolean, user: AuthUser | null, breakUntil: string | null }} */ ({ status: 'loading', available: false, user: null, breakUntil: storedBreak() }))
  // Raised to ask the server again: a break started in another tab or on another device (iteration 190).
  const [asked, setAsked] = useState(0)
  const recheck = useCallback(() => setAsked((n) => n + 1), [])
  useEffect(() => {
    const ctrl = new AbortController()
    fetchMe({ signal: ctrl.signal }).then((r) => {
      if (ctrl.signal.aborted) return
      // The server cannot be asked (offline, or down): saved matches must not get round a break (iteration 148).
      // Asked again without an answer: what is known stands (iteration 198).
      setState((s) => (s.available && !r.available ? s : { status: 'ready', available: r.available, unreachable: Boolean(r.unreachable), user: r.user ?? null, breakUntil: r.available ? r.breakUntil ?? null : storedBreak() }))
    })
    return () => ctrl.abort()
  }, [asked])
  // Not known to be signed out: asked again until the server answers (iteration 201).
  useEffect(() => {
    if (!state.unreachable) return undefined
    const t = setInterval(() => { if (!document.hidden) recheck() }, RETRY_MS)
    window.addEventListener('online', recheck)
    return () => { clearInterval(t); window.removeEventListener('online', recheck) }
  }, [state.unreachable, recheck])
  const onBreak = state.user?.excludedUntil ?? state.breakUntil
  // Any request refused for a break this tab does not know of, or one another tab noted down.
  const knowsNone = state.status === 'ready' && !onBreak
  useEffect(() => {
    if (!knowsNone) return undefined
    const noted = (/** @type {StorageEvent} */ e) => { if (e.key === BREAK_KEY) recheck() }
    window.addEventListener(BREAK_EVENT, recheck)
    window.addEventListener('storage', noted)
    return () => { window.removeEventListener(BREAK_EVENT, recheck); window.removeEventListener('storage', noted) }
  }, [knowsNone, recheck])
  useEffect(() => {
    if (!state.available) return
    try {
      if (onBreak) window.localStorage.setItem(BREAK_KEY, onBreak)
      else window.localStorage.removeItem(BREAK_KEY)
    } catch { /* storage off: nothing is saved to open offline either */ }
  }, [state.available, onBreak])
  // The day the offline worker saved goes with the break, not only out of sight (iteration 203).
  useEffect(() => {
    if (onBreak) window.caches?.delete('bp-matches').catch(() => {})
  }, [onBreak])
  const signIn = useCallback(async (/** @type {string} */ email, /** @type {string} */ password, /** @type {string | undefined} */ code) => {
    const user = await login(email, password, code)
    setState((s) => ({ ...s, user }))
    return user
  }, [])
  const signUp = useCallback(async (/** @type {string} */ email, /** @type {string} */ password, /** @type {string | undefined} */ acceptTerms = undefined) => {
    const user = await register(email, password, acceptTerms)
    setState((s) => ({ ...s, user }))
    return user
  }, [])
  const signOut = useCallback(async () => {
    await logout()
    setState((s) => ({ ...s, user: null, breakUntil: s.user?.excludedUntil ?? s.breakUntil }))
  }, [])
  const changePassword = useCallback(async (/** @type {string} */ current, /** @type {string} */ next) => {
    const user = await changePasswordApi(current, next)
    setState((s) => ({ ...s, user }))
    return user
  }, [])
  const deleteAccount = useCallback(async (/** @type {string} */ password) => {
    await deleteAccountApi(password)
    setState((s) => ({ ...s, user: null, breakUntil: s.user?.excludedUntil ?? s.breakUntil }))
  }, [])
  const mfaEnable = useCallback(async (/** @type {string} */ code) => {
    const codes = await mfaEnableApi(code)
    // On, it also satisfies ADMIN_REQUIRE_MFA: drop the flag so the admin page opens without a reload.
    setState((s) => {
      if (!s.user) return s
      const { adminMfaRequired: _cleared, ...user } = s.user
      return { ...s, user: { ...user, mfaEnabled: true, mfaRecoveryLeft: codes.length } }
    })
    return codes
  }, [])
  const mfaDisable = useCallback(async (/** @type {string} */ password, /** @type {string} */ code) => {
    const user = await mfaDisableApi(password, code)
    setState((s) => ({ ...s, user }))
    return user
  }, [])
  const mfaRenewRecovery = useCallback(async (/** @type {string} */ password, /** @type {string} */ code) => {
    const { recoveryCodes, user } = await mfaRenewRecoveryApi(password, code)
    setState((s) => ({ ...s, user }))
    return recoveryCodes
  }, [])
  // The account as the server last returned it, for actions that live in lazily loaded code
  // (the self-exclusion form, components/SelfExclusion.jsx).
  const setUser = useCallback((/** @type {AuthUser | null} */ user) => setState((s) => ({ ...s, user })), [])
  return { ...state, recheck, setUser, signIn, signUp, signOut, changePassword, deleteAccount, mfaSetup, mfaEnable, mfaDisable, mfaRenewRecovery }
}
