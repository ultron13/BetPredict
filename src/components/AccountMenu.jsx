// Account entry in the top bar: "Sign in" opens the sign-in / create-account dialog;
// when signed in, a menu shows the account and signs out. Hidden when the account
// service is unavailable (static hosting), so nothing on screen does nothing.
import { useEffect, useId, useRef, useState } from 'react'
import { LogIn, LogOut, UserRound, X } from 'lucide-react'
import { useAuth } from '../hooks/useAuth.js'
import { useFocusTrap } from '../hooks/useFocusTrap.js'
import { IconButton, ICON } from './ui.jsx'

const MIN_PASSWORD = 10

/** Mounted only while open, so each opening starts from a clean form. */
export function AuthDialog({ onClose, initialMode = 'signin' }) {
  const auth = useAuth()
  const ref = useRef(null)
  const id = useId()
  const [mode, setMode] = useState(initialMode)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null) // { field, message }
  const [busy, setBusy] = useState(false)
  useFocusTrap(ref, true, onClose)

  const signup = mode === 'signup'
  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    if (signup && password.length < MIN_PASSWORD) { setError({ field: 'password', message: `Use a password of at least ${MIN_PASSWORD} characters.` }); return }
    setBusy(true)
    setError(null)
    try {
      await (signup ? auth.signUp(email, password) : auth.signIn(email, password))
      onClose()
    } catch (err) {
      setError({ field: err.field ?? null, message: err.message })
    } finally {
      setBusy(false)
    }
  }
  const errId = `${id}-error`
  const hintId = `${id}-hint`
  const described = (f) => {
    const bad = error && (error.field === f || (!error.field && f === 'password'))
    const ids = [f === 'password' && signup ? hintId : null, bad ? errId : null].filter(Boolean).join(' ')
    return { ...(bad ? { 'aria-invalid': true } : {}), ...(ids ? { 'aria-describedby': ids } : {}) }
  }

  return (
    <div className="palette-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} ref={ref}>
        <header className="auth-head">
          <h2 id={`${id}-title`}>{signup ? 'Create an account' : 'Sign in'}</h2>
          <IconButton icon={X} label="Close" onClick={onClose} />
        </header>
        <p className="auth-lede">
          {signup
            ? 'An account keeps your saved accumulators and assistant conversations on the server. Browsing and the builder work without one.'
            : 'Sign in to keep your accumulators and conversations across devices.'}
        </p>
        <form onSubmit={submit} noValidate>
          <label className="auth-field">
            <span>Email</span>
            <input type="email" autoComplete="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} {...described('email')} />
          </label>
          <label className="auth-field">
            <span>Password</span>
            <input
              type="password" autoComplete={signup ? 'new-password' : 'current-password'} required minLength={signup ? MIN_PASSWORD : undefined}
              value={password} onChange={(e) => setPassword(e.target.value)} {...described('password')}
            />
          </label>
          {signup && <small id={hintId} className="muted auth-hint">At least {MIN_PASSWORD} characters.</small>}
          {error && <p id={errId} role="alert" className="auth-error">{error.message}</p>}
          <button type="submit" className="btn btn--primary auth-submit" disabled={busy}>
            {busy ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}
          </button>
        </form>
        <p className="auth-switch">
          {signup ? 'Already have an account?' : 'New to BetPredict?'}{' '}
          <button type="button" className="btn btn--ghost" onClick={() => { setMode(signup ? 'signin' : 'signup'); setError(null) }}>
            {signup ? 'Sign in' : 'Create an account'}
          </button>
        </p>
        <p className="auth-note muted">18+ only. BetPredict is an analytics tool, not a bookmaker: it never places bets.</p>
      </div>
    </div>
  )
}

export default function AccountMenu() {
  const auth = useAuth()
  const [dialog, setDialog] = useState(false)
  const [menu, setMenu] = useState(false)
  const menuRef = useRef(null)
  const menuId = useId()
  useEffect(() => {
    if (!menu) return undefined
    const away = (e) => { if (!menuRef.current?.contains(e.target)) setMenu(false) }
    const esc = (e) => { if (e.key === 'Escape') setMenu(false) }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc) }
  }, [menu])

  if (!auth || auth.status !== 'ready' || !auth.available) return null
  if (!auth.user) {
    return (
      <>
        <button type="button" className="btn account-signin" onClick={() => setDialog(true)}>
          <LogIn {...ICON} /> <span className="account-label">Sign in</span>
        </button>
        {dialog && <AuthDialog onClose={() => setDialog(false)} />}
      </>
    )
  }
  return (
    <div className="account" ref={menuRef}>
      <IconButton icon={UserRound} label={`Account: ${auth.user.email}`} aria-expanded={menu} aria-controls={menuId} active={menu} onClick={() => setMenu((o) => !o)} />
      {menu && (
        <div className="account-menu" id={menuId}>
          <p className="account-email">{auth.user.email}</p>
          <p className="muted account-role">{auth.user.role === 'admin' ? 'Administrator' : 'Member'}</p>
          <button type="button" className="btn" onClick={async () => { setMenu(false); try { await auth.signOut() } catch { /* the session ends server-side on expiry */ } }}>
            <LogOut {...ICON} /> Sign out
          </button>
        </div>
      )}
    </div>
  )
}
