// Followed teams and competitions: the buttons on an opened match, the "Following" filter and the
// Overview panel. Loaded by follow.jsx when one is needed.
import { useRef } from 'react'
import { Star, X } from 'lucide-react'
import { Panel, EmptyState, ICON } from './ui.jsx'
import CalendarButton from './CalendarButton.jsx'
import NoticeSwitch from './NoticeSwitch.jsx'
import { ResultBadge } from './predictions.jsx'
import { useFocusAfter } from '../hooks/useFocusAfter.js'
import { useFollowed, isFollowed, hasFollowed, toggleFollow } from '../hooks/useFollowed.js'

/** @typedef {import('../lib/matches.js').ViewMatch} ViewMatch */

/** What the calendar file needs of matches not decided or postponed. @param {ViewMatch[]} ms */
const forCalendar = (ms) => ms.filter((m) => !m.result && !m.postponed).map((m) => ({ sport: m.sportKey, matchId: m.id, home: m.home, away: m.away, kickoffUtc: m.kickoffUtc }))

/** One for each team and, where a source names it, the competition. */
/** @param {{ match: ViewMatch }} props */
export function FollowButtons({ match: m }) {
  const list = useFollowed()
  const button = (/** @type {string | null | undefined} */ name, /** @type {'competition' | undefined} */ kind = undefined) => {
    if (!name) return null
    const on = isFollowed(list, m.sportKey, name, kind)
    return (
      <button key={`${kind}|${name}`} type="button" className="btn btn--ghost" onClick={() => toggleFollow(m.sportKey, name, kind)}>
        <Star {...ICON} size={14} fill={on ? 'currentColor' : 'none'} /> {on ? 'Unfollow' : 'Follow'} {name}
      </button>
    )
  }
  return <div className="toolbar">{button(m.home)}{button(m.away)}{button(m.league, 'competition')}<CalendarButton matches={forCalendar([m])} ghost /></div>
}

/**
 * The "Following" switch above the match list; when on, what is followed, each with its way out.
 * @param {{ matches: ViewMatch[], on: boolean, onChange: (on: boolean) => void }} props
 */
export function FollowingFilter({ matches, on, onChange }) {
  const list = useFollowed()
  const focusAfter = useFocusAfter()
  const switchRef = useRef(/** @type {HTMLButtonElement | null} */ (null))
  return (
    <div className="toolbar">
      <button ref={switchRef} type="button" className={`btn ${on ? 'btn--primary' : ''}`} aria-pressed={on} onClick={() => onChange(!on)}>
        <Star {...ICON} size={14} /> Following <span className="num">({matches.filter((m) => hasFollowed(list, m)).length})</span>
      </button>
      {on && list.map((t) => (
        <button key={`${t.kind}|${t.sport}|${t.name}`} type="button" className="btn btn--ghost" aria-label={`Unfollow ${t.name}`} onClick={() => { focusAfter(() => switchRef.current); toggleFollow(t.sport, t.name, t.kind) }}>
          {t.name} <X {...ICON} size={14} />
        </button>
      ))}
    </div>
  )
}

/** A league day can have dozens of matches: the panel shows this many and says how many more there are. */
export const PANEL_MATCHES = 8

/** This slate's matches of the followed teams and competitions. */
/** @param {{ matches: ViewMatch[], go: (path: string, params?: Record<string, string>) => void }} props */
export function FollowingPanel({ matches, go }) {
  const list = useFollowed()
  const mine = matches.filter((m) => hasFollowed(list, m))
  return (
    <Panel title="Following" id="dash-following" actions={<button type="button" className="btn btn--ghost" onClick={() => go('/predictions', { teams: 'followed' })}>See their picks</button>}>
      {mine.length ? (
        <ul className="compact-list">
          {mine.slice(0, PANEL_MATCHES).map((m) => (
            <li key={`${m.sportKey}:${m.id}`}>
              <span className="compact-match">{m.home} <span className="muted">v</span> {m.away}</span>
              <span className="compact-meta"><span className="muted num">{[m.kickoffDay, m.time ?? m.kickoff].filter(Boolean).join(' ')}</span> <ResultBadge status={m.status} score={m.result?.score} /></span>
            </li>
          ))}
          {mine.length > PANEL_MATCHES && <li className="muted">and {mine.length - PANEL_MATCHES} more under Predictions</li>}
        </ul>
      ) : <EmptyState title="No match you follow">None of the teams and competitions you follow is listed for this day.</EmptyState>}
      <div className="toolbar"><CalendarButton matches={forCalendar(mine)} ghost /></div>
      <NoticeSwitch kind="matches" />
    </Panel>
  )
}
