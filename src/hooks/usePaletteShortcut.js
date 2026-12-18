// Ctrl/⌘ K and "/" open the command palette. Its own module so the palette can load on
// demand (I-09).
import { useEffect } from 'react'

/**
 * Ctrl/⌘ K anywhere toggles the palette; "/" opens it outside text fields.
 * @param {import('react').Dispatch<import('react').SetStateAction<boolean>>} setOpen
 */
export function usePaletteShortcut(setOpen) {
  useEffect(() => {
    const onKey = (/** @type {KeyboardEvent} */ e) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((o) => !o)
        return
      }
      const t = e.target
      const typing = t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        setOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setOpen])
}
