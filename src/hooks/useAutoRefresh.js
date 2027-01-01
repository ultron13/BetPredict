// An open tab keeps up with the hourly fetch and settlement: results, kick-off statuses and
// "Updated … ago" were frozen at the first load (2026-12-14). The page stays shown while it
// reloads ("Loading…" in the top bar).
import { useEffect } from 'react'

export const AUTO_REFRESH_MS = 15 * 60 * 1000

/**
 * Calls `refresh` every `every` ms while the tab is in view, on return to a tab hidden for longer, and
 * when the connection comes back.
 * @param {() => void} refresh
 * @param {{ every?: number, off?: boolean }} [opts] off: only when asked to (using less data, iteration 194)
 */
export function useAutoRefresh(refresh, { every = AUTO_REFRESH_MS, off = false } = {}) {
  useEffect(() => {
    if (off) return undefined
    let last = Date.now()
    const run = () => { last = Date.now(); refresh() }
    const timer = setInterval(() => { if (document.visibilityState !== 'hidden') run() }, every)
    const onShow = () => { if (document.visibilityState === 'visible' && Date.now() - last >= every) run() }
    document.addEventListener('visibilitychange', onShow)
    window.addEventListener('online', run)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onShow); window.removeEventListener('online', run) }
  }, [refresh, every, off])
}
