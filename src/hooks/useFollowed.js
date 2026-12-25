// The teams the reader follows (iteration 125), kept in this browser. A team is matched by its
// normalised name within its sport, so "Man City" and "Manchester City" are one team while a
// women's or youth side stays its own.
import { teamKey } from '../../shared/identity.mjs'
import { browserStore } from '../lib/browserStore.js'

/** @typedef {{ sport: string, name: string }} FollowedTeam */
export const TEAMS_KEY = 'betpredict.teams'
export const MAX_TEAMS = 100

const store = browserStore(TEAMS_KEY, (raw) => /** @type {FollowedTeam[]} */ (JSON.parse(raw ?? '[]')
  .filter((/** @type {Partial<FollowedTeam> | null} */ t) => typeof t?.sport === 'string' && typeof t.name === 'string' && t.name)
  .slice(0, MAX_TEAMS)), [], JSON.stringify)
export const useFollowed = store.use

/** @param {FollowedTeam[]} list @param {string} sport @param {string | null | undefined} name */
export const isFollowed = (list, sport, name) => list.some((t) => t.sport === sport && teamKey(t.name) === teamKey(name ?? ''))
/** @param {FollowedTeam[]} list @param {{ sportKey: string, home?: string | null, away?: string | null }} m */
export const hasFollowed = (list, m) => isFollowed(list, m.sportKey, m.home) || isFollowed(list, m.sportKey, m.away)

/** Follow a team, or stop. @param {string} sport @param {string} name */
export function toggleFollow(sport, name) {
  const list = store.get()
  const rest = list.filter((t) => !isFollowed([t], sport, name))
  store.set(rest.length < list.length ? rest : [...list, { sport, name }].slice(-MAX_TEAMS))
}
