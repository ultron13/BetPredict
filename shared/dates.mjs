// Calendar dates in the app's time zone. A slate is "the matches of a day" for BetPredict's
// users, who are in South Africa: its date must be the local date there, not the UTC date
// (between 00:00 and 02:00 SAST the UTC date is still yesterday).

export const DEFAULT_TZ = 'Africa/Johannesburg'

/** The configured zone (env SLATE_TZ), or the default when unset or not a valid IANA zone. */
export function slateZone(env = process.env) {
  const tz = env?.SLATE_TZ
  if (!tz) return DEFAULT_TZ
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz })
    return tz
  } catch {
    return DEFAULT_TZ
  }
}

/** YYYY-MM-DD of `date` (Date, ISO string or ms) in `tz`; null for an invalid date. */
export function localDate(date = new Date(), tz = DEFAULT_TZ) {
  const d = date instanceof Date ? date : new Date(date)
  if (Number.isNaN(d.getTime())) return null
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

/** The ISO date `days` after `iso` (calendar arithmetic, no zone involved). */
export function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
