// The teams (iteration 125) and competitions (iteration 145) the reader follows, kept in this
// browser; how a name is matched: shared/following.mjs.
import { MAX_FOLLOWED, isFollowed } from '../../shared/following.mjs'
import { browserStore } from '../lib/browserStore.js'

/** @typedef {import('../../shared/following.mjs').Followed} Followed */
export { MAX_FOLLOWED, hasFollowed, isFollowed } from '../../shared/following.mjs'
export const FOLLOWED_KEY = 'betpredict.teams' // its name from before competitions: kept, with what it holds

const store = browserStore(FOLLOWED_KEY, (raw) => /** @type {Followed[]} */ (JSON.parse(raw ?? '[]')
  .filter((/** @type {Partial<Followed> | null} */ t) => typeof t?.sport === 'string' && typeof t.name === 'string' && t.name)
  .slice(0, MAX_FOLLOWED)), [], JSON.stringify)
export const useFollowed = store.use
export const anyFollowed = () => store.get().length > 0

/** Follow, or stop. @param {string} sport @param {string} name @param {'competition'} [kind] */
export function toggleFollow(sport, name, kind) {
  const list = store.get()
  const rest = list.filter((t) => !isFollowed([t], sport, name, kind))
  store.set(rest.length < list.length ? rest : [...list, { sport, name, ...(kind ? { kind } : {}) }].slice(-MAX_FOLLOWED))
}
