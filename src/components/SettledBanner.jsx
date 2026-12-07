// "Since your last visit" notice: tracked bets that were pending when last seen and
// have since settled. Last-seen statuses are kept in this browser.
import { useEffect, useState } from 'react'
import { Trophy, X } from 'lucide-react'
import { ICON, IconButton } from './ui.jsx'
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

/**
 * Compare bets with the last-seen statuses. Returns the bets that settled since
 * (seen as pending, now settled) and the next seen map. A settled status is never
 * replaced by pending, so a slate that has not loaded yet cannot cause a repeat.
 */
export function diffSettled(bets, seen) {
  const next = {}
  const settled = []
  for (const b of bets) {
    const before = seen[b.id]
    if (before === 'pending' && SETTLED.has(b.status)) settled.push(b)
    next[b.id] = SETTLED.has(before) && b.status === 'pending' ? before : b.status
  }
  return { settled, next }
}

const signed = (n, c) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${money(Math.abs(n), c)}`

function describe(b) {
  if (b.status === 'won') return <><strong>{b.name}</strong> won{b.profit != null && <> ({signed(b.profit, b.currency)})</>}</>
  if (b.status === 'lost') return <><strong>{b.name}</strong> lost</>
  return <><strong>{b.name}</strong> was void</>
}

export function SettledBanner({ slate, go }) {
  const bets = useTrackedBets(slate)
  const [news, setNews] = useState([])
  useEffect(() => {
    const { settled, next } = diffSettled(bets, readSeen())
    try { window.localStorage.setItem(SEEN_KEY, JSON.stringify(next)) } catch { /* storage blocked: notices may repeat */ }
    // Notices arrive with data that loads asynchronously (graded slates); merge them in.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (settled.length) setNews((n) => [...n.filter((x) => !settled.some((s) => s.id === x.id)), ...settled])
  }, [bets])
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
      <IconButton icon={X} label="Dismiss" onClick={() => setNews([])} />
    </div>
  )
}
