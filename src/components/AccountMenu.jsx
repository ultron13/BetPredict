// Account entry in the top bar: "Sign in" opens the sign-in / create-account dialog;
// when signed in, a menu shows the account and signs out. Hidden when the account
// service is unavailable (static hosting), so nothing on screen does nothing.
import { useEffect, useId, useRef, useState } from 'react'
import { LogIn, LogOut, Settings, UserRound, X } from 'lucide-react'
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
  const [code, setCode] = useState('')
  const [step, setStep] = useState('password') // 'code' once the server asks for a second step (B-31-b-2)
  const [error, setError] = useState(null) // { field, message }
  const [busy, setBusy] = useState(false)
  useFocusTrap(ref, true, onClose)

  const signup = mode === 'signup'
  const codeStep = !signup && step === 'code'
  // B-43: focus the code field when the step appears. autoFocus is not enough: the submit button
  // is disabled while waiting, so focus falls to <body> after a mouse submit.
  const codeRef = useRef(null)
  useEffect(() => { if (codeStep) codeRef.current?.focus() }, [codeStep])
  const restart = () => { setStep('password'); setPassword(''); setCode(''); setError(null) }
  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    if (signup && password.length < MIN_PASSWORD) { setError({ field: 'password', message: `Use a password of at least ${MIN_PASSWORD} characters.` }); return }
    setBusy(true)
    setError(null)
    try {
      await (signup ? auth.signUp(email, password) : auth.signIn(email, password, codeStep ? code.trim() : undefined))
      onClose()
    } catch (err) {
      // The second step is not an error: the password was right and a code is needed.
      if (err.code === 'mfa_required') { setStep('code'); setError(null); return }
      setError({ field: err.field ?? (err.code === 'invalid_code' ? 'code' : null), message: err.message })
    } finally {
      setBusy(false)
    }
  }
  const errId = `${id}-error`
  const hintId = `${id}-hint`
  const described = (f) => {
    const bad = error && (error.field === f || (!error.field && f === (codeStep ? 'code' : 'password')))
    const ids = [f === 'password' && signup ? hintId : null, f === 'code' ? `${id}-code-hint` : null, bad ? errId : null].filter(Boolean).join(' ')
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
          {codeStep ? (
            <>
              <p className="auth-hint" id={`${id}-code-hint`}>Enter the 6-digit code from your authenticator app, or one of your recovery codes.</p>
              {/* keyed: a new input, never the password field reused with its value and focus */}
              <label className="auth-field" key="code">
                <span>Authentication code</span>
                <input
                  ref={codeRef} type="text" autoComplete="one-time-code" autoCapitalize="off" spellCheck={false} required
                  value={code} onChange={(e) => setCode(e.target.value)} {...described('code')}
                />
              </label>
            </>
          ) : (<>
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
          </>)}
          {error && <p id={errId} role="alert" className="auth-error">{error.message}</p>}
          <button type="submit" className="btn btn--primary auth-submit" disabled={busy}>
            {busy ? 'Please wait…' : signup ? 'Create account' : codeStep ? 'Verify' : 'Sign in'}
          </button>
        </form>
        {codeStep ? (
          <p className="auth-switch">
            <button type="button" className="btn btn--ghost" onClick={restart}>Use a different account</button>
          </p>
        ) : (
        <p className="auth-switch">
          {signup ? 'Already have an account?' : 'New to BetPredict?'}{' '}
          <button type="button" className="btn btn--ghost" onClick={() => { setMode(signup ? 'signin' : 'signup'); setError(null) }}>
            {signup ? 'Sign in' : 'Create an account'}
          </button>
        </p>
        )}
        <p className="auth-note muted">18+ only. BetPredict is an analytics tool, not a bookmaker: it never places bets.</p>
      </div>
    </div>
  )
}

