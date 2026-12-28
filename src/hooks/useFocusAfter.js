// When a pressed control disappears, the browser drops the keyboard focus to the top of the page.
import { useCallback, useEffect, useRef } from 'react'

/**
 * Returns a function to call in the press handler, before its state changes: after the next
 * render, the focus goes to the element that `find` returns (nothing happens when it finds none).
 */
export function useFocusAfter() {
  const next = useRef(/** @type {(() => HTMLElement | null | undefined) | null} */ (null))
  useEffect(() => {
    const find = next.current
    next.current = null
    find?.()?.focus()
  })
  return useCallback((/** @type {() => HTMLElement | null | undefined} */ find) => { next.current = find }, [])
}
