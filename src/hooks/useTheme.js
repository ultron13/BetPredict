// Light / dark theme. Dark is the default; the choice is remembered in this browser.
import { useCallback, useEffect, useState } from 'react'

export const THEME_KEY = 'betpredict.theme'
export const THEMES = ['dark', 'light']
/** @typedef {'dark' | 'light'} Theme */
/** @param {unknown} t @returns {t is Theme} */
const isTheme = (t) => typeof t === 'string' && THEMES.includes(t)

/** @returns {Theme} */

export function storedTheme() {
  try {
    const t = window.localStorage.getItem(THEME_KEY)
    return isTheme(t) ? t : 'dark'
  } catch {
    return 'dark'
  }
}

/** Set the theme on <html> (call before the first render to avoid a flash). @param {unknown} theme */
export function applyTheme(theme) {
  document.documentElement.dataset.theme = isTheme(theme) ? theme : 'dark'
}

export function useTheme() {
  const [theme, setTheme] = useState(storedTheme)
  useEffect(() => {
    applyTheme(theme)
    try { window.localStorage.setItem(THEME_KEY, theme) } catch { /* private mode: still applied for this visit */ }
  }, [theme])
  // A theme switched in another tab applies here too.
  useEffect(() => {
    const onStorage = (/** @type {StorageEvent} */ e) => {
      if (e.key === THEME_KEY && isTheme(e.newValue)) setTheme(e.newValue)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  const toggle = useCallback(() => setTheme((t) => (t === 'dark' ? 'light' : 'dark')), [])
  return { theme, toggle }
}
