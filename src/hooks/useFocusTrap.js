// Modal focus handling: while `active`, focus moves into the container, Tab and
// Shift+Tab cycle inside it, Escape calls onEscape, and focus returns to where it
// was when the trap ends.
import { useEffect, useRef, useState } from 'react'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Focusable elements inside `root`, in tab order, skipping hidden ones. @param {ParentNode} root @returns {Array<HTMLElement | SVGElement>} */
export function focusables(root) {
  return Array.from(root.querySelectorAll(FOCUSABLE)).filter((el) => el instanceof HTMLElement || el instanceof SVGElement).filter((el) => !el.closest('[hidden], [inert]') && el.getAttribute('aria-hidden') !== 'true')
}

/**
 * @param {{ current: HTMLElement | null }} ref the container
 * @param {boolean} active
 * @param {(() => void) | undefined} [onEscape]
 */
export function useFocusTrap(ref, active, onEscape) {
  const escRef = useRef(onEscape)
  useEffect(() => { escRef.current = onEscape })

  // A control with autoFocus inside the container takes focus before this effect runs, so
  // the element focused when the trap first rendered is kept too (live 2026-12-14: closing the
  // sign-in dialog left focus on <body>, not on its Sign in button).
  const [opener] = useState(() => (typeof document === 'undefined' ? null : document.activeElement))

  useEffect(() => {
    const root = ref.current
    if (!active || !root) return undefined
    const restore = root.contains(document.activeElement) ? opener : document.activeElement
    if (!root.contains(document.activeElement)) focusables(root)[0]?.focus()

    const onKey = (/** @type {KeyboardEvent} */ e) => {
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
      if (restore instanceof HTMLElement && restore.isConnected) restore.focus()
    }
  }, [ref, active, opener])
}
