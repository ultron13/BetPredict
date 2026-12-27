// What the notices are about (iteration 146): shared by the page and, for those sent to a phone
// (iteration 151), the server, so the two cannot disagree. Facts only: never a price or a reason to bet.
import { hasFollowed } from './following.mjs'

/** @typedef {import('../scripts/lib/slate.mjs').SlSlate} Slate */
/** @typedef {{ key: string, at: string, home: string, away: string, date: string }} SoonMatch `at`: its start (UTC); `date`: its slate */

/** How long before the start a followed match is announced. */
export const SOON_MS = 60 * 60 * 1000
/** How many matches a notice names; it counts the rest. */
export const NAMED = 3

/**
 * The followed matches that start within the hour, soonest first. Only those with a stated time
 * zone (`kickoffUtc`): any other start could be hours out.
 * @param {Array<Slate | null | undefined>} slates today's and tomorrow's: a match after midnight is on the second
 * @param {import('./following.mjs').Followed[]} followed @param {Record<string, string>} seen @param {number} now
 */
export function startingSoon(slates, followed, seen, now) {
  /** @type {Map<string, SoonMatch>} */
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

/** How many of a day's tickets are posted: none while they may still change (I-20). @param {Slate | null | undefined} slate */
export const postedCount = (slate) => (slate?.accumulatorsMeta?.provisional ? 0
  : (/** @type {Array<{ status?: unknown }> | undefined} */ (slate?.accumulators) ?? []).filter((a) => a.status === 'built').length)
