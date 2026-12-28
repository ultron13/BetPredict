// The notices under the top bar: tracked bets that settled (SettledBanner) and, for those who
// turned them on, a followed match about to start and the day's accumulators (iteration 146).
// A visit that reports a lost bet shows neither of these two: nothing here may follow a loss
// with something to bet on.
import { useCallback, useEffect, useState } from 'react'
import { Bell, X } from 'lucide-react'
import { ICON, IconButton } from './ui.jsx'
import { SettledBanner } from './SettledBanner.jsx'
import { postedTickets } from './TicketsPosted.jsx'
import { startingSoon, NAMED } from '../../shared/notices.mjs'
import { usePushSync } from '../hooks/usePushSync.js'
import { useFocusAfter } from '../hooks/useFocusAfter.js'
import { useSlipContext } from '../hooks/useSlip.js'
import { useFollowed } from '../hooks/useFollowed.js'
import { useNotices, seeMatches, seeTickets } from '../hooks/useNotices.js'
import { fmtDateTime, fmtKickoff } from '../lib/format.js'

/** @typedef {import('../../scripts/lib/slate.mjs').SlSlate} Slate */
/** @typedef {(path: string, params?: Record<string, string | null>) => void} Go */

/** @param {{ children: import('react').ReactNode, action: string, onAction: () => void, onClose: () => void }} props */
function Notice({ children, action, onAction, onClose }) {
  return (
    <div className="settled-banner" role="status">
      <Bell {...ICON} aria-hidden="true" />
      <p>{children}</p>
      <button type="button" className="btn btn--ghost" onClick={onAction}>{action}</button>
      <IconButton icon={X} label="Dismiss" onClick={onClose} />
    </div>
  )
}

/**
 * @param {{ slate: Slate, today: string, aheadSlates?: Map<string, Slate> | null, go: Go, path: string, quiet?: boolean }} props
 *   `quiet`: a page where nothing about matches belongs (support)
 */
export function Notices({ slate, today, aheadSlates, go, path, quiet = false }) {
  usePushSync()
  const [lost, setLost] = useState(false)
  const onLoss = useCallback(() => setLost(true), [])
  // An account's bets arrive after the page: until then it is not known whether one lost.
  const waiting = useSlipContext()?.sync?.status === 'loading'
  return (
    <>
      <SettledBanner slate={slate} go={go} onLoss={onLoss} />
      {!lost && !waiting && !quiet && <Asked slate={slate} today={today} aheadSlates={aheadSlates} go={go} path={path} />}
    </>
  )
}

/** @param {Omit<Parameters<typeof Notices>[0], 'quiet'>} props */
function Asked({ slate, today, aheadSlates, go, path }) {
  const on = useNotices()
  const followed = useFollowed()
  // Today's slate stays known while the reader looks at another day.
  const [kept, setKept] = useState(/** @type {Slate | null} */ (null))
  if (slate.slateDate === today && slate !== kept) setKept(slate)
  const current = kept?.slateDate === today ? kept : null
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on.matches) return undefined
    const tick = () => setNow(Date.now())
    // At once when turned on, and when the tab is shown again: its timers may have been held back.
    const first = setTimeout(tick)
    const t = setInterval(tick, 60_000)
    document.addEventListener('visibilitychange', tick)
    return () => { clearTimeout(first); clearInterval(t); document.removeEventListener('visibilitychange', tick) }
  }, [on.matches])

  const focusAfter = useFocusAfter()
  const soon = on.matches ? startingSoon([current, ...(aheadSlates?.values() ?? [])], followed, on.matchesSeen, now) : []
  const posted = on.tickets && current && !current.accumulatorsMeta?.provisional ? postedTickets(current) : null
  const isNew = Boolean(posted?.count) && on.ticketsSeen < today
  // Reading them is seeing them.
  const reading = isNew && path === '/accumulators' && slate.slateDate === today
  useEffect(() => { if (reading) seeTickets(today) }, [reading, today])

  // Its Dismiss button goes with the notice: on to the page's title.
  const close = (/** @type {() => void} */ seen) => () => { focusAfter(() => document.querySelector('h1')); seen() }

  return (
    <>
      {soon.length > 0 && (
        <Notice action="See details" onClose={close(() => seeMatches(soon))}
          onAction={() => go('/predictions', { teams: 'followed', date: soon[0].date === today ? null : soon[0].date })}>
          {soon.length === 1 ? 'A match you follow starts within the hour: ' : `${soon.length} matches you follow start within the hour: `}
          {soon.slice(0, NAMED).map((m, i) => <span key={m.key}>{i ? '; ' : ''}<strong>{m.home} v {m.away}</strong> at {fmtKickoff({ kickoffUtc: m.at })}</span>)}
          {soon.length > NAMED && `; and ${soon.length - NAMED} more`}.
        </Notice>
      )}
      {posted && isNew && !reading && (
        <Notice action="See accumulators" onClose={close(() => seeTickets(today))} onAction={() => go('/accumulators', { date: null })}>
          Today&apos;s accumulators are posted: {posted.count} ticket{posted.count === 1 ? '' : 's'}{posted.at && `, ${fmtDateTime(posted.at)}`}.
        </Notice>
      )}
    </>
  )
}
