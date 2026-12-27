// The share link of one BetPredict accumulator (iteration 156, PRODUCT_FEATURES 10). `/share?…` is a
// small page that names the ticket for a chat app's preview, then opens the ticket in the app. It
// names no pick, no price and no chance: a preview is seen by people who have not said they are 18.
import { ACCA_SIZES } from './accumulators.mjs'
import { COMBO_MATCHES } from './match-combos.mjs'

/** @typedef {{ date: string, size: number, ticket: number, batch: number | null, combo?: boolean }} SharedTicket `batch`: a mixed ticket's batch; `combo`: a same-match combo, `size` its matches */

const DAY = /^\d{4}-\d{2}-\d{2}$/
/** @param {unknown} d @returns {d is string} */
const isDay = (d) => typeof d === 'string' && DAY.test(d) && new Date(`${d}T00:00:00Z`).toJSON()?.slice(0, 10) === d
/** 1 to 99, written plainly, or null. @param {unknown} v */
const small = (v) => (typeof v === 'string' && /^[1-9]\d?$/.test(v) ? Number(v) : null)

/** The ticket a link's values name, or null. @param {Record<string, unknown>} q @returns {SharedTicket | null} */
export function readShare({ date, size, ticket = '1', batch, view }) {
  const combo = view === 'combos'
  const n = small(size), t = small(ticket), b = batch === undefined ? null : small(batch)
  if (!isDay(date) || !n || !(combo ? COMBO_MATCHES : ACCA_SIZES).includes(n) || (combo && batch !== undefined) || !t || (batch !== undefined && !b)) return null
  return { date, size: n, ticket: t, batch: b, ...(combo ? { combo } : {}) }
}

/** @param {SharedTicket} t */
const query = (t) => ({ date: t.date, size: String(t.size), ticket: String(t.ticket), ...(t.combo ? { view: 'combos' } : {}) })
/** @param {SharedTicket} t */
export const sharePath = (t) => `/share?${new URLSearchParams({ ...query(t), ...(t.batch ? { batch: String(t.batch) } : {}) })}`
/** Where the link leads in the app. @param {SharedTicket} t */
export const sharedAppPath = (t) => `/accumulators?${new URLSearchParams({ ...query(t), ...(t.batch ? { view: 'mixed', batch: String(t.batch) } : {}) })}`

/** @param {SharedTicket} t */
export const shareTitle = (t) =>
  `BetPredict ${t.size}-${t.combo ? 'match combo' : 'selection accumulator'} · ${new Date(`${t.date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}${t.batch ? ` · mixed batch ${t.batch}` : ''} · ticket ${t.ticket}`
export const SHARE_TEXT = 'See the selections and how they did. All of them must win. An estimate, not a guarantee. 18+.'
