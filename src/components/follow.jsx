// Followed teams: the buttons on an opened match, the "My teams" filter and the Overview panel.
import { Star, X } from 'lucide-react'
import { Panel, EmptyState, ICON } from './ui.jsx'
import { ResultBadge } from './predictions.jsx'
import { useFollowed, isFollowed, hasFollowed, toggleFollow } from '../hooks/useFollowed.js'

/** @typedef {import('../lib/matches.js').ViewMatch} ViewMatch */

/** Marks a followed team in the match list. @param {{ sport: string, name?: string | null }} props */
export function FollowMark({ sport, name }) {
  return isFollowed(useFollowed(), sport, name) && <><Star {...ICON} size={12} fill="currentColor" /><span className="sr-only">Followed: </span> </>
}

/** @param {{ match: Pick<ViewMatch, 'sportKey' | 'home' | 'away'> }} props */
export function FollowButtons({ match: m }) {
  const teams = useFollowed()
  return (
    <div className="toolbar">
      {[m.home ?? '', m.away ?? ''].map((name) => {
        const on = isFollowed(teams, m.sportKey, name)
        return (
          <button key={name} type="button" className="btn btn--ghost" onClick={() => toggleFollow(m.sportKey, name)}>
            <Star {...ICON} size={14} fill={on ? 'currentColor' : 'none'} /> {on ? 'Unfollow' : 'Follow'} {name}
          </button>
        )
      })}
    </div>
  )
}

/**
 * The "My teams" switch above the match list; when on, the teams, each with its way out.
 * @param {{ matches: ViewMatch[], on: boolean, onChange: (on: boolean) => void }} props
 */
export function MyTeamsFilter({ matches, on, onChange }) {
  const teams = useFollowed()
  if (!teams.length && !on) return null
  return (
    <div className="toolbar">
      <button type="button" className={`btn ${on ? 'btn--primary' : ''}`} aria-pressed={on} onClick={() => onChange(!on)}>
        <Star {...ICON} size={14} /> My teams <span className="num">({matches.filter((m) => hasFollowed(teams, m)).length})</span>
      </button>
      {on && teams.map((t) => (
        <button key={`${t.sport}|${t.name}`} type="button" className="btn btn--ghost" aria-label={`Unfollow ${t.name}`} onClick={() => toggleFollow(t.sport, t.name)}>
          {t.name} <X {...ICON} size={14} />
        </button>
      ))}
    </div>
  )
}

/** The followed teams' matches on this slate; nothing until a team is followed. */
/** @param {{ matches: ViewMatch[], go: (path: string, params?: Record<string, string>) => void }} props */
export function MyTeamsPanel({ matches, go }) {
  const teams = useFollowed()
  if (!teams.length) return null
  const mine = matches.filter((m) => hasFollowed(teams, m))
  return (
    <Panel title="My teams" id="dash-teams" actions={<button type="button" className="btn btn--ghost" onClick={() => go('/predictions', { teams: 'followed' })}>See their picks</button>}>
      {mine.length ? (
        <ul className="compact-list">
          {mine.map((m) => (
            <li key={`${m.sportKey}:${m.id}`}>
              <span className="compact-match">{m.home} <span className="muted">v</span> {m.away}</span>
              <span className="compact-meta"><span className="muted num">{[m.kickoffDay, m.time ?? m.kickoff].filter(Boolean).join(' ')}</span> <ResultBadge status={m.status} score={m.result?.score} /></span>
            </li>
          ))}
        </ul>
      ) : <EmptyState title="No match for your teams">None of the teams you follow is listed for this day.</EmptyState>}
    </Panel>
  )
}
