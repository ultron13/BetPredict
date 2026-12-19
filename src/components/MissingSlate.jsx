// A date the app has no slate for, or an address whose date is not one. The API says so in
// one answer (404 not_found / 400 invalid_date); the page said "Neither the live API nor the
// static snapshot responded (4 attempts)", as if the service were down (live 2026-12-14: an
// old link to 1 Nov). Says what is kept and offers today.
import { EmptyState } from './ui.jsx'
import { fmtDateLong, fmtDateShort, slateToday } from '../lib/format.js'

/** Whether a slate load failed because the API answered that the date has no slate or is not a date. */
/** @param {unknown} error */
export const isMissingSlate = (error) => {
  const e = /** @type {{ code?: unknown, status?: unknown } | null} */ (error && typeof error === 'object' ? error : null)
  return Boolean(e?.code) && (e?.status === 404 || e?.status === 400)
}
/** @typedef {{ status?: unknown } | null | undefined} LoadError */

// `upcoming` are the next days' slates ([{ date }]), saved outside the dated list `dates`.
// `dates` null: the list has not loaded yet, so no range is stated (live 2026-12-15: an old link
// first said "It has Wed 16 Dec to Thu 17 Dec", the next days only, until the list arrived).
/**
 * @param {string} date @param {LoadError} error @param {Array<{ date?: string | null } | null> | null} [dates]
 * @param {string} [today] @param {Array<{ date?: string | null } | null>} [upcoming]
 */
export function missingSlateText(date, error, dates = [], today = slateToday(), upcoming = []) {
  if (error?.status === 400) {
    return { title: 'That address has no valid date', body: `“${date}” is not a date. Dates are written as year-month-day, for example ${today}.` }
  }
  const title = `No predictions for ${fmtDateLong(date)}`
  if (date > today) return { title, body: "A day's predictions appear once sources publish their previews, up to two days ahead." }
  if (dates == null) return { title, body: "BetPredict keeps each day's predictions for 31 days." }
  const kept = [...dates, ...upcoming].map((d) => d?.date).filter((d) => typeof d === 'string' && d.length > 0).sort()
  const range = kept.length ? ` It has ${fmtDateShort(kept[0])} to ${fmtDateShort(kept[kept.length - 1])}.` : ''
  return { title, body: `BetPredict keeps each day's predictions for 31 days.${range}` }
}

/**
 * @param {{ date: string, error: LoadError, dates: Array<{ date?: string | null } | null> | null,
 *   upcoming?: Array<{ date?: string | null } | null>, onToday: () => void }} props
 */
export default function MissingSlate({ date, error, dates, upcoming, onToday }) {
  const { title, body } = missingSlateText(date, error, dates, undefined, upcoming)
  return (
    <EmptyState title={title} action={<button type="button" className="btn" onClick={onToday}>Go to today</button>}>
      {body}
    </EmptyState>
  )
}
