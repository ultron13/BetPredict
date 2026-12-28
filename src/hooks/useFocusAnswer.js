// A form's submit button keeps the focus while the server answers; then the focus goes to the answer:
// the field an error is about, else the message (WCAG 2.4.3; UX review U4, iteration 171).
import { useEffect, useRef } from 'react'

/**
 * @param {unknown} answer the error or success now shown, falsy while there is none
 * @returns {import('react').RefObject<HTMLFormElement>} for the form
 */
export function useFocusAnswer(answer) {
  const form = /** @type {import('react').RefObject<HTMLFormElement>} */ (useRef(null))
  useEffect(() => {
    if (!answer) return
    const el = ['[aria-invalid="true"]', '[role="alert"]', '[role="status"]'].map((s) => /** @type {HTMLElement | null | undefined} */ (form.current?.querySelector(s))).find(Boolean)
    if (!el) return
    if (el.tabIndex < 0) el.tabIndex = -1
    el.focus()
  }, [answer])
  return form
}
