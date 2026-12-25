// How prices are shown: decimal (the default), fractional or American. One choice for the whole
// app, remembered in this browser. Components take their formatter from useFmtOdds, so a change
// redraws every price on the page.
import { useCallback } from 'react'
import { formatOdds, isOddsFormat } from '../../shared/odds-format.mjs'
import { browserStore } from '../lib/browserStore.js'

/** @typedef {import('../../shared/odds-format.mjs').OddsFormat} OddsFormat */
export const ODDS_KEY = 'betpredict.odds'

const store = browserStore(ODDS_KEY, (raw) => (isOddsFormat(raw) ? raw : 'decimal'), /** @type {OddsFormat} */ ('decimal'))
export const useOddsFormat = store.use

/** @param {unknown} f */
export const setOddsFormat = (f) => { if (isOddsFormat(f)) store.set(f) }

/** The price formatter for the chosen format. @returns {(o: number | null | undefined) => string} */
export function useFmtOdds() {
  const format = useOddsFormat()
  return useCallback((o) => formatOdds(o, format), [format])
}
