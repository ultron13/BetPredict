// "Add to calendar" for an upcoming match (2026-12-18).
import { describe, it, expect, vi, afterEach } from 'vitest'
import { matchIcs, icsFileName, icsStamp, icsText } from '../../src/lib/ics.js'
import { addToCalendar } from '../../src/components/MatchRow.jsx'

const m = { id: 'x1', sportKey: 'football', league: 'Premier League', home: 'Atlético, B', away: 'Hull; City', kickoffUtc: '2026-12-18T15:00:00Z', headline: { pick: 'Hull to win', market: 'Match Result' } }
afterEach(() => vi.restoreAllMocks())

describe('calendar files', () => {
  it('builds one event with a reminder, in UTC, escaped', () => {
    const ics = matchIcs(m, { now: Date.parse('2026-12-17T10:00:00Z'), url: 'https://bp.example/predictions?match=x1' })
    const lines = ics.split('\r\n')
    expect(lines[0]).toBe('BEGIN:VCALENDAR')
    expect(ics).toContain('DTSTART:20261218T150000Z')
    expect(ics).toContain('DTEND:20261218T170000Z')
    expect(ics).toContain('DTSTAMP:20261217T100000Z')
    expect(ics).toContain('SUMMARY:Atlético\\, B v Hull\\; City')
    expect(ics).toContain('TRIGGER:-PT30M')
    expect(ics).toContain('UID:football-x1@betpredict')
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true)
    // Every physical line is at most 75 octets.
    for (const l of lines) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75)
    expect(ics.replace(/\r\n /g, '')).toContain('BetPredict top pick: Hull to win (Match Result)')
  })
  it('uses the sport\'s usual length, and needs a UTC kick-off', () => {
    expect(matchIcs({ ...m, sportKey: 'tennis', headline: null, league: '' })).toContain('DTEND:20261218T180000Z')
    expect(matchIcs({ ...m, sportKey: 'curling', headline: null, league: '', sportName: '' })).toContain('DESCRIPTION:BetPredict match.')
    expect(matchIcs({ ...m, kickoffUtc: null })).toBeNull()
    expect(matchIcs(null)).toBeNull()
  })
  it('helpers', () => {
    expect(icsStamp(Date.UTC(2026, 0, 2, 3, 4, 5))).toBe('20260102T030405Z')
    expect(icsText('a\\b\nc')).toBe('a\\\\b\\nc')
    expect(icsFileName(m)).toBe('atletico-b-v-hull-city.ics')
    expect(icsFileName({ home: '★', away: '☆' })).toBe('v.ics')
    expect(icsFileName({ home: '', away: '' })).toBe('v.ics')
  })
  it('the button downloads the file', async () => {
    const created = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    await addToCalendar(m)
    expect(click).toHaveBeenCalledTimes(1)
    expect(created.mock.calls[0][0].type).toBe('text/calendar;charset=utf-8')
    await addToCalendar({ ...m, kickoffUtc: null })
    expect(click).toHaveBeenCalledTimes(1)
  })
})
