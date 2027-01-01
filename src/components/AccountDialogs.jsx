// The sign-in, create-account and account-settings dialogs (two-step sign-in included).
// Loaded on first use (AccountMenu.jsx), so the main chunk carries only the top-bar button.
import { useEffect, useId, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { useAuth } from '../hooks/useAuth.js'
import { LEGAL_PUBLISHED, TERMS_VERSION } from '../../shared/pages.mjs'
import { useFocusTrap } from '../hooks/useFocusTrap.js'
import { useFocusAnswer } from '../hooks/useFocusAnswer.js'
import { changeEmail, exportAccount } from '../lib/auth.js'
import { downloadText } from '../lib/csv.js'
import { IconButton, ICON } from './ui.jsx'
import { TakeABreakSection } from './SelfExclusion.jsx'
import './account-dialogs.css'

const MIN_PASSWORD = 10

/**
 * A password box with a button that shows what was typed (AC-1, 2026-12-22). Sending the form
 * hides it again, so browsers treat it as a password and not as text to suggest later.
 * @param {{ label: string } & Omit<import('react').InputHTMLAttributes<HTMLInputElement>, 'type'>} props
 */
function PasswordField({ label, ...input }) {
  const id = useId()
  const ref = useRef(/** @type {HTMLInputElement | null} */ (null))
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const form = ref.current?.form
    const hide = () => setShown(false)
    form?.addEventListener('submit', hide)
    return () => form?.removeEventListener('submit', hide)
  }, [])
  return (
    <div className="auth-field">
      <label htmlFor={id}>{label}</label>
      <div className="auth-password">
        <input ref={ref} id={id} type={shown ? 'text' : 'password'} autoCapitalize="off" spellCheck={false} {...input} />
        <button type="button" className="btn" onClick={() => setShown((v) => !v)}>
          {shown ? 'Hide' : 'Show'} <span className="sr-only">{label.toLowerCase()}</span>
        </button>
      </div>
    </div>
  )
}

/**
 * What a failed request says: the API's error code, the field it blames and the message.
 * @param {unknown} err
 * @returns {{ code: string | null, field: string | null, message: string }}
 */
function failure(err) {
  const e = err && typeof err === 'object' ? /** @type {{ code?: unknown, field?: unknown }} */ (err) : {}
  return {
    code: typeof e.code === 'string' ? e.code : null,
    field: typeof e.field === 'string' ? e.field : null,
    message: err instanceof Error ? err.message : String(err),
  }
}

/** @typedef {import('react').FormEvent<HTMLFormElement>} Submit */
/** @typedef {{ field: string | null, message: string }} FieldError */

/**
 * Mounted only while open, so each opening starts from a clean form.
 * @param {{ onClose: () => void, initialMode?: 'signin' | 'signup' }} props
 */
