// Iteration 197: kick-offs as a calendar file.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { icsText, kickOffs, legMatches } from '../../src/lib/calendar.js'
import CalendarButton from '../../src/components/CalendarButton.jsx'
import * as csv from '../../src/lib/csv.js'
import { slate, match } from '../fixtures.mjs'

const NOW = Date.parse('2026-12-04T10:00:00Z')
const game = (/** @type {string} */ matchId, /** @type {string | null} */ kickoffUtc, home = 'Arsenal', away = 'Leeds') => ({ sport: 'football', matchId, home, away, kickoffUtc })
/** A file's lines with the folds undone. @param {string} s */
const unfold = (s) => s.replace(/\r\n /g, '').split('\r\n')
afterEach(() => { vi.restoreAllMocks() })

describe('kickOffs', () => {
  it('takes each match still to start once, earliest first, and counts those without an exact time', () => {
    const r = kickOffs([game('b', '2026-12-04T19:00:00Z'), game('a', '2026-12-04T15:00:00Z'), game('a', '2026-12-04T15:00:00Z'), game('past', '2026-12-04T10:00:00Z'), game('tbc', null), game('tbc', null)], NOW)
    expect(r.list.map((m) => m.matchId)).toEqual(['a', 'b'])
    expect(r.untimed).toBe(1)
  })
})

describe('icsText', () => {
  it('holds the teams and the start in UTC, and no site, pick, price, link or reminder', () => {
    const leg = { ...game('m1', '2026-12-04T15:00:00+02:00'), pick: 'Arsenal to win', odds: 2.5, link: 'https://example.com' }
    const text = icsText(kickOffs([leg], NOW).list, NOW)
    expect(unfold(text)).toEqual(expect.arrayContaining(['BEGIN:VCALENDAR', 'DTSTAMP:20261204T100000Z', 'DTSTART:20261204T130000Z', 'DTEND:20261204T150000Z', 'SUMMARY:Arsenal v Leeds', 'UID:football-m1-2026-12-04@kick-offs', 'TRANSP:TRANSPARENT']))
    expect(text).not.toMatch(/betpredict|to win|2\.5|http|VALARM|\bbet/i)
    expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true)
  })
  it('escapes names and breaks lines at 75 bytes without splitting a letter', () => {
    const home = `Bodø; Glimt, \\ ${'Ünï😀'.repeat(20)}\r\nBEGIN:VALARM`
    const text = icsText(kickOffs([game('ø/ 1', '2026-12-04T15:00:00Z', home)], NOW).list, NOW)
    for (const line of text.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75)
    expect(unfold(text)).toContain(`SUMMARY:Bodø\\; Glimt\\, \\\\ ${'Ünï😀'.repeat(20)} BEGIN:VALARM v Leeds`)
    expect(unfold(text)).not.toContain('BEGIN:VALARM')
  })
  it('keeps a match\'s UID and raises its SEQUENCE when saved again with another start', () => {
    const of = (/** @type {string} */ at, /** @type {number} */ now) => unfold(icsText(kickOffs([game('m1', at)], now).list, now))
    const [a, b] = [of('2026-12-04T15:00:00Z', NOW), of('2026-12-04T16:00:00Z', NOW + 60_000)]
    const field = (/** @type {string[]} */ l, /** @type {string} */ k) => l.find((x) => x.startsWith(k))?.slice(k.length)
    expect(field(a, 'UID:')).toBe(field(b, 'UID:'))
    expect(Number(field(b, 'SEQUENCE:'))).toBe(Number(field(a, 'SEQUENCE:')) + 1)
  })
})

it('legMatches uses the start now listed and leaves out a finished or postponed match', () => {
  const day = slate('2026-12-04', [{ key: 'football', matches: [
    match({ id: 'moved', kickoffUtc: '2026-12-04T20:00:00Z' }), match({ id: 'off', postponed: { source: 'x' } }), match({ id: 'done', result: { status: 'won', score: '1-0' } }),
  ] }])
  const legs = ['moved', 'off', 'done', 'gone'].map((id) => ({ ...game(id, '2026-12-04T15:00:00Z'), date: '2026-12-04' }))
  expect(legMatches(legs, [day]).map((m) => [m.matchId, m.kickoffUtc])).toEqual([['moved', '2026-12-04T20:00:00Z'], ['gone', '2026-12-04T15:00:00Z']])
})

describe('Add to calendar', () => {
  const later = () => new Date(Date.now() + 3_600_000).toISOString()
  it('saves the file, says what to do next and what was left out', async () => {
    const save = vi.spyOn(csv, 'downloadText').mockImplementation(() => {})
    render(<CalendarButton matches={[game('a', later()), game('b', later()), game('tbc', null)]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Add to calendar' }))
    expect(save).toHaveBeenCalledWith(expect.stringMatching(/^kick-offs-\d{4}-\d\d-\d\d\.ics$/), expect.stringContaining('SUMMARY:Arsenal v Leeds'), 'text/calendar;charset=utf-8')
    expect(screen.getByRole('status')).toHaveTextContent('Saved 2 kick-offs: open the file to add them. 1 match has no exact time yet and is not in it.')
  })
  it('is not offered without a start to come', () => {
    render(<CalendarButton matches={[game('a', '2026-01-01T10:00:00Z'), game('tbc', null)]} />)
    expect(screen.queryByRole('button')).toBeNull()
  })
})
