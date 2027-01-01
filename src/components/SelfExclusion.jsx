// Self-exclusion (ENTERPRISE_PROGRESS.md, Phase 4): the "Take a break" form in account
// settings and the screen an account sees while its break runs. The server enforces the break
// (server/app.mjs refuses the account every prediction route); these only explain it.
import { useEffect, useId, useRef, useState } from 'react'
import { CirclePause } from 'lucide-react'
import { ICON } from './ui.jsx'
import { RgLink } from './rg.jsx'
import { EXCLUSION_PERIODS, activeExclusion } from '../../shared/self-exclusion.mjs'
import { useAuth } from '../hooks/useAuth.js'
import { useFocusAnswer } from '../hooks/useFocusAnswer.js'
import { apiCall } from '../lib/http.js'

/** Start or lengthen the break (POST /api/auth/self-exclusion); resolves to the account. */
export const selfExclude = async (/** @type {string} */ period) =>
  /** @type {{ user: import('../lib/auth.js').AuthUser }} */ (await apiCall('POST', '/api/auth/self-exclusion', { period, confirm: true })).user

/** A break was just started here, so what says so takes the focus from the form that closed. */
let justStarted = false

/** For the element that says a break runs: focused once, only right after it was started (iteration 183). */
export function useBreakFocus() {
  const ref = useRef(/** @type {HTMLHeadingElement & HTMLParagraphElement | null} */ (null))
  // After every render: a longer break changes only the date on a screen already there. The closed
  // dialog has given its focus back by now (useFocusTrap's cleanup runs before any effect).
  useEffect(() => {
    if (!justStarted || !ref.current) return
    justStarted = false
    ref.current.focus()
  })
  return ref
}

export const fmtUntil = (/** @type {string} */ iso) => new Date(iso).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/**
 * Choose a period, confirm, start the break: a section of Account settings, or on its own in
 * a dialog whose title (`labelledBy`) names it, opened from the support page.
 * @param {{ labelledBy?: string, onStarted?: () => void }} props `onStarted` closes the dialog around it
 */
export function TakeABreakSection({ labelledBy, onStarted }) {
  const auth = useAuth()
  const id = useId()
  const [period, setPeriod] = useState('24h')
  const [understood, setUnderstood] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(/** @type {string | null} */ (null))
  const form = useFocusAnswer(error)
  // Rendered inside the account dialogs, under the auth provider: without one there is no account.
  if (!auth) return null
  const running = activeExclusion(auth.user)
  const submit = async (/** @type {import('react').FormEvent<HTMLFormElement>} */ e) => {
    e.preventDefault()
    if (busy || !understood) return
    setBusy(true)
    setError(null)
    try {
      const user = await selfExclude(period)
      justStarted = true
      setUnderstood(false)
      auth.setUser(user)
      onStarted?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form ref={form} onSubmit={submit} noValidate aria-labelledby={labelledBy ?? `${id}-title`} className="auth-break">
      {!labelledBy && <h3 id={`${id}-title`} className="auth-section">Take a break</h3>}
      <p className="muted">
        Close predictions, statistics, accumulators and the assistant to this account, and on this browser even when signed out, for a while. The break cannot be shortened or
        ended early, here or by asking us. For a break from betting itself, also use your bookmakers&rsquo; tools or a national scheme{labelledBy ? '' : <> (see <RgLink>Responsible gambling</RgLink>)</>}.
      </p>
      {running && <p role="status" className="auth-ok">Your break runs until {fmtUntil(running)}. Choosing a period now can only make it longer.</p>}
      <fieldset className="break-periods">
        <legend className="sr-only">Length of the break</legend>
        {EXCLUSION_PERIODS.map((p) => (
          <label key={p.id} className="auth-check">
            <input type="radio" name={`${id}-period`} value={p.id} checked={period === p.id} onChange={() => setPeriod(p.id)} />
            <span>{p.label}</span>
          </label>
        ))}
      </fieldset>
      <label className="auth-check">
        <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
        <span>I understand the break cannot be ended early</span>
      </label>
      {error && <p role="alert" className="auth-error">{error}</p>}
      <button type="submit" className="btn btn--danger auth-submit" disabled={!understood} aria-disabled={busy || undefined}>{busy ? 'Please wait…' : 'Start my break'}</button>
    </form>
  )
}

/**
 * What an account sees on every page while its break runs, and, signed out, a browser that
 * account used (no `onSignOut` then).
 * @param {{ until: string, go?: (path: string) => void, onSignOut?: () => void }} props
 */
export function BreakScreen({ until, go, onSignOut }) {
  const heading = useBreakFocus()
  return (
    <section className="break-screen" aria-labelledby="break-title">
      <CirclePause {...ICON} size={32} aria-hidden="true" />
      <h2 id="break-title" ref={heading} tabIndex={-1}>You are taking a break</h2>
      <p>You chose a break from BetPredict until <strong>{fmtUntil(until)}</strong>. Predictions, statistics, accumulators and the assistant are closed {onSignOut ? 'to this account and on this browser' : 'on this browser'} until then, signed in or not.</p>
      <p>Your saved accumulators, calls and conversations are kept. The break cannot be ended early.</p>
      <p>
        If gambling is causing you harm, free and confidential help is available: <RgLink go={go}>Responsible gambling and support</RgLink>.
      </p>
      {onSignOut && <button type="button" className="btn" onClick={onSignOut}>Sign out</button>}
    </section>
  )
}