export function AuthDialog({ onClose, initialMode = 'signin' }) {
  const auth = useAuth()
  const ref = useRef(/** @type {HTMLDivElement | null} */ (null))
  const id = useId()
  const [mode, setMode] = useState(initialMode)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [accepted, setAccepted] = useState(false)
  const [step, setStep] = useState('password') // 'code' once the server asks for a second step (B-31-b-2)
  const [error, setError] = useState(/** @type {FieldError | null} */ (null))
  const [busy, setBusy] = useState(false)
  useFocusTrap(ref, true, onClose)
  const formRef = useFocusAnswer(error)

  const signup = mode === 'signup'
  const codeStep = !signup && step === 'code'
  // B-43: focus the code field when the step appears. autoFocus is not enough: the submit button
  // is disabled while waiting, so focus falls to <body> after a mouse submit.
  const codeRef = useRef(/** @type {HTMLInputElement | null} */ (null))
  useEffect(() => { if (codeStep) codeRef.current?.focus() }, [codeStep])
  // Opened only under the auth provider: without one there is no account to sign in to.
  if (!auth) return null
  const restart = () => { setStep('password'); setPassword(''); setCode(''); setError(null) }
  const submit = async (/** @type {Submit} */ e) => {
    e.preventDefault()
    if (busy) return
    if (signup && password.length < MIN_PASSWORD) { setError({ field: 'password', message: `Use a password of at least ${MIN_PASSWORD} characters.` }); return }
    if (signup && LEGAL_PUBLISHED && !accepted) { setError({ field: 'acceptTerms', message: 'Tick the box to accept the terms of use.' }); return }
    setBusy(true)
    setError(null)
    try {
      await (signup ? auth.signUp(email, password, LEGAL_PUBLISHED ? TERMS_VERSION : undefined) : auth.signIn(email, password, codeStep ? code.trim() : undefined))
      onClose()
    } catch (err) {
      const f = failure(err)
      // The second step is not an error: the password was right and a code is needed.
      if (f.code === 'mfa_required') { setStep('code'); setError(null); return }
      setError({ field: f.field ?? (f.code === 'invalid_code' ? 'code' : null), message: f.message })
    } finally {
      setBusy(false)
    }
  }
  const errId = `${id}-error`
  const hintId = `${id}-hint`
  const described = (/** @type {string} */ f) => {
    const bad = error && (error.field === f || (!error.field && f === (codeStep ? 'code' : 'password')))
    const ids = [f === 'password' && signup ? hintId : null, f === 'code' ? `${id}-code-hint` : null, bad ? errId : null].filter(Boolean).join(' ')
    return { ...(bad ? { 'aria-invalid': true } : {}), ...(ids ? { 'aria-describedby': ids } : {}) }
  }

  return (
    <div className="palette-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} ref={ref}>
        <div className="auth-head">
          <h2 id={`${id}-title`}>{signup ? 'Create an account' : 'Sign in'}</h2>
          <IconButton icon={X} label="Close" onClick={onClose} />
        </div>
        <p className="auth-lede">
          {signup
            ? 'An account keeps your saved accumulators, your own calls and your assistant conversations on the server. Browsing and the builder work without one.'
            : 'Sign in to keep your accumulators and conversations across devices.'}
        </p>
        <form ref={formRef} onSubmit={submit} noValidate>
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
          <PasswordField label="Password" autoComplete={signup ? 'new-password' : 'current-password'} required minLength={signup ? MIN_PASSWORD : undefined} value={password} onChange={(e) => setPassword(e.target.value)} {...described('password')} />
          {signup && <small id={hintId} className="muted auth-hint">At least {MIN_PASSWORD} characters.</small>}
          {signup && LEGAL_PUBLISHED && (
            <div className="auth-check">
              <input id={`${id}-terms`} type="checkbox" required checked={accepted} onChange={(e) => setAccepted(e.target.checked)} {...described('acceptTerms')} />
              {/* Both open in a new tab, so what is typed here stays. */}
              <span><label htmlFor={`${id}-terms`}>I accept the terms of use.</label> Read the <a href="/terms" target="_blank" rel="noopener">terms of use</a> and the <a href="/privacy" target="_blank" rel="noopener">privacy page</a> (new tab).</span>
            </div>
          )}
          </>)}
          {error && <p id={errId} role="alert" className="auth-error">{error.message}</p>}
          <button type="submit" className="btn btn--primary auth-submit" aria-disabled={busy || undefined}>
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

/**
 * The break form on its own, for the support page (RG-2): Account settings opens on the password.
 * @param {{ onClose: () => void }} props
 */
export function TakeABreakDialog({ onClose }) {
  const ref = useRef(/** @type {HTMLDivElement | null} */ (null))
  const id = useId()
  useFocusTrap(ref, true, onClose)
  return (
    <div className="palette-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} ref={ref}>
        <div className="auth-head">
          <h2 id={`${id}-title`}>Take a break from BetPredict</h2>
          <IconButton icon={X} label="Close" onClick={onClose} />
        </div>
        <TakeABreakSection labelledBy={`${id}-title`} onStarted={onClose} />
      </div>
    </div>
  )
}

/**
 * Change password and delete account (B-21, B-22). Mounted only while open.
 * @param {{ onClose: () => void }} props
 */
