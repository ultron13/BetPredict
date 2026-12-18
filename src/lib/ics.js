// "Add to calendar" for a match (2026-12-18): a one-event iCalendar file (RFC 5545) built in the
// browser. Loaded only when the button is pressed, so match rows carry none of it.

const pad = (n) => String(n).padStart(2, '0')
/** A UTC instant in iCalendar's basic form: 20261218T150000Z. */
export const icsStamp = (t) => {
  const d = new Date(t)
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
}
/** Text escaped for an iCalendar value (backslash, semicolon, comma, newline). */
export const icsText = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')

/** Lines folded at 75 octets, as RFC 5545 asks (continuation lines start with a space). */
function fold(line) {
  const bytes = new TextEncoder().encode(line)
  if (bytes.length <= 75) return line
  const out = []
  let cur = ''
  let size = 0
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length
    if (size + n > (out.length ? 74 : 75)) { out.push(cur); cur = ''; size = 0 }
    cur += ch
    size += n
  }
  out.push(cur)
  return out.join('\r\n ')
}

/** Typical match lengths, for the event's end. */
const DURATION_MIN = { football: 120, basketball: 150, tennis: 180, cricket: 480, baseball: 180, 'american-football': 210, 'ice-hockey': 150, rugby: 120 }

/**
 * The calendar file for a match with a UTC kick-off; null without one (a time the source gave
 * without a zone cannot be placed in a calendar safely).
 */
export function matchIcs(m, { now = Date.now(), url = '' } = {}) {
  const start = Date.parse(m?.kickoffUtc ?? '')
  if (!Number.isFinite(start)) return null
  const minutes = DURATION_MIN[m.sportKey] ?? 120
  const pick = m.headline ? `BetPredict top pick: ${m.headline.pick} (${m.headline.market}). Predictions are opinions, not guarantees. 18+.` : 'BetPredict match.'
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//BetPredict//Match//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${icsText(`${m.sportKey ?? 'match'}-${m.id}@betpredict`)}`,
    `DTSTAMP:${icsStamp(now)}`,
    `DTSTART:${icsStamp(start)}`,
    `DTEND:${icsStamp(start + minutes * 60_000)}`,
    `SUMMARY:${icsText(`${m.home} v ${m.away}`)}`,
    `DESCRIPTION:${icsText(`${m.league || m.sportName || ''}${m.league || m.sportName ? '. ' : ''}${pick}`)}`,
    ...(url ? [`URL:${icsText(url)}`] : []),
    'BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(`${m.home} v ${m.away} starts in 30 minutes`)}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ]
  return `${lines.map(fold).join('\r\n')}\r\n`
}

/** A safe file name: "arsenal-v-chelsea.ics". */
export const icsFileName = (m) => `${`${m.home}-v-${m.away}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'match'}.ics`
