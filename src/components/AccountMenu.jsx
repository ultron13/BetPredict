// Account entry in the top bar: "Sign in" opens the sign-in / create-account dialog;
// when signed in, a menu shows the account and signs out. Hidden when the account
// service is unavailable (static hosting), so nothing on screen does nothing.
// The dialogs load on first use (AccountDialogs.jsx): most visits never open one.
import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react'
import { LogIn, LogOut, Settings, UserRound } from 'lucide-react'
import { useAuth } from '../hooks/useAuth.js'
import { useFocusAfter } from '../hooks/useFocusAfter.js'
import { IconButton, ICON } from './ui.jsx'

/** @typedef {{ onClose: () => void }} DialogProps */
/** @typedef {'AuthDialog' | 'AccountSettingsDialog' | 'TakeABreakDialog'} DialogName */

/** @type {Promise<typeof import('./AccountDialogs.jsx')> | null} */
let dialogs = null
/** The dialogs' chunk, once; a failed load (offline, or a tab older than the last deploy) is retried on the next opening. */
const loadDialogs = () => (dialogs ??= import('./AccountDialogs.jsx').catch((e) => { dialogs = null; throw e }))

/** Shown in place of a dialog whose code did not load, so the button never does nothing. */
/** @param {DialogProps} props */
function NotLoaded({ onClose }) {
  return (
    <div className="palette-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="auth-dialog" role="alertdialog" aria-modal="true" aria-label="Could not open">
        <p role="alert">This could not be opened: the connection failed or BetPredict was updated. Reload the page, then try again.</p>
        <button type="button" className="btn" autoFocus onClick={onClose}>Close</button>
      </div>
    </div>
  )
}

/** A dialog loaded on its first opening; a fresh lazy() per opening, so a failed load can be retried. */
/** @param {DialogProps & { pick: DialogName }} props */
function Deferred({ pick, ...p }) {
  const [C] = useState(() => lazy(() => loadDialogs().then(
    (m) => ({ default: /** @type {import('react').ComponentType<DialogProps>} */ (m[pick] ?? NotLoaded) }),
    () => ({ default: /** @type {import('react').ComponentType<DialogProps>} */ (NotLoaded) }),
  )))
  return <Suspense fallback={null}><C {...p} /></Suspense>
}
/** Mounted only while open, so each opening starts from a clean form. */
export const AuthDialog = (/** @type {DialogProps} */ p) => <Deferred pick="AuthDialog" {...p} />
export const TakeABreakDialog = (/** @type {DialogProps} */ p) => <Deferred pick="TakeABreakDialog" {...p} />
const AccountSettingsDialog = (/** @type {DialogProps} */ p) => <Deferred pick="AccountSettingsDialog" {...p} />

export default function AccountMenu() {
  const auth = useAuth()
  const [dialog, setDialog] = useState(false)
  const [menu, setMenu] = useState(false)
  const [settings, setSettings] = useState(false)
  const menuRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const menuId = useId()
  const focusAfter = useFocusAfter()
  const [, redraw] = useState(0)
  useEffect(() => {
    if (!menu) return undefined
    const away = (/** @type {MouseEvent} */ e) => { if (!menuRef.current?.contains(/** @type {Node | null} */ (e.target))) setMenu(false) }
    const esc = (/** @type {KeyboardEvent} */ e) => { if (e.key === 'Escape') setMenu(false) }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc) }
  }, [menu])

  // Keeps the button's room until the account answers, or the top bar jumps (X-8).
  if (auth?.status === 'loading') return <span className="btn account-signin is-placeholder" aria-hidden="true"><LogIn {...ICON} /> <span className="account-label">Sign in</span></span>
  if (auth?.unreachable) return <button type="button" className="btn account-signin" aria-label="Reconnect: your account could not be reached" onClick={auth.recheck}><LogIn {...ICON} /> <span className="account-label">Reconnect</span></button>
  if (!auth || auth.status !== 'ready' || !auth.available) return null
  if (!auth.user) {
    return (
      <>
        <button type="button" className="btn account-signin" onPointerEnter={loadDialogs} onFocus={loadDialogs} onClick={() => setDialog(true)}>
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
          <button type="button" className="btn" onClick={async () => { setMenu(false); try { await auth.signOut() } catch { /* the session ends server-side on expiry */ } focusAfter(() => /** @type {HTMLElement | null} */ (document.querySelector('.account-signin'))); redraw((n) => n + 1) }}>
            <LogOut {...ICON} /> Sign out
          </button>
        </div>
      )}
      {settings && <AccountSettingsDialog onClose={() => setSettings(false)} />}
    </div>
  )
}