export function AccountSettingsDialog({ onClose }) {
  const auth = useAuth()
  const ref = useRef(/** @type {HTMLDivElement | null} */ (null))
  const id = useId()
  useFocusTrap(ref, true, onClose)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [pwError, setPwError] = useState(/** @type {FieldError | null} */ (null))
  const [pwDone, setPwDone] = useState(false)
  const [pwBusy, setPwBusy] = useState(false)
  const [confirm, setConfirm] = useState('')
  const [understood, setUnderstood] = useState(false)
  const [delError, setDelError] = useState(/** @type {string | null} */ (null))
  const [delBusy, setDelBusy] = useState(false)
  const pwForm = useFocusAnswer(pwError ?? pwDone)
  const delForm = useFocusAnswer(delError)
  if (!auth) return null

  const changePassword = async (/** @type {Submit} */ e) => {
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
      const f = failure(err)
      setPwError({ field: f.field ?? 'currentPassword', message: f.message })
    } finally {
      setPwBusy(false)
    }
  }
  const deleteAccount = async (/** @type {Submit} */ e) => {
    e.preventDefault()
    if (delBusy || !understood || !confirm) return
    setDelBusy(true)
    setDelError(null)
    try {
      await auth.deleteAccount(confirm)
      onClose()
    } catch (err) {
      setDelError(failure(err).message)
      setDelBusy(false)
    }
  }
  const pwErrId = `${id}-pw-error`
  const invalid = (/** @type {string} */ f) => (pwError?.field === f ? { 'aria-invalid': true, 'aria-describedby': pwErrId } : {})

  return (
    <div className="palette-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} ref={ref}>
        <div className="auth-head">
          <h2 id={`${id}-title`}>Account settings</h2>
          <IconButton icon={X} label="Close" onClick={onClose} />
        </div>
        <p className="auth-lede">Signed in as {auth.user?.email}.</p>

        <form ref={pwForm} onSubmit={changePassword} noValidate aria-labelledby={`${id}-pw`}>
          <h3 id={`${id}-pw`} className="auth-section">Change password</h3>
          {/* Lets password managers file the new password under this account. */}
          <input type="text" name="username" autoComplete="username" value={auth.user?.email ?? ''} readOnly hidden />
          <PasswordField label="Current password" autoComplete="current-password" autoFocus value={current} onChange={(e) => setCurrent(e.target.value)} {...invalid('currentPassword')} />
          <PasswordField label="New password" autoComplete="new-password" minLength={MIN_PASSWORD} value={next} onChange={(e) => setNext(e.target.value)} {...invalid('newPassword')} />
          <small className="muted auth-hint">At least {MIN_PASSWORD} characters. You stay signed in here; other devices are signed out.</small>
          {pwError && <p id={pwErrId} role="alert" className="auth-error">{pwError.message}</p>}
          {pwDone && <p role="status" className="auth-ok">Password changed. Other devices have been signed out.</p>}
          <button type="submit" className="btn btn--primary auth-submit" aria-disabled={pwBusy || undefined}>{pwBusy ? 'Please wait…' : 'Change password'}</button>
        </form>

        <ChangeEmailSection />

        <TwoStepSection />

        <TakeABreakSection onStarted={onClose} />

        <DownloadDataSection />

        <form ref={delForm} onSubmit={deleteAccount} noValidate aria-labelledby={`${id}-del`} className="auth-danger">
          <h3 id={`${id}-del`} className="auth-section">Delete account</h3>
          <input type="text" name="username" autoComplete="username" value={auth.user?.email ?? ''} readOnly hidden />
          <p className="muted">This removes your account, your saved and tracked accumulators, your own calls, and your assistant conversations from BetPredict. It cannot be undone.</p>
          <PasswordField label="Password to confirm" autoComplete="current-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} {...(delError ? { 'aria-invalid': true } : {})} />
          <label className="auth-check">
            <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
            <span>I understand this cannot be undone</span>
          </label>
          {delError && <p role="alert" className="auth-error">{delError}</p>}
          <button type="submit" className="btn btn--danger auth-submit" disabled={!understood || !confirm} aria-disabled={delBusy || undefined}>{delBusy ? 'Please wait…' : 'Delete my account'}</button>
        </form>
      </div>
    </div>
  )
}