/** Change password and delete account (B-21, B-22). Mounted only while open. */
export function AccountSettingsDialog({ onClose }) {
  const auth = useAuth()
  const ref = useRef(null)
  const id = useId()
  useFocusTrap(ref, true, onClose)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [pwError, setPwError] = useState(null) // { field, message }
  const [pwDone, setPwDone] = useState(false)
  const [pwBusy, setPwBusy] = useState(false)
  const [confirm, setConfirm] = useState('')
  const [understood, setUnderstood] = useState(false)
  const [delError, setDelError] = useState(null)
  const [delBusy, setDelBusy] = useState(false)

  const changePassword = async (e) => {
    e.preventDefault()
    if (pwBusy) return
    setPwDone(false)
    if (next.length < MIN_PASSWORD) { setPwError({ field: 'newPassword', message: `Use a new password of at least ${MIN_PASSWORD} characters.` }); return }
    setPwBusy(true)
    setPwError(null)
    try {
      await auth.changePassword(current, next)
      setCurrent('')
      setNext('')
      setPwDone(true)
    } catch (err) {
      setPwError({ field: err.field ?? 'currentPassword', message: err.message })
    } finally {
      setPwBusy(false)
    }
  }
  const deleteAccount = async (e) => {
    e.preventDefault()
    if (delBusy || !understood || !confirm) return
    setDelBusy(true)
    setDelError(null)
    try {
      await auth.deleteAccount(confirm)
      onClose()
    } catch (err) {
      setDelError(err.message)
      setDelBusy(false)
    }
  }
  const pwErrId = `${id}-pw-error`
  const invalid = (f) => (pwError?.field === f ? { 'aria-invalid': true, 'aria-describedby': pwErrId } : {})

  return (
    <div className="palette-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} ref={ref}>
        <header className="auth-head">
          <h2 id={`${id}-title`}>Account settings</h2>
          <IconButton icon={X} label="Close" onClick={onClose} />
        </header>
        <p className="auth-lede">Signed in as {auth.user?.email}.</p>

        <form onSubmit={changePassword} noValidate aria-labelledby={`${id}-pw`}>
          <h3 id={`${id}-pw`} className="auth-section">Change password</h3>
          {/* Lets password managers file the new password under this account. */}
          <input type="text" name="username" autoComplete="username" value={auth.user?.email ?? ''} readOnly hidden />
          <label className="auth-field">
            <span>Current password</span>
            <input type="password" autoComplete="current-password" autoFocus value={current} onChange={(e) => setCurrent(e.target.value)} {...invalid('currentPassword')} />
          </label>
          <label className="auth-field">
            <span>New password</span>
            <input type="password" autoComplete="new-password" minLength={MIN_PASSWORD} value={next} onChange={(e) => setNext(e.target.value)} {...invalid('newPassword')} />
          </label>
          <small className="muted auth-hint">At least {MIN_PASSWORD} characters. You stay signed in here; other devices are signed out.</small>
          {pwError && <p id={pwErrId} role="alert" className="auth-error">{pwError.message}</p>}
          {pwDone && <p role="status" className="auth-ok">Password changed. Other devices have been signed out.</p>}
          <button type="submit" className="btn btn--primary auth-submit" disabled={pwBusy}>{pwBusy ? 'Please wait…' : 'Change password'}</button>
        </form>

        <TwoStepSection />

        <form onSubmit={deleteAccount} noValidate aria-labelledby={`${id}-del`} className="auth-danger">
          <h3 id={`${id}-del`} className="auth-section">Delete account</h3>
          <input type="text" name="username" autoComplete="username" value={auth.user?.email ?? ''} readOnly hidden />
          <p className="muted">This removes your account, your saved and tracked accumulators, and your assistant conversations from BetPredict. It cannot be undone.</p>
          <label className="auth-field">
            <span>Password to confirm</span>
            <input type="password" autoComplete="current-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} {...(delError ? { 'aria-invalid': true } : {})} />
          </label>
          <label className="auth-check">
            <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
            <span>I understand this cannot be undone</span>
          </label>
          {delError && <p role="alert" className="auth-error">{delError}</p>}
          <button type="submit" className="btn btn--danger auth-submit" disabled={delBusy || !understood || !confirm}>{delBusy ? 'Please wait…' : 'Delete my account'}</button>
        </form>
      </div>
    </div>
  )
}

