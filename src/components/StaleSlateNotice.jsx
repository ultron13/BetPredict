// FRESH-06: when the newest slate is not today's, say so instead of silently showing old
// matches as if they were today's. Shown only on the latest slate (a date picked from the
// history is old on purpose).
import { useEffect } from 'react'
import { CalendarClock, CloudOff } from 'lucide-react'
import { fmtDateLong, fmtDateTime } from '../lib/format.js'

/** Whole days from `slateDate` to `today` (both YYYY-MM-DD); 0 when either is missing. */
/** @param {string | null | undefined} slateDate @param {string | null | undefined} today */
export function daysBehind(slateDate, today) {
  if (!slateDate || !today) return 0
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${slateDate}T00:00:00Z`)) / 86_400_000)
}

/** While the notice shows, the page looks for the new slate this often (if the tab is in view). */
export const RECHECK_MS = 3 * 60 * 1000

/**
 * `origin` 'static': the API did not answer and this is the saved copy, so the old date says
 * nothing about whether today's slate is published (X-4, 2026-12-22: an outage read as "not published yet").
 * `origin` 'saved': there is no connection and these are the matches saved on this device at
 * `savedAt` (iteration 148); said on every day, today included.
 * @param {{ slateDate?: string | null, today?: string | null, origin?: string | null, savedAt?: string, onRefresh?: () => void }} props
 */
export default function StaleSlateNotice({ slateDate, today, origin, savedAt, onRefresh }) {
  const behind = daysBehind(slateDate, today)
  // The slate is published about 6 minutes after midnight: look again without a click.
  useEffect(() => {
    if (behind <= 0 || !onRefresh) return undefined
    const timer = setInterval(() => { if (document.visibilityState !== 'hidden') onRefresh() }, RECHECK_MS)
    return () => clearInterval(timer)
  }, [behind, onRefresh])
  const saved = origin === 'saved'
  if (behind <= 0 && !saved) return null
  const day = `${fmtDateLong(slateDate)} (${behind === 1 ? 'yesterday' : `${behind} days ago`})`
  return (
    <div className="stale-notice" role="status">
      {origin === 'static' || saved ? <CloudOff size={18} aria-hidden="true" /> : <CalendarClock size={18} aria-hidden="true" />}
      {saved ? (
        <p>
          <strong>You are offline.</strong>{' '}
          These are the matches for {fmtDateLong(slateDate)}, saved on this device {fmtDateTime(savedAt)}.
          Results, prices and kick-off times may have changed since. They update when you are back online.
        </p>
      ) : origin === 'static' ? (
        <p>
          <strong>BetPredict&apos;s live data cannot be reached.</strong>{' '}
          You are looking at the last saved copy, from {day}. Its results and prices may be out of date.
          This is usually brief; this page tries again every few minutes.
        </p>
      ) : (
        <p>
          <strong>Today&apos;s matches are not published yet.</strong>{' '}
          You are looking at {day}.
          Its matches have kicked off; results appear as they come in. A new day&apos;s matches are
          published shortly after midnight (Johannesburg time); this page looks for it every few minutes.
        </p>
      )}
      {onRefresh && <button type="button" className="btn" onClick={onRefresh}>Check again</button>}
    </div>
  )
}
