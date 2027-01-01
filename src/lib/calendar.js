// Kick-offs as a calendar file (RFC 5545, iteration 197): the teams and the start, for a phone's or
// computer's own calendar. Other people may see that calendar, so an event names no site, pick, price or link.
import { legMatch } from './matches.js'

/** @typedef {{ sport: string, matchId: string, home: string, away: string, kickoffUtc: string }} KickOff */

/** How long an event is shown: no source says when a match ends, and the event says so. */
const SHOWN_MS = 2 * 3_600_000

/** One line of the file, at most 75 bytes: longer ones go on after a line break and a space. @param {string} line */
function fold(line) {
  const size = (/** @type {string} */ c) => new TextEncoder().encode(c).length
  let out = ''
  let used = 0
  for (const c of line) {
    if (used + size(c) > 75) { out += '\r\n '; used = 1 }
    out += c
    used += size(c)
  }
  return out
}
/** @param {string} s */
const text = (s) => s.replace(/\s+/g, ' ').trim().replace(/[\\;,]/g, '\\$&')
const stamp = (/** @type {number} */ t) => new Date(t).toISOString().replace(/[-:]|\.\d+/g, '')

/**
 * The matches still to start, each once, earliest first; and how many have no exact start and cannot be added.
 * @param {Array<{ sport?: string | null, matchId?: string | null, home?: string | null, away?: string | null, kickoffUtc?: string | null }>} matches
 * @param {number} [now]
 */
export function kickOffs(matches, now = Date.now()) {
  /** @type {Map<string, KickOff>} */
  const list = new Map()
  const untimed = new Set()
  for (const { sport, matchId, home, away, kickoffUtc } of matches) {
    if (!sport || !matchId || !home || !away) continue
    const at = Date.parse(kickoffUtc ?? '')
    if (!Number.isFinite(at)) untimed.add(`${sport}|${matchId}`)
    else if (at > now) list.set(`${sport}|${matchId}|${new Date(at).toISOString().slice(0, 10)}`, { sport, matchId, home, away, kickoffUtc: new Date(at).toISOString() })
  }
  return { list: [...list.values()].sort((a, b) => a.kickoffUtc.localeCompare(b.kickoffUtc)), untimed: untimed.size }
}

/**
 * The matches of an accumulator's selections, at their start as now listed; a postponed or finished one is left out.
 * @param {Array<{ date?: string | null, sport?: string | null, matchId?: string | null, home?: string | null, away?: string | null, kickoffUtc?: string | null }>} legs
 * @param {Parameters<typeof legMatch>[1]} slates
 */
export function legMatches(legs, slates) {
  return legs.flatMap((l) => {
    const m = /** @type {import('./matches.js').SlateMatch | null} */ (legMatch(l, slates))
    if (m?.result || m?.postponed) return []
    return [{ sport: l.sport, matchId: m?.id ?? l.matchId, home: l.home, away: l.away, kickoffUtc: m?.kickoffUtc ?? l.kickoffUtc }]
  })
}

/**
 * The file. A match keeps its UID and a later file has a higher SEQUENCE, so a calendar that knows the match
 * can move it instead of adding it twice. No reminder is set: that is the reader's choice.
 * @param {KickOff[]} list @param {number} [now]
 */
export function icsText(list, now = Date.now()) {
  return `${[
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Kick-offs//Kick-offs//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    ...list.flatMap((m) => {
      const at = Date.parse(m.kickoffUtc)
      return [
        'BEGIN:VEVENT',
        `UID:${encodeURIComponent(`${m.sport}-${m.matchId}-${m.kickoffUtc.slice(0, 10)}`)}@kick-offs`,
        `DTSTAMP:${stamp(now)}`, `SEQUENCE:${Math.floor(now / 60_000)}`, `DTSTART:${stamp(at)}`, `DTEND:${stamp(at + SHOWN_MS)}`,
        `SUMMARY:${text(`${m.home} v ${m.away}`)}`,
        `DESCRIPTION:${text('The start can change: check it on the day. The end is a guess.')}`,
        'TRANSP:TRANSPARENT', // the reader is not marked as busy
        'END:VEVENT',
      ]
    }),
    'END:VCALENDAR',
  ].map(fold).join('\r\n')}\r\n`
}
