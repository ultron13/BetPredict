// FRESH-06: when the newest slate is not today's, say so instead of silently showing old
// matches as if they were today's. Shown only on the latest slate (a date picked from the
// history is old on purpose).
import { CalendarClock } from 'lucide-react'
import { fmtDateLong } from '../lib/format.js'

/** Whole days from `slateDate` to `today` (both YYYY-MM-DD); 0 when either is missing. */
export function daysBehind(slateDate, today) {
  if (!slateDate || !today) return 0
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${slateDate}T00:00:00Z`)) / 86_400_000)
}

export default function StaleSlateNotice({ slateDate, today, onRefresh }) {
  const behind = daysBehind(slateDate, today)
  if (behind <= 0) return null
  return (
    <div className="stale-notice" role="status">
      <CalendarClock size={18} aria-hidden="true" />
      <p>
        <strong>Today&apos;s slate is not published yet.</strong>{' '}
        You are looking at {fmtDateLong(slateDate)} ({behind === 1 ? 'yesterday' : `${behind} days ago`}).
        Its matches have kicked off; results appear as they are settled. A new day&apos;s slate is
        published shortly after midnight (Johannesburg time): check again in a few minutes.
      </p>
      {onRefresh && <button type="button" className="btn" onClick={onRefresh}>Check again</button>}
    </div>
  )
}
