// "Since your last visit" notice: tracked bets that were pending when last seen and
// have since settled. Last-seen statuses are kept in this browser.
import { useEffect, useState } from 'react'
import { Trophy, X } from 'lucide-react'
import { ICON, IconButton } from './ui.jsx'
import { useFocusAfter } from '../hooks/useFocusAfter.js'
import { useTrackedBets } from '../hooks/useTrackedBets.js'
import { fmtMoney as money } from '../../shared/slip.mjs'

export const SEEN_KEY = 'betpredict.seen.v1'
const SETTLED = new Set(['won', 'lost', 'void'])

function readSeen() {
  try {
    const v = JSON.parse(window.localStorage.getItem(SEEN_KEY) || '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch {
    return {}
  }
}

/** How many bets' last-seen statuses are kept (the most recently seen). */
export const MAX_SEEN = 500

/**
 * Compare bets with the last-seen statuses. Returns the bets that settled since
 * (seen as pending, now settled) and the next seen map. A settled status is never
 * replaced by pending, so a slate that has not loaded yet cannot cause a repeat.
 * Bets not in `bets` keep their entry: a signed-in list is empty while it loads, and
 * signing out shows the browser's list, so dropping them lost every "pending" mark and
 * the notice never came (2026-12-14). The map keeps the MAX_SEEN most recently seen.
 */
/**
 * @template {{ id: string, status: string }} B
 * @param {B[]} bets
 * @param {Record<string, string>} seen
 * @returns {{ settled: B[], next: Record<string, string> }}
 */
export function diffSettled(bets, seen) {
  const next = { ...seen }
  /** @type {B[]} */
  const settled = []
  for (const b of bets) {
    const before = seen[b.id]
    if (before === 'pending' && SETTLED.has(b.status)) settled.push(b)
    delete next[b.id]
    next[b.id] = SETTLED.has(before) && b.status === 'pending' ? before : b.status
  }
  const keys = Object.keys(next)
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_SEEN))) delete next[k]
  return { settled, next }
}

/** @param {number} n @param {string | undefined} c */
const signed = (n, c) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${money(Math.abs(n), c)}`

/** @typedef {ReturnType<typeof useTrackedBets>[number]} TrackedBet */

/** @param {TrackedBet} b */
function describe(b) {
  if (b.status !== 'won' && b.status !== 'lost') return <><strong>{b.name}</strong> was void</>
  // A loss gives its amount as a win does (iteration 168).
  return <><strong>{b.name}</strong> {b.status}{b.profit != null && <> ({signed(b.profit, b.currency)})</>}</>
}

/**
 * @param {{ slate: import('../../scripts/lib/slate.mjs').SlSlate | null | undefined, go: (path: string) => void, onLoss?: () => void }} props
 *   `onLoss`: called when a lost bet is among them
 */
export function SettledBanner({ slate, go, onLoss }) {
  const bets = useTrackedBets(slate)
  const focusAfter = useFocusAfter()
  const [news, setNews] = useState(/** @type {TrackedBet[]} */ ([]))
  useEffect(() => {
    const { settled, next } = diffSettled(bets, readSeen())
    try { window.localStorage.setItem(SEEN_KEY, JSON.stringify(next)) } catch { /* storage blocked: notices may repeat */ }
    // Notices arrive with data that loads asynchronously (graded slates); merge them in.
    if (settled.some((b) => b.status === 'lost')) onLoss?.()
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (settled.length) setNews((n) => [...n.filter((x) => !settled.some((s) => s.id === x.id)), ...settled])
  }, [bets, onLoss])
  if (!news.length) return null
  const won = news.filter((b) => b.status === 'won').length
  return (
    <div className={`settled-banner ${won ? 'has-win' : ''}`} role="status">
      <Trophy {...ICON} aria-hidden="true" />
      <p>
        {news.length === 1 ? 'A tracked bet settled since your last visit: ' : `${news.length} tracked bets settled since your last visit: `}
        {news.slice(0, 3).map((b, i) => <span key={b.id}>{i ? '; ' : ''}{describe(b)}</span>)}
        {news.length > 3 && <span>; and {news.length - 3} more</span>}.
      </p>
      <button type="button" className="btn btn--ghost" onClick={() => { setNews([]); go('/tracker') }}>View tracker</button>
      <IconButton icon={X} label="Dismiss" onClick={() => { focusAfter(() => document.querySelector('h1')); setNews([]) }} />
    </div>
  )
}
