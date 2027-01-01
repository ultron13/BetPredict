// "Use less data" (iteration 194): the browser's own data-saving setting, unless one is chosen here. Less means
// the device's fonts, no automatic refresh, and nothing saved ahead for offline use. Kept in this browser.
import { useEffect, useSyncExternalStore } from 'react'
import { browserStore } from '../lib/browserStore.js'

export const DATA_KEY = 'betpredict.data'
/** @typedef {'auto' | 'less' | 'normal'} DataChoice `auto`: what the browser asks for */
export const DATA_CHOICES = /** @type {const} */ ([['auto', 'Same as browser'], ['less', 'Less'], ['normal', 'Normal']])
/** @param {unknown} v @returns {v is DataChoice} */
const isChoice = (v) => DATA_CHOICES.some(([id]) => id === v)

const store = browserStore(DATA_KEY, (raw) => (isChoice(raw) ? raw : 'auto'), /** @type {DataChoice} */ ('auto'))

/** The Network Information API: Chromium browsers only, so elsewhere `auto` is normal. */
const connection = () => /** @type {{ connection?: EventTarget & { saveData?: boolean } }} */ (navigator).connection
const browserAsks = () => connection()?.saveData === true
const watchBrowser = (/** @type {() => void} */ changed) => {
  const c = connection()
  c?.addEventListener?.('change', changed)
  return () => c?.removeEventListener?.('change', changed)
}
const isLess = (/** @type {DataChoice} */ choice, /** @type {boolean} */ asked) => choice === 'less' || (choice === 'auto' && asked)

/** Whether to use less data now. */
export const currentLessData = () => isLess(store.get(), browserAsks())
/** Mark <html>, which styles.css reads for the fonts (before the first render, or they download). @param {boolean} less */
export function applyLessData(less) {
  if (less) document.documentElement.dataset.data = 'less'
  else delete document.documentElement.dataset.data
}

export const useDataChoice = store.use
/** @param {string} choice */
export const setDataChoice = (choice) => { if (isChoice(choice)) store.set(choice) }

export function useLessData() {
  const less = isLess(store.use(), useSyncExternalStore(watchBrowser, browserAsks, () => false))
  useEffect(() => { applyLessData(less) }, [less])
  return less
}
