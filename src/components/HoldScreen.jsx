// What an account sees in place of a page: its running break, terms it has not accepted yet
// (iteration 136), or on the admin page that it must turn on two-step sign-in. A break comes first;
// the terms wait until it ends.
import { useState } from 'react'
import { ScrollText } from 'lucide-react'
import { TERMS_VERSION } from '../../shared/pages.mjs'
import { apiCall } from '../lib/http.js'
import { EmptyState, ICON } from './ui.jsx'
import { BreakScreen } from './SelfExclusion.jsx'

/** @typedef {import('../lib/auth.js').AuthUser} AuthUser */
/** @typedef {{ twoStep?: boolean, until?: string | null, user?: AuthUser | null, go: (path: string) => void, onSignOut: () => void, onAccepted: (user: AuthUser) => void }} HoldProps */

/** @param {HoldProps} props */
export default function HoldScreen({ twoStep, until, user, go, onSignOut, onAccepted }) {
  if (twoStep) return <EmptyState title="Turn on two-step sign-in">Administrators must use two-step sign-in to open this page. Open your account menu (top right), choose Two-step sign-in, then come back.</EmptyState>
  if (until) return <BreakScreen until={until} go={go} onSignOut={user ? onSignOut : undefined} />
  return <TermsScreen changed={user?.termsDue === 'changed'} go={go} onSignOut={onSignOut} onAccepted={onAccepted} />
}

/** @param {{ changed: boolean } & Pick<HoldProps, 'go' | 'onSignOut' | 'onAccepted'>} props */
function TermsScreen({ changed, go, onSignOut, onAccepted }) {
  const [error, setError] = useState(/** @type {string | null} */ (null))
  const [busy, setBusy] = useState(false)
  const accept = async () => {
    setBusy(true)
    setError(null)
    try {
      const { user } = /** @type {{ user: AuthUser }} */ (await apiCall('POST', '/api/auth/terms', { acceptTerms: TERMS_VERSION }))
      onAccepted(user)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }
  const link = (/** @type {string} */ to, /** @type {string} */ label) => <a href={to} onClick={(e) => { e.preventDefault(); go(to) }}>{label}</a>
  return (
    <section className="break-screen" aria-labelledby="terms-title">
      <ScrollText {...ICON} size={32} aria-hidden="true" />
      <h2 id="terms-title">{changed ? 'Our terms of use have changed' : 'Please accept our terms of use'}</h2>
      <p>Read the {link('/terms', 'terms of use')} and the {link('/privacy', 'privacy page')}. To keep using your account, accept the terms.</p>
      <p>If you do not want to, sign out: you can still read BetPredict. You can also download your data or delete your account in your account settings.</p>
      {error && <p role="alert" className="auth-error">{error}</p>}
      <p>
        <button type="button" className="btn btn--primary" onClick={accept} disabled={busy}>{busy ? 'Please wait…' : 'I accept the terms of use'}</button>{' '}
        <button type="button" className="btn" onClick={onSignOut} disabled={busy}>Sign out</button>
      </p>
    </section>
  )
}