/** "JBSWY3DP…" → "JBSW Y3DP …", easier to type into an authenticator app. */
const groupSecret = (s) => (s.match(/.{1,4}/g) ?? []).join(' ')

/**
 * Two-step sign-in (B-31-b-2): set up (password → secret and first code → recovery codes, shown
 * once) or turn off (password and a code). The server checks everything; this only guides.
 */
function TwoStepSection() {
  const auth = useAuth()
  const id = useId()
  const on = Boolean(auth.user?.mfaEnabled)
  const [stage, setStage] = useState(null) // null | { secret, uri } while confirming | { codes, renewed? } once on
  const [renewing, setRenewing] = useState(false) // B-41: the new-codes form is open
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const errId = `${id}-error`
  const invalid = error ? { 'aria-invalid': true, 'aria-describedby': errId } : {}
  // B-43: each step replaces the control that had focus, so move focus to the new content.
  const headingRef = useRef(null)
  const listRef = useRef(null)
  const focusNext = useRef(null) // 'list' | 'heading', applied after the next render
  useEffect(() => {
    const target = focusNext.current === 'list' ? listRef.current : focusNext.current === 'heading' ? headingRef.current : null
    focusNext.current = null
    target?.focus()
  })
  const run = async (e, fn) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  const setUp = (e) => run(e, async () => {
    const r = await auth.mfaSetup(password)
    setPassword('')
    setStage({ secret: r.secret, uri: r.uri })
  })
  const turnOn = (e) => run(e, async () => {
    const codes = await auth.mfaEnable(code.trim())
    setCode('')
    focusNext.current = 'list'
    setStage({ codes })
  })
  const renew = (e) => run(e, async () => {
    const codes = await auth.mfaRenewRecovery(password, code.trim())
    setPassword('')
    setCode('')
    setRenewing(false)
    focusNext.current = 'list'
    setStage({ codes, renewed: true })
  })
  const turnOff = (e) => run(e, async () => {
    await auth.mfaDisable(password, code.trim())
    setPassword('')
    setCode('')
    focusNext.current = 'heading'
  })
  const err = error && <p id={errId} role="alert" className="auth-error">{error}</p>

  let body
  if (stage?.codes) {
    body = (
      <>
        <p role="status" className="auth-ok">{stage.renewed ? 'New recovery codes made. Your old codes no longer work.' : 'Two-step sign-in is on.'}</p>
        <p className="muted">Save these recovery codes somewhere safe, such as a password manager. Each one signs you in once if you lose your phone. They are not shown again.</p>
        <ul className="mfa-codes" aria-label="Recovery codes" tabIndex={-1} ref={listRef}>{stage.codes.map((c) => <li key={c}><code>{c}</code></li>)}</ul>
        <button type="button" className="btn btn--primary auth-submit" onClick={() => { focusNext.current = 'heading'; setStage(null) }}>I have saved these codes</button>
      </>
    )
  } else if (stage?.secret) {
    body = (
      <form onSubmit={turnOn} noValidate>
        <p className="muted">Add BetPredict to an authenticator app (such as 1Password, Google Authenticator or Aegis) with this key, then enter the code it shows.</p>
        <p><code className="mfa-secret">{groupSecret(stage.secret)}</code></p>
        <p><a href={stage.uri}>Open in an authenticator app</a></p>
        <label className="auth-field">
          <span>Code from the app</span>
          <input type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus value={code} onChange={(e) => setCode(e.target.value)} {...invalid} />
        </label>
        {err}
        <button type="submit" className="btn btn--primary auth-submit" disabled={busy || !code.trim()}>{busy ? 'Please wait…' : 'Turn on'}</button>
        <button type="button" className="btn btn--ghost" onClick={() => { focusNext.current = 'heading'; setStage(null); setCode(''); setError(null) }}>Cancel</button>
      </form>
    )
  } else if (on && renewing) {
    body = (
      <form onSubmit={renew} noValidate>
        <input type="text" name="username" autoComplete="username" value={auth.user?.email ?? ''} readOnly hidden />
        <p className="muted">You get 8 new codes. Every code you have now stops working.</p>
        <label className="auth-field">
          <span>Password</span>
          <input type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} {...invalid} />
        </label>
        <label className="auth-field">
          <span>Code or recovery code</span>
          <input type="text" autoComplete="one-time-code" autoCapitalize="off" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} {...invalid} />
        </label>
        {err}
        <button type="submit" className="btn btn--primary auth-submit" disabled={busy || !password || !code.trim()}>{busy ? 'Please wait…' : 'Make new recovery codes'}</button>
        <button type="button" className="btn btn--ghost" onClick={() => { focusNext.current = 'heading'; setRenewing(false); setPassword(''); setCode(''); setError(null) }}>Cancel</button>
      </form>
    )
  } else if (on) {
    const left = auth.user?.mfaRecoveryLeft
    body = (
      <>
      {left != null && (
        <p className={left <= 2 ? 'auth-error' : 'muted'}>
          {left === 0 ? 'You have no recovery codes left.' : `Recovery codes left: ${left} of 8.`}{' '}
          <button type="button" className="btn btn--ghost" onClick={() => { setError(null); setPassword(''); setCode(''); setRenewing(true) }}>Get new recovery codes</button>
        </p>
      )}
      <form onSubmit={turnOff} noValidate>
        <input type="text" name="username" autoComplete="username" value={auth.user?.email ?? ''} readOnly hidden />
        <label className="auth-field">
          <span>Password to turn off</span>
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} {...invalid} />
        </label>
        <label className="auth-field">
          <span>Code or recovery code</span>
          <input type="text" autoComplete="one-time-code" autoCapitalize="off" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} {...invalid} />
        </label>
        {err}
        <button type="submit" className="btn auth-submit" disabled={busy || !password || !code.trim()}>{busy ? 'Please wait…' : 'Turn off two-step sign-in'}</button>
      </form>
      </>
    )
  } else {
    body = (
      <form onSubmit={setUp} noValidate>
        <input type="text" name="username" autoComplete="username" value={auth.user?.email ?? ''} readOnly hidden />
        <p className="muted">After your password, sign-in also asks for a code from an authenticator app on your phone. Recommended for administrators.</p>
        <label className="auth-field">
          <span>Password to set up</span>
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} {...invalid} />
        </label>
        {err}
        <button type="submit" className="btn btn--primary auth-submit" disabled={busy || !password}>{busy ? 'Please wait…' : 'Set up two-step sign-in'}</button>
      </form>
    )
  }
  return (
    <section aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="auth-section" tabIndex={-1} ref={headingRef}>Two-step sign-in</h3>
      <p className="muted">Status: <strong>{on ? 'On' : 'Off'}</strong></p>
      {body}
    </section>
  )
}

export default function AccountMenu() {
  const auth = useAuth()
  const [dialog, setDialog] = useState(false)
  const [menu, setMenu] = useState(false)
  const [settings, setSettings] = useState(false)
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
          <button type="button" className="btn" onClick={() => { setMenu(false); setSettings(true) }}>
            <Settings {...ICON} /> Account settings
          </button>
          <button type="button" className="btn" onClick={async () => { setMenu(false); try { await auth.signOut() } catch { /* the session ends server-side on expiry */ } }}>
            <LogOut {...ICON} /> Sign out
          </button>
        </div>
      )}
      {settings && <AccountSettingsDialog onClose={() => setSettings(false)} />}
    </div>
  )
}
