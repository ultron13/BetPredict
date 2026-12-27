// Tells the server when what this device should be told changes: a notice turned on or off, a team
// followed, a notice closed, the day's accumulators read, a new sign-in (iteration 151). Only for the account that
// turned notices to this device on.
import { useEffect } from 'react'
import { useAuth } from './useAuth.js'
import { useNotices } from './useNotices.js'
import { useFollowed } from './useFollowed.js'

export const SYNC_DELAY_MS = 1500

export function usePushSync() {
  const { matches, tickets, ticketsSeen, matchesSeen, push } = useNotices()
  const follow = useFollowed()
  const user = useAuth()?.user
  const on = Boolean(push) && user?.id === push
  useEffect(() => {
    if (!on) return undefined
    // Several changes in a row are sent once. A failure is made good at the next change or visit.
    const t = setTimeout(() => { import('../lib/push.js').then((m) => m.pushSync({ matches, tickets, ticketsSeen, matchesSeen, follow })).catch(() => {}) }, SYNC_DELAY_MS)
    return () => clearTimeout(t)
  }, [on, matches, tickets, ticketsSeen, matchesSeen, follow])
}