/** Change the account's email address (iteration 135). */
function ChangeEmailSection() {
  const auth = useAuth()
  const id = useId()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState(/** @type {FieldError | null} */ (null))
  const [done, setDone] = useState('')
  const [busy, setBusy] = useState(false)
  const form = useFocusAnswer(error ?? done)
  if (!auth?.user) return null
  const twoStep = Boolean(auth.user.mfaEnabled)
  const ready = Boolean(email.trim() && password && (!twoStep || code.trim()))
  const submit = async (/** @type {Submit} */ e) => {
    e.preventDefault()
    if (busy || !ready) return
    setBusy(true)
    setError(null)
    setDone('')
    try {
      const user = await changeEmail(email.trim(), password, twoStep ? code.trim() : undefined)
      auth.setUser(user)
      setEmail('')
      setPassword('')
      setDone(user.email)
    } catch (err) {
      const f = failure(err)
      setError({ field: f.field ?? null, message: f.message })
    } finally {
      setCode('') // a code works once, right or wrong
      setBusy(false)
    }
  }
  const invalid = (/** @type {string} */ f) => (error?.field === f ? { 'aria-invalid': true, 'aria-describedby': `${id}-error` } : {})
  return (
    <form ref={form} onSubmit={submit} noValidate aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="auth-section">Change email address</h3>
      <input type="text" name="username" autoComplete="username" value={auth.user.email} readOnly hidden />
      <p className="muted">You sign in with this address. Check it carefully: BetPredict does not send emails, so it cannot confirm the address for you. Other devices are signed out.</p>
      <label className="auth-field">
        <span>New email address</span>
        <input type="email" autoComplete="email" autoCapitalize="off" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} {...invalid('email')} />
      </label>
      <PasswordField label="Password to change email" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} {...invalid('password')} />
      {twoStep && (
        <label className="auth-field">
          <span>Code to change email</span>
          <input type="text" autoComplete="one-time-code" autoCapitalize="off" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} {...invalid('code')} />
        </label>
      )}
      {error && <p id={`${id}-error`} role="alert" className="auth-error">{error.message}</p>}
      {done && <p role="status" className="auth-ok">Email address changed. From now on, sign in with {done}.{twoStep && ' Your authenticator app may still show the old address; its codes keep working.'}</p>}
      <button type="submit" className="btn auth-submit" disabled={!ready} aria-disabled={busy || undefined}>{busy ? 'Please wait…' : 'Change email address'}</button>
    </form>
  )
}

