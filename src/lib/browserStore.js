// A small choice kept in this browser (localStorage) and shared by every component that reads it:
// the odds format, the followed teams and competitions. A change redraws them all, here and in the other tabs.
import { useSyncExternalStore } from 'react'

/**
 * @template T
 * @param {string} key
 * @param {(raw: string | null) => T} parse the stored text, checked, as a value; may throw
 * @param {T} initial for nothing stored, or nothing usable
 * @param {(value: T) => string} [text] what to store
 */
export function browserStore(key, parse, initial, text = String) {
  /** @returns {T} */
  const read = () => {
    try { return parse(window.localStorage.getItem(key)) } catch { return initial }
  }
  let current = read()
  /** @type {Set<() => void>} */
  const listeners = new Set()
  const show = (/** @type {T} */ v) => { current = v; listeners.forEach((l) => l()) }
  // Changed in another tab (or all storage cleared there).
  if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === key || e.key === null) show(read()) })
  const subscribe = (/** @type {() => void} */ l) => { listeners.add(l); return () => { listeners.delete(l) } }
  const get = () => current
  return {
    get,
    /** False when the browser did not keep it (storage blocked or full): it still applies for this visit. */
    set(/** @type {T} */ v) {
      let kept = true
      try { window.localStorage.setItem(key, text(v)) } catch { kept = false }
      show(v)
      return kept
    },
    use: () => useSyncExternalStore(subscribe, get, () => initial),
  }
}
