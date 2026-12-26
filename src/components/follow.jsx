// Following teams and competitions, the part every page loads: the star in the match list, and the
// places of the rest (following.jsx), which loads with the first opened match or for a reader who
// follows something.
import { Star } from 'lucide-react'
import { ICON } from './ui.jsx'
import { lazyParts } from '../lib/lazyPart.jsx'
import { useFollowed, isFollowed, anyFollowed } from '../hooks/useFollowed.js'

/** Marks a followed team or competition in the match list. @param {{ sport: string, name?: string | null, kind?: 'competition' }} props */
export function FollowMark({ sport, name, kind }) {
  return isFollowed(useFollowed(), sport, name, kind) && <><Star {...ICON} size={12} fill="currentColor" /><span className="sr-only">Followed: </span> </>
}

/** What a row says above the teams: the sport or, where only one sport is listed or it is followed, the competition. */
/** @param {{ match: import('../lib/matches.js').ViewMatch, showSport: boolean }} props */
export function MatchHeading({ match: m, showSport }) {
  const on = isFollowed(useFollowed(), m.sportKey, m.league, 'competition')
  return <><FollowMark sport={m.sportKey} name={m.league} kind="competition" />{showSport && !on ? m.sportName : (m.league || m.sportName)}</>
}

const part = lazyParts(() => import('./following.jsx'), anyFollowed)
const room = <div className="toolbar"><span className="btn is-placeholder" aria-hidden="true">.</span></div>
export const FollowButtons = part((m) => m.FollowButtons, room)
const Filter = part((m) => m.FollowingFilter, room)
const PanelPart = part((m) => m.FollowingPanel)

/** @param {import('react').ComponentProps<typeof Filter>} props */
export const FollowingFilter = (props) => (useFollowed().length > 0 || props.on) && <Filter {...props} />
/** @param {import('react').ComponentProps<typeof PanelPart>} props */
export const FollowingPanel = (props) => useFollowed().length > 0 && <PanelPart {...props} />
