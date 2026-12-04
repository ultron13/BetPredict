// Modal focus handling: while `active`, focus moves into the container, Tab and
// Shift+Tab cycle inside it, Escape calls onEscape, and focus returns to where it
// was when the trap ends.
import { useEffect, useRef } from 'react'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Focusable elements inside `root`, in tab order, skipping hidden ones. */
export function focusables(root) {
  return [...root.querySelectorAll(FOCUSABLE)].filter((el) => !el.closest('[hidden], [inert]') && el.getAttribute('aria-hidden') !== 'true')
}

export function useFocusTrap(ref, active, onEscape) {
  const escRef = useRef(onEscape)
  useEffect(() => { escRef.current = onEscape })

  useEffect(() => {
    const root = ref.current
    if (!active || !root) return undefined
    const restore = document.activeElement
    if (!root.contains(document.activeElement)) focusables(root)[0]?.focus()

    const onKey = (e) => {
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
  }, [ref, active])
}
