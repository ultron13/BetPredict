// Calendar dates in the app's time zone. A slate is "the matches of a day" for BetPredict's
// users, who are in South Africa: its date must be the local date there, not the UTC date
// (between 00:00 and 02:00 SAST the UTC date is still yesterday).

export const DEFAULT_TZ = 'Africa/Johannesburg'

/** The configured zone (env SLATE_TZ), or the default when unset or not a valid IANA zone. */
// globalThis.process: this module is shared with the browser, which has no `process` (B-06).
/**
 * A kick-off for text read by people or the assistant: the UTC instant in the app's zone,
 * labelled ("16:00 Africa/Johannesburg time (14:00 UTC)"), so "14:00" is never read as local
 * time (2026-12-13). A time without a UTC instant is labelled as the source's, zone unstated.
 */
/**
 * @param {{ kickoffUtc?: string | null, kickoff?: string | null } | null | undefined} m
 * @param {string} [tz]
 * @returns {string}
 */
export function kickoffText(m, tz = slateZone()) {
  const t = Date.parse(m?.kickoffUtc ?? '')
  if (!Number.isFinite(t)) {
    return m?.kickoff && m.kickoff !== 'TBD' ? `${m.kickoff} (as listed by the source; time zone not stated)` : 'not listed'
  }
  const at = new Date(t)
  const local = at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz })
  return tz === 'UTC' ? `${at.toISOString().slice(11, 16)} UTC` : `${local} ${tz} time (${at.toISOString().slice(11, 16)} UTC)`
}

export function slateZone(env = globalThis.process?.env) {
  const tz = env?.SLATE_TZ
  if (!tz) return DEFAULT_TZ
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz })
    return tz
  } catch {
    return DEFAULT_TZ
  }
}

/**
 * YYYY-MM-DD of `date` (Date, ISO string or ms) in `tz`; null for an invalid date.
 * @param {Date | string | number} [date]
 */
export function localDate(date = new Date(), tz = DEFAULT_TZ) {
  const d = date instanceof Date ? date : new Date(date)
  if (Number.isNaN(d.getTime())) return null
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

/** The ISO date `days` after `iso` (calendar arithmetic, no zone involved). */
/** @param {string} iso @param {number} days @returns {string} */
export function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Offset of `tz` from UTC at instant `ms`, in ms (local wall clock − UTC). */
/** @param {number} ms @param {string} tz @returns {number} */
function zoneOffset(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]))
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms
}

/**
 * The UTC instant (ISO) of a wall-clock date ("YYYY-MM-DD") and time ("HH:MM") in `tz`;
 * null for a date or time that does not exist on the calendar.
 */
/** @param {string | null | undefined} date @param {string | null | undefined} time @param {string} tz @returns {string | null} */
export function zonedToUtc(date, time, tz) {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '')
  const t = /^(\d{1,2}):(\d{2})$/.exec(time ?? '')
  if (!d || !t || +t[1] > 23 || +t[2] > 59) return null
  const wall = Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2])
  const check = new Date(wall)
  if (check.getUTCFullYear() !== +d[1] || check.getUTCMonth() !== +d[2] - 1 || check.getUTCDate() !== +d[3]) return null
  // Two passes: the offset at the first guess may differ from the offset at the answer
  // when the clock changes in between.
  let ms = wall - zoneOffset(wall, tz)
  ms = wall - zoneOffset(ms, tz)
  return new Date(ms).toISOString()
}
