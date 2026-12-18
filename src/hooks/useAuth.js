// Account state for the app: who is signed in, and the actions that change it.
import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { changePassword as changePasswordApi, deleteAccount as deleteAccountApi, fetchMe, login, logout, mfaDisable as mfaDisableApi, mfaEnable as mfaEnableApi, mfaRenewRecovery as mfaRenewRecoveryApi, mfaSetup, register } from '../lib/auth.js'

export const AuthContext = createContext(null)
export const useAuth = () => useContext(AuthContext)

export function useAuthState() {
  const [state, setState] = useState({ status: 'loading', available: false, user: null })
  useEffect(() => {
    const ctrl = new AbortController()
    fetchMe({ signal: ctrl.signal }).then((r) => {
      if (!ctrl.signal.aborted) setState({ status: 'ready', available: r.available, user: r.user ?? null })
    })
    return () => ctrl.abort()
  }, [])
  const signIn = useCallback(async (email, password, code) => {
    const user = await login(email, password, code)
    setState((s) => ({ ...s, user }))
    return user
  }, [])
  const signUp = useCallback(async (email, password) => {
    const user = await register(email, password)
    setState((s) => ({ ...s, user }))
    return user
  }, [])
  const signOut = useCallback(async () => {
    await logout()
    setState((s) => ({ ...s, user: null }))
  }, [])
  const changePassword = useCallback(async (current, next) => {
    const user = await changePasswordApi(current, next)
    setState((s) => ({ ...s, user }))
    return user
  }, [])
  const deleteAccount = useCallback(async (password) => {
    await deleteAccountApi(password)
    setState((s) => ({ ...s, user: null }))
  }, [])
  const mfaEnable = useCallback(async (code) => {
    const codes = await mfaEnableApi(code)
    // On, it also satisfies ADMIN_REQUIRE_MFA: drop the flag so the admin page opens without a reload.
    setState((s) => {
      if (!s.user) return s
      const { adminMfaRequired: _cleared, ...user } = s.user
      return { ...s, user: { ...user, mfaEnabled: true, mfaRecoveryLeft: codes.length } }
    })
    return codes
  }, [])
  const mfaDisable = useCallback(async (password, code) => {
    const user = await mfaDisableApi(password, code)
    setState((s) => ({ ...s, user }))
    return user
  }, [])
  const mfaRenewRecovery = useCallback(async (password, code) => {
    const { recoveryCodes, user } = await mfaRenewRecoveryApi(password, code)
    setState((s) => ({ ...s, user }))
    return recoveryCodes
  }, [])
  // The account as the server last returned it, for actions that live in lazily loaded code
  // (the self-exclusion form, components/SelfExclusion.jsx).
  const setUser = useCallback((user) => setState((s) => ({ ...s, user })), [])
  return { ...state, setUser, signIn, signUp, signOut, changePassword, deleteAccount, mfaSetup, mfaEnable, mfaDisable, mfaRenewRecovery }
}
