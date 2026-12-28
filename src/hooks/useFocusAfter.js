// When a pressed control disappears, the browser drops the keyboard focus to the top of the page.
import { useCallback, useEffect, useRef } from 'react'

/**
 * Where the focus goes when `button` removes its own list item or row: the item after it, else the
 * one before, else `fallback`. The item itself and not its delete button, or Enter held down would
 * go on deleting.
 * @param {Element} button @param {() => HTMLElement | null | undefined} fallback
 */
export function besideItem(button, fallback) {
  const item = button.closest('li, tr')
  const beside = [item?.nextElementSibling, item?.previousElementSibling]
  return () => /** @type {HTMLElement | undefined} */ (beside.find((el) => el?.isConnected)) ?? fallback()
}

/**
 * Returns a function to call in the press handler, before its state changes: after the next
 * render, the focus goes to the element that `find` returns (nothing happens when it finds none).
 */
export function useFocusAfter() {
  const next = useRef(/** @type {(() => HTMLElement | null | undefined) | null} */ (null))
  useEffect(() => {
    const find = next.current
    next.current = null
    const el = find?.()
    if (!el) return
    if (el.tabIndex < 0) el.tabIndex = -1 // a row or a heading takes the focus only when told it may
    el.focus()
  })
  return useCallback((/** @type {() => HTMLElement | null | undefined} */ find) => { next.current = find }, [])
}
