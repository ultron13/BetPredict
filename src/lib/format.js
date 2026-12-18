// Formatting helpers. Pure; locale fixed to en-GB for consistent dates.
import { localDate, slateZone } from '../../shared/dates.mjs'

/**
 * @typedef {{ kickoffUtc?: string | null, kickoff?: string | null }} KickoffLike a match's stated and UTC kick-off
 * @typedef {string | null | undefined} IsoDay a calendar date "YYYY-MM-DD", or nothing
 */

const noon = (/** @type {string} */ iso) => new Date(`${iso}T12:00:00`)

export const fmtDateLong = (/** @type {IsoDay} */ iso) =>
  iso ? noon(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '—'

export const fmtDateShort = (/** @type {IsoDay} */ iso) =>
  iso ? noon(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '—'

export const fmtDayMonth = (/** @type {IsoDay} */ iso) => (iso ? noon(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '—')

export const fmtDateTime = (/** @type {string | null | undefined} */ iso) =>
  iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'

/**
 * A kick-off in the viewer's own clock time ("16:00" in Johannesburg for 14:00 UTC). Sources'
 * times are stored in UTC and were shown unlabelled, so a viewer outside UTC read every
 * start as hours early (2026-12-13). Without a UTC instant the stated time is shown as given.
 * @param {KickoffLike | null | undefined} x @param {string | null} [timeZone]
 */
export function fmtKickoff(x, timeZone) {
  const t = Date.parse(x?.kickoffUtc ?? '')
  if (!Number.isFinite(t)) return x?.kickoff && x.kickoff !== 'TBD' ? x.kickoff : null
  return new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...(timeZone ? { timeZone } : {}) })
}

/**
 * A match's kick-off for its detail view, with the zone named (README: "show times in the
 * user's time zone with the zone name on detail views"): "Sun 13 Dec, 16:00
 * Africa/Johannesburg time (14:00 UTC)". A time without a UTC instant is labelled as the source's.
 * @param {KickoffLike | null | undefined} x @param {string | null} [timeZone]
 */
export function kickoffDetail(x, timeZone) {
  const t = Date.parse(x?.kickoffUtc ?? '')
  if (!Number.isFinite(t)) {
    return x?.kickoff && x.kickoff !== 'TBD' ? `${x.kickoff}, as listed by the source (time zone not stated)` : 'Time not listed yet'
  }
  const at = new Date(t)
  const zone = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const day = at.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: zone })
  const utc = at.toISOString().slice(11, 16)
  return zone === 'UTC' || zone === 'Etc/UTC' ? `${day}, ${utc} UTC` : `${day}, ${fmtKickoff(x, zone)} ${zone.replace(/_/g, ' ')} time (${utc} UTC)`
}

/**
 * The viewer's calendar date ("YYYY-MM-DD") of a UTC instant; null without one.
 * @param {string | null | undefined} iso @param {string | null} [timeZone]
 */
export function localDateOf(iso, timeZone) {
  const t = Date.parse(iso ?? '')
  if (!Number.isFinite(t)) return null
  return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', ...(timeZone ? { timeZone } : {}) }).format(new Date(t))
}

/**
 * "3 min ago" / "5 h ago" / "2 d ago" relative to `now`.
 * @param {string | null | undefined} iso @param {number} [now]
 */
export function fmtAgo(iso, now = Date.now()) {
  if (!iso) return '—'
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000))
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 48) return `${h} h ago`
  return `${Math.round(h / 24)} d ago`
}

/** Probability 0..1 → "62%". */
export const fmtProb = (/** @type {number | null | undefined} */ p) => (typeof p === 'number' && Number.isFinite(p) ? `${Math.round(p * 100)}%` : '—')

/** Accuracy already in percent (e.g. 61.5) → "61.5%". */
export const fmtPct = (/** @type {number | null | undefined} */ v) => (typeof v === 'number' && Number.isFinite(v) ? `${v < 0 ? '−' : ''}${Number.isInteger(v) ? Math.abs(v) : Math.abs(v).toFixed(1)}%` : '—')

export const fmtOdds = (/** @type {number | null | undefined} */ o) => (typeof o === 'number' && Number.isFinite(o) ? o.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—')

export const fmtInt = (/** @type {number | null | undefined} */ n) => (typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString('en-GB') : '—')

/** Local calendar date as YYYY-MM-DD. */
export const localISODate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/**
 * Today in the slates' time zone (Africa/Johannesburg): the day "Today", "Tomorrow" and the
 * slate dates mean. Not the viewer's local date: live 2026-12-14 at 21:30 in Honolulu the day
 * switch said "Today Sun 13 Dec" over 14 Dec's slate and offered it again as "Tomorrow".
 * Kick-off times are still shown in the viewer's zone.
 */
export const slateToday = (now = new Date()) => /** @type {string} */ (localDate(now, slateZone()))
