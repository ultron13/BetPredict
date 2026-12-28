// Modal focus handling: while `active`, focus moves into the container, Tab and
// Shift+Tab cycle inside it, Escape calls onEscape, and focus returns to where it
// was when the trap ends. With one trap open over another (the command palette over a
// dialog), only the one opened last answers the keyboard.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Focusable elements inside `root`, in tab order, skipping hidden ones. @param {ParentNode} root @returns {Array<HTMLElement | SVGElement>} */
export function focusables(root) {
  return Array.from(root.querySelectorAll(FOCUSABLE)).filter((el) => el instanceof HTMLElement || el instanceof SVGElement).filter((el) => !el.closest('[hidden], [inert]') && el.getAttribute('aria-hidden') !== 'true')
}

/** The containers of the traps now active, the last opened last. @type {HTMLElement[]} */
const layers = []

/**
 * @param {{ current: HTMLElement | null }} ref the container
 * @param {boolean} active
 * @param {(() => void) | undefined} [onEscape]
 */
export function useFocusTrap(ref, active, onEscape) {
  const escRef = useRef(onEscape)
  useLayoutEffect(() => { escRef.current = onEscape })

  // A control with autoFocus inside the container takes focus before this effect runs, so
  // the element focused when the trap first rendered is kept too (live 2026-12-14: closing the
  // sign-in dialog left focus on <body>, not on its Sign in button).
  const [opener] = useState(() => (typeof document === 'undefined' ? null : document.activeElement))

  const restoreRef = useRef(/** @type {Element | null} */ (null))

  // A layout effect: it runs before the dialog is painted. In a plain effect, keys pressed between
  // the paint and the effect (a busy device) were lost, Escape among them (iteration 129).
  useLayoutEffect(() => {
    const root = ref.current
    if (!active || !root) return undefined
    restoreRef.current = root.contains(document.activeElement) ? opener : document.activeElement
    if (!root.contains(document.activeElement)) focusables(root)[0]?.focus()

    layers.push(root)
    const onKey = (/** @type {KeyboardEvent} */ e) => {
      if (layers.at(-1) !== root) return
      if (e.key === 'Escape' && escRef.current) { e.preventDefault(); escRef.current(); return }
      if (e.key !== 'Tab') return
      const els = focusables(root)
      if (!els.length) { e.preventDefault(); return }
      const first = els[0]
      const last = els[els.length - 1]
      const inside = root.contains(document.activeElement)
      if (e.shiftKey && (document.activeElement === first || !inside)) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && (document.activeElement === last || !inside)) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      layers.splice(layers.indexOf(root), 1)
    }
  }, [ref, active, opener])

  // Focus goes back in a plain effect's cleanup, after the change is in the page: during it, React
  // would put focus back on the element it was on, if that is still there (the phone menu's is).
  useEffect(() => {
    if (!active) return undefined
    const accountDialog = ref.current?.classList.contains('auth-dialog')
    return () => {
      const restore = restoreRef.current
      if (restore instanceof HTMLElement && restore.isConnected) restore.focus()
      // Signing in or out replaces the button that opened an account dialog, and a menu entry goes
      // with its menu: then the account's button in the top bar (iteration 171).
      else if (accountDialog) /** @type {HTMLElement | null} */ (document.querySelector('.account .icon-btn, .account-signin'))?.focus()
    }
  }, [ref, active])
}