/** "Download my data" (iteration 121): everything stored about the account, as a JSON file. */
function DownloadDataSection() {
  const auth = useAuth()
  const id = useId()
  const [password, setPassword] = useState('')
  const [error, setError] = useState(/** @type {string | null} */ (null))
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const form = useFocusAnswer(error ?? done)
  const submit = async (/** @type {Submit} */ e) => {
    e.preventDefault()
    if (busy || !password) return
    setBusy(true)
    setError(null)
    setDone(false)
    try {
      const data = await exportAccount(password)
      downloadText(`betpredict-my-data-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2), 'application/json')
      setPassword('')
      setDone(true)
    } catch (err) {
      setError(failure(err).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form ref={form} onSubmit={submit} noValidate aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="auth-section">Download my data</h3>
      <input type="text" name="username" autoComplete="username" value={auth?.user?.email ?? ''} readOnly hidden />
      <p className="muted">A file with what BetPredict stores about you: your account, sign-ins, saved and tracked accumulators, your own calls, and assistant conversations. It leaves out your password and sign-in codes. Keep it private.</p>
      <PasswordField label="Password to download" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} {...(error ? { 'aria-invalid': true, 'aria-describedby': `${id}-error` } : {})} />
      {error && <p id={`${id}-error`} role="alert" className="auth-error">{error}</p>}
      {done && <p role="status" className="auth-ok">Your data has been downloaded.</p>}
      <button type="submit" className="btn auth-submit" disabled={!password} aria-disabled={busy || undefined}>{busy ? 'Please wait…' : 'Download my data'}</button>
    </form>
  )
}

/** "JBSWY3DP…" → "JBSW Y3DP …", easier to type into an authenticator app. */
const groupSecret = (/** @type {string} */ s) => (s.match(/.{1,4}/g) ?? []).join(' ')

/**
 * Two-step sign-in (B-31-b-2): set up (password → secret and first code → recovery codes, shown
 * once) or turn off (password and a code). The server checks everything; this only guides.
 */
function TwoStepSection() {
  const auth = useAuth()
  const id = useId()
  const on = Boolean(auth?.user?.mfaEnabled)
  // null | { secret, uri } while confirming | { codes, renewed? } once on
  const [stage, setStage] = useState(/** @type {{ secret?: string, uri?: string, codes?: string[], renewed?: boolean } | null} */ (null))
  const [renewing, setRenewing] = useState(false) // B-41: the new-codes form is open
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState(/** @type {string | null} */ (null))
  const [busy, setBusy] = useState(false)
  const errId = `${id}-error`
  const invalid = error ? { 'aria-invalid': true, 'aria-describedby': errId } : {}
  // B-43: each step replaces the control that had focus, so move focus to the new content.
  const headingRef = useRef(/** @type {HTMLHeadingElement | null} */ (null))
  const listRef = useRef(/** @type {HTMLUListElement | null} */ (null))
  const focusNext = useRef(/** @type {'list' | 'heading' | 'error' | null} */ (null)) // applied after the next render
  useEffect(() => {
    const target = focusNext.current === 'list' ? listRef.current : focusNext.current === 'heading' ? headingRef.current
      : focusNext.current === 'error' ? /** @type {HTMLElement | null} */ (document.querySelector(`[aria-describedby="${errId}"]`)) : null
    focusNext.current = null
    target?.focus()
  })
  if (!auth) return null
  const run = async (/** @type {Submit} */ e, /** @type {() => Promise<void>} */ fn) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (err) {
      focusNext.current = 'error'
      setError(failure(err).message)
    } finally {
      setBusy(false)
    }
  }
  const setUp = (/** @type {Submit} */ e) => run(e, async () => {
    const r = await auth.mfaSetup(password)
    setPassword('')
    setStage({ secret: r.secret, uri: r.uri })
  })
  const turnOn = (/** @type {Submit} */ e) => run(e, async () => {
    const codes = await auth.mfaEnable(code.trim())
    setCode('')
    focusNext.current = 'list'
    setStage({ codes })
  })
  const renew = (/** @type {Submit} */ e) => run(e, async () => {
    const codes = await auth.mfaRenewRecovery(password, code.trim())
    setPassword('')
    setCode('')
    setRenewing(false)
    focusNext.current = 'list'
    setStage({ codes, renewed: true })
  })
  const turnOff = (/** @type {Submit} */ e) => run(e, async () => {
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
        <button type="submit" className="btn btn--primary auth-submit" disabled={!code.trim()} aria-disabled={busy || undefined}>{busy ? 'Please wait…' : 'Turn on'}</button>
        <button type="button" className="btn btn--ghost" onClick={() => { focusNext.current = 'heading'; setStage(null); setCode(''); setError(null) }}>Cancel</button>
      </form>
    )
  } else if (on && renewing) {
    body = (
      <form onSubmit={renew} noValidate>
        <input type="text" name="username" autoComplete="username" value={auth.user?.email ?? ''} readOnly hidden />
        <p className="muted">You get 8 new codes. Every code you have now stops working.</p>
        <PasswordField label="Password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} {...invalid} />
        <label className="auth-field">
          <span>Code or recovery code</span>
          <input type="text" autoComplete="one-time-code" autoCapitalize="off" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} {...invalid} />
        </label>
        {err}
        <button type="submit" className="btn btn--primary auth-submit" disabled={!password || !code.trim()} aria-disabled={busy || undefined}>{busy ? 'Please wait…' : 'Make new recovery codes'}</button>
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
        <PasswordField label="Password to turn off" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} {...invalid} />
        <label className="auth-field">
          <span>Code or recovery code</span>
          <input type="text" autoComplete="one-time-code" autoCapitalize="off" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} {...invalid} />
        </label>
        {err}
        <button type="submit" className="btn auth-submit" disabled={!password || !code.trim()} aria-disabled={busy || undefined}>{busy ? 'Please wait…' : 'Turn off two-step sign-in'}</button>
      </form>
      </>
    )
  } else {
    body = (
      <form onSubmit={setUp} noValidate>
        <input type="text" name="username" autoComplete="username" value={auth.user?.email ?? ''} readOnly hidden />
        <p className="muted">After your password, sign-in also asks for a code from an authenticator app on your phone. Recommended for administrators.</p>
        <PasswordField label="Password to set up" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} {...invalid} />
        {err}
        <button type="submit" className="btn btn--primary auth-submit" disabled={!password} aria-disabled={busy || undefined}>{busy ? 'Please wait…' : 'Set up two-step sign-in'}</button>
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
