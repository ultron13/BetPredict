// The notices a reader has asked for (iteration 146), and which they have already seen; kept in
// this browser. Both are off until turned on. They only inform: never a price or a reason to bet.
import { hasFollowed } from './useFollowed.js'
import { browserStore } from '../lib/browserStore.js'

/** @typedef {import('../../scripts/lib/slate.mjs').SlSlate} Slate */
/** @typedef {'matches' | 'tickets'} NoticeKind a followed match starts soon; the day's accumulators are posted */
/**
 * `ticketsSeen` is the last day whose accumulators were seen; `matchesSeen` maps a match whose notice was closed to its start.
 * @typedef {{ matches: boolean, tickets: boolean, ticketsSeen: string, matchesSeen: Record<string, string> }} Notices
 */
export const NOTICES_KEY = 'betpredict.notices'
/** How long before the start a followed match is announced. */
export const SOON_MS = 60 * 60 * 1000

/** @type {Notices} */
const OFF = { matches: false, tickets: false, ticketsSeen: '', matchesSeen: {} }
const store = browserStore(NOTICES_KEY, (raw) => {
  const v = /** @type {Partial<Notices> | null} */ (JSON.parse(raw ?? 'null'))
  return {
    matches: v?.matches === true, tickets: v?.tickets === true,
    ticketsSeen: typeof v?.ticketsSeen === 'string' ? v.ticketsSeen : '',
    matchesSeen: Object.fromEntries(Object.entries(v?.matchesSeen ?? {}).filter(([, at]) => typeof at === 'string')),
  }
}, OFF, JSON.stringify)
export const useNotices = store.use

/** @param {NoticeKind} kind @param {boolean} on */
export const setNotice = (kind, on) => store.set({ ...store.get(), [kind]: on })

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

/**
 * The followed matches that start within the hour, soonest first. Only those with a stated time
 * zone (`kickoffUtc`): any other start could be hours out.
 * @param {Array<Slate | null | undefined>} slates today's and tomorrow's: a match after midnight is on the second
 * @param {Parameters<typeof hasFollowed>[0]} followed @param {Record<string, string>} seen @param {number} now
 */
export function startingSoon(slates, followed, seen, now) {
  /** @type {Map<string, { key: string, at: string, home: string, away: string, date: string }>} */
  const out = new Map()
  for (const s of slates) {
    for (const sport of s?.sports ?? []) {
      for (const m of sport.matches ?? []) {
        const at = m.kickoffUtc ?? ''
        const left = Date.parse(at) - now
        const key = `${sport.key}|${m.id}`
        if (!s || !(left > 0 && left <= SOON_MS) || m.postponed || m.result?.status || seen[key] === at || out.has(key)) continue
        if (hasFollowed(followed, { ...m, sportKey: sport.key })) out.set(key, { key, at, home: String(m.home), away: String(m.away), date: s.slateDate })
      }
    }
  }
  return [...out.values()].sort((a, b) => a.at.localeCompare(b.at))
}
