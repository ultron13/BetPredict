// How prices are shown: decimal (the default), fractional or American. One choice for the whole
// app, remembered in this browser. Components take their formatter from useFmtOdds, so a change
// redraws every price on the page.
import { useCallback, useSyncExternalStore } from 'react'
import { formatOdds, isOddsFormat } from '../../shared/odds-format.mjs'

/** @typedef {import('../../shared/odds-format.mjs').OddsFormat} OddsFormat */
export const ODDS_KEY = 'betpredict.odds'

/** @returns {OddsFormat} */
function stored() {
  try {
    const f = window.localStorage.getItem(ODDS_KEY)
    return isOddsFormat(f) ? f : 'decimal'
  } catch {
    return 'decimal'
  }
}

let current = stored()
/** @type {Set<() => void>} */
const listeners = new Set()
const set = (/** @type {OddsFormat} */ f) => { current = f; listeners.forEach((l) => l()) }

/** @param {unknown} f */
export function setOddsFormat(f) {
  if (!isOddsFormat(f)) return
  try { window.localStorage.setItem(ODDS_KEY, f) } catch { /* private mode: still applied for this visit */ }
  set(f)
}

// A format chosen in another tab applies here too.
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === ODDS_KEY || e.key === null) set(stored()) })

const subscribe = (/** @type {() => void} */ l) => { listeners.add(l); return () => { listeners.delete(l) } }
export const useOddsFormat = () => useSyncExternalStore(subscribe, () => current)

/** The price formatter for the chosen format. @returns {(o: number | null | undefined) => string} */
export function useFmtOdds() {
  const format = useOddsFormat()
  return useCallback((o) => formatOdds(o, format), [format])
}
