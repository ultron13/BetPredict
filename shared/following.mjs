// Is a match one the reader follows (iterations 125 and 145)? Used by the page and, for notices sent
// to a phone, by the server. A team or competition is matched by its normalised name within its
// sport, so "Man City" and "Manchester City" are one team while a women's or youth side stays its own.
import { teamKey } from './identity.mjs'
import { competitionKey } from './competition.mjs'

/** @typedef {{ sport: string, name: string, kind?: 'competition' }} Followed a team unless `kind` says otherwise */
export const MAX_FOLLOWED = 100

/** @param {Followed[]} list @param {string} sport @param {string | null | undefined} name @param {'competition'} [kind] */
export function isFollowed(list, sport, name, kind) {
  // teamKey knows Latin letters only: a name without any has no key and stands for itself.
  const key = (/** @type {string | null | undefined} */ n) => (kind ? competitionKey(n) : teamKey(n) || n)
  return Boolean(name) && list.some((t) => t.sport === sport && t.kind === kind && key(t.name) === key(name))
}
/** @param {Followed[]} list @param {{ sportKey: string, home?: string | null, away?: string | null, league?: string | null }} m */
export const hasFollowed = (list, m) => isFollowed(list, m.sportKey, m.home) || isFollowed(list, m.sportKey, m.away) || isFollowed(list, m.sportKey, m.league, 'competition')
