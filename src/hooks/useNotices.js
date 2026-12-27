// The notices a reader has asked for (iteration 146), and which they have already seen; kept in
// this browser. Both are off until turned on. They only inform: never a price or a reason to bet.
import { browserStore } from '../lib/browserStore.js'

/** @typedef {'matches' | 'tickets'} NoticeKind a followed match starts soon; the day's accumulators are posted */
/**
 * `ticketsSeen` is the last day whose accumulators were seen; `matchesSeen` maps a match whose notice was closed to its start;
 * `push` is the account that gets them on this device too (src/lib/push.js), or empty.
 * @typedef {{ matches: boolean, tickets: boolean, ticketsSeen: string, matchesSeen: Record<string, string>, push: string }} Notices
 */
export const NOTICES_KEY = 'betpredict.notices'

/** @type {Notices} */
const OFF = { matches: false, tickets: false, ticketsSeen: '', matchesSeen: {}, push: '' }
const store = browserStore(NOTICES_KEY, (raw) => {
  const v = /** @type {Partial<Notices> | null} */ (JSON.parse(raw ?? 'null'))
  return {
    matches: v?.matches === true, tickets: v?.tickets === true,
    ticketsSeen: typeof v?.ticketsSeen === 'string' ? v.ticketsSeen : '',
    matchesSeen: Object.fromEntries(Object.entries(v?.matchesSeen ?? {}).filter(([, at]) => typeof at === 'string')),
    push: typeof v?.push === 'string' ? v.push : '',
  }
}, OFF, JSON.stringify)
export const useNotices = store.use

/** @param {NoticeKind} kind @param {boolean} on */
export const setNotice = (kind, on) => store.set({ ...store.get(), [kind]: on })

/** @param {string} userId the account whose notices come to this device, or '' for none */
export const setPush = (userId) => store.set({ ...store.get(), push: userId })

/** The day's accumulators have been seen. @param {string} date */
export function seeTickets(date) {
  const v = store.get()
  if (v.ticketsSeen < date) store.set({ ...v, ticketsSeen: date })
}

/** Closes these matches' notice; those already started are forgotten. */
/** @param {Array<{ key: string, at: string }>} list @param {number} [now] */
export function seeMatches(list, now = Date.now()) {
  const v = store.get()
  const kept = Object.entries(v.matchesSeen).filter(([, at]) => Date.parse(at) > now)
  store.set({ ...v, matchesSeen: Object.fromEntries([...kept, ...list.map((m) => [m.key, m.at])]) })
}
