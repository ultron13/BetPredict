// Light / dark theme: the device's, unless one is chosen here (iteration 184, review U20). The choice is kept in this browser.
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { browserStore } from '../lib/browserStore.js'

export const THEME_KEY = 'betpredict.theme'
/** @typedef {'dark' | 'light'} Theme */
/** @typedef {Theme | 'auto'} ThemeChoice `auto`: the same as the device */
export const THEME_CHOICES = /** @type {const} */ ([['auto', 'Same as device'], ['light', 'Light'], ['dark', 'Dark']])

/** @param {unknown} t @returns {t is ThemeChoice} */
const isChoice = (t) => THEME_CHOICES.some(([id]) => id === t)

// Until iteration 184 every visit stored its theme, so a stored 'dark' may never have been chosen. It is kept
// all the same: a site that turns light overnight would surprise more people than it pleases.
const store = browserStore(THEME_KEY, (raw) => (isChoice(raw) ? raw : 'auto'), /** @type {ThemeChoice} */ ('auto'))

const query = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null)
/** @returns {Theme} */
const deviceTheme = () => (query()?.matches ? 'light' : 'dark')
const watchDevice = (/** @type {() => void} */ changed) => {
  const q = query()
  q?.addEventListener('change', changed)
  return () => q?.removeEventListener('change', changed)
}
const themeOf = (/** @type {ThemeChoice} */ choice, /** @type {Theme} */ device) => (choice === 'auto' ? device : choice)

/** The theme to show now. @returns {Theme} */
export const currentTheme = () => themeOf(store.get(), deviceTheme())

/** Set the theme on <html> (call before the first render to avoid a flash). @param {Theme} theme */
export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme
}

export const useThemeChoice = store.use
/** @param {string} choice */
export const setThemeChoice = (choice) => { if (isChoice(choice)) store.set(choice) }

export function useTheme() {
  const theme = themeOf(store.use(), useSyncExternalStore(watchDevice, deviceTheme, () => 'dark'))
  useEffect(() => { applyTheme(theme) }, [theme])
  const toggle = useCallback(() => store.set(currentTheme() === 'dark' ? 'light' : 'dark'), [])
  return { theme, toggle }
}
