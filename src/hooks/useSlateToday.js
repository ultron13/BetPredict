// The slate day ("today" in the slates' zone) as state: an open tab moves on at midnight.
// Computed only while rendering, a tab left open overnight kept the old day as "Today", with
// no stale-slate notice, until something else re-rendered it (live 2026-12-14).
import { useEffect, useState } from 'react'
import { slateToday } from '../lib/format.js'
import { addDays, localDate, slateZone, zonedToUtc } from '../../shared/dates.mjs'

/** Milliseconds from `now` to just after the next midnight in `zone` (at least 1 s). */
export function msToNextDay(now = new Date(), zone = slateZone()) {
  const next = Date.parse(zonedToUtc(addDays(localDate(now, zone) ?? slateToday(now), 1), '00:00', zone) ?? '')
  return Number.isFinite(next) ? Math.max(1000, next - now.getTime() + 1000) : 60 * 60 * 1000
}

/**
 * Today's slate date, updated at the next midnight and whenever the tab is shown again
 * (a background tab's timers may be held back).
 */
export function useSlateToday() {
  const [today, setToday] = useState(() => slateToday())
  useEffect(() => {
    const check = () => setToday(slateToday())
    const timer = setTimeout(check, msToNextDay())
    const onShow = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', onShow)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onShow) }
  }, [today])
  return today
}
