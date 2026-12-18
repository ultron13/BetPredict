// An open tab keeps up with the hourly fetch and settlement: results, kick-off statuses and
// "Updated … ago" were frozen at the first load (2026-12-14). The page stays shown while it
// reloads ("Loading…" in the top bar).
import { useEffect } from 'react'

export const AUTO_REFRESH_MS = 15 * 60 * 1000

/**
 * Calls `refresh` every `every` ms while the tab is in view, and on return to a tab hidden for longer.
 * @param {() => void} refresh
 */
export function useAutoRefresh(refresh, every = AUTO_REFRESH_MS) {
  useEffect(() => {
    let last = Date.now()
    const run = () => { last = Date.now(); refresh() }
    const timer = setInterval(() => { if (document.visibilityState !== 'hidden') run() }, every)
    const onShow = () => { if (document.visibilityState === 'visible' && Date.now() - last >= every) run() }
    document.addEventListener('visibilitychange', onShow)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onShow) }
  }, [refresh, every])
}
