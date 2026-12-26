// The teams (iteration 125) and competitions (iteration 145) the reader follows, kept in this
// browser. Each is matched by its normalised name within its sport, so "Man City" and "Manchester
// City" are one team while a women's or youth side stays its own.
import { teamKey } from '../../shared/identity.mjs'
import { competitionKey } from '../../shared/competition.mjs'
import { browserStore } from '../lib/browserStore.js'

/** @typedef {{ sport: string, name: string, kind?: 'competition' }} Followed a team unless `kind` says otherwise */
export const FOLLOWED_KEY = 'betpredict.teams' // its name from before competitions: kept, with what it holds
export const MAX_FOLLOWED = 100

const store = browserStore(FOLLOWED_KEY, (raw) => /** @type {Followed[]} */ (JSON.parse(raw ?? '[]')
  .filter((/** @type {Partial<Followed> | null} */ t) => typeof t?.sport === 'string' && typeof t.name === 'string' && t.name)
  .slice(0, MAX_FOLLOWED)), [], JSON.stringify)
export const useFollowed = store.use
export const anyFollowed = () => store.get().length > 0

/** @param {Followed[]} list @param {string} sport @param {string | null | undefined} name @param {'competition'} [kind] */
export function isFollowed(list, sport, name, kind) {
  // teamKey knows Latin letters only: a name without any has no key and stands for itself.
  const key = (/** @type {string | null | undefined} */ n) => (kind ? competitionKey(n) : teamKey(n) || n)
  return Boolean(name) && list.some((t) => t.sport === sport && t.kind === kind && key(t.name) === key(name))
}
/** @param {Followed[]} list @param {{ sportKey: string, home?: string | null, away?: string | null, league?: string | null }} m */
export const hasFollowed = (list, m) => isFollowed(list, m.sportKey, m.home) || isFollowed(list, m.sportKey, m.away) || isFollowed(list, m.sportKey, m.league, 'competition')

/** Follow, or stop. @param {string} sport @param {string} name @param {'competition'} [kind] */
export function toggleFollow(sport, name, kind) {
  const list = store.get()
  const rest = list.filter((t) => !isFollowed([t], sport, name, kind))
  store.set(rest.length < list.length ? rest : [...list, { sport, name, ...(kind ? { kind } : {}) }].slice(-MAX_FOLLOWED))
}
