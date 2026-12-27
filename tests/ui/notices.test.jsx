// Iteration 146: the two notices a reader may ask for. Off by default; they inform and never follow a loss.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act, fireEvent } from '@testing-library/react'
import { Notices } from '../../src/components/Notices.jsx'
import NoticeSwitch from '../../src/components/NoticeSwitch.jsx'
import { SEEN_KEY } from '../../src/components/SettledBanner.jsx'
import { NOTICES_KEY, setNotice, seeTickets } from '../../src/hooks/useNotices.js'
import { startingSoon } from '../../shared/notices.mjs'
import { FOLLOWED_KEY, toggleFollow } from '../../src/hooks/useFollowed.js'
import { SlipContext, useSlipState, SAVED_KEY } from '../../src/hooks/useSlip.js'
import { slate, match } from '../fixtures.mjs'

const TODAY = '2026-12-04'
const NOW = Date.parse('2026-12-04T17:10:00Z')
const at = (/** @type {number} */ minutes) => new Date(NOW + minutes * 60_000).toISOString()
const game = (/** @type {string} */ id, /** @type {string} */ home, /** @type {string} */ away, /** @type {number} */ minutes, extra = {}) => match({ id, home, away, kickoffUtc: at(minutes), ...extra })
const ticket = { size: 3, status: 'built', legs: [] }
const day = (/** @type {string} */ date, /** @type {unknown[]} */ matches, extra = {}) =>
  /** @type {Parameters<typeof Notices>[0]['slate']} */ ({ ...slate(date, [{ key: 'football', name: 'Football', matches }]), ...extra })
const posted = { accumulators: [ticket, ticket], accumulatorsMeta: { builtAt: '2026-12-03T22:06:00Z' } }

/** @param {Partial<Parameters<typeof Notices>[0]> & { slate: Parameters<typeof Notices>[0]['slate'] }} props */
function Shown(props) {
  return <SlipContext.Provider value={useSlipState()}><Notices today={TODAY} go={vi.fn()} path="/" {...props} /></SlipContext.Provider>
}
const follow = (/** @type {string} */ name, /** @type {'competition' | undefined} */ kind = undefined) => act(() => toggleFollow('football', name, kind))
const ask = (/** @type {'matches' | 'tickets'} */ kind) => act(() => setNotice(kind, true))

beforeEach(() => { vi.useFakeTimers({ now: NOW }) })
afterEach(() => {
  vi.useRealTimers()
  window.localStorage.clear()
  act(() => { for (const key of [NOTICES_KEY, FOLLOWED_KEY]) window.dispatchEvent(new StorageEvent('storage', { key })) })
})

describe('a followed match about to start', () => {
  const s = day(TODAY, [game('a', 'Arsenal', 'Chelsea', 50), game('b', 'Leeds', 'Hull', 20)])
  it('is announced only to those who asked, soonest first, until closed', () => {
    follow('Arsenal'); follow('Leeds')
    render(<Shown slate={s} />)
    expect(screen.queryByRole('status')).toBeNull()
    ask('matches')
    expect(screen.getByRole('status')).toHaveTextContent('2 matches you follow start within the hour: Leeds v Hull at 17:30; Arsenal v Chelsea at 18:00.')
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('status')).toBeNull()
  })
  it('appears in an open tab when the hour begins, and goes at the start', () => {
    follow('Arsenal'); ask('matches')
    render(<Shown slate={day(TODAY, [game('a', 'Arsenal', 'Chelsea', 65)])} />)
    expect(screen.queryByRole('status')).toBeNull()
    act(() => { vi.advanceTimersByTime(6 * 60_000) })
    expect(screen.getByRole('status')).toHaveTextContent('A match you follow starts within the hour: Arsenal v Chelsea at 18:15.')
    act(() => { vi.advanceTimersByTime(60 * 60_000) })
    expect(screen.queryByRole('status')).toBeNull()
  })
  it('goes by the clock of the moment it is turned on, and of a tab shown again (review of iteration 146)', () => {
    follow('Arsenal')
    render(<Shown slate={day(TODAY, [game('a', 'Arsenal', 'Chelsea', 30), game('b', 'Arsenal', 'Spurs', 200)])} />)
    vi.setSystemTime(NOW + 180 * 60_000) // no timer has run meanwhile
    ask('matches')
    act(() => { vi.advanceTimersByTime(1) })
    expect(screen.getByRole('status')).toHaveTextContent('A match you follow starts within the hour: Arsenal v Spurs at 20:30.')
    vi.setSystemTime(NOW + 210 * 60_000)
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(screen.queryByRole('status')).toBeNull()
  })
  it('counts today\'s and the next days\' slates, one entry a match, and nothing it cannot time', () => {
    const list = [{ sport: 'football', name: 'Arsenal' }, { sport: 'football', name: 'Ligue 1', kind: /** @type {const} */ ('competition') }]
    const slates = [
      day(TODAY, [game('a', 'Arsenal', 'Chelsea', 30), match({ id: 'n', home: 'Arsenal', away: 'Spurs', kickoff: '17:30' }), game('p', 'Arsenal', 'Fulham', 30, { postponed: true }), game('o', 'Leeds', 'Hull', 30)]),
      day('2026-12-05', [game('a', 'Arsenal', 'Chelsea', 30), game('l', 'Lens', 'Lille', 40, { league: 'FRANCE - LIGUE 1' })]),
    ]
    expect(startingSoon(slates, list, {}, NOW).map((m) => [m.key, m.date])).toEqual([['football|a', TODAY], ['football|l', '2026-12-05']])
    // Closed, but since moved to another time: news again.
    expect(startingSoon(slates, list, { 'football|a': at(30), 'football|l': at(10) }, NOW).map((m) => m.key)).toEqual(['football|l'])
  })
  it('still comes while another day is in view, and opens the followed matches of its own day', () => {
    follow('Arsenal'); ask('matches')
    const go = vi.fn()
    const { rerender } = render(<Shown slate={s} go={go} />)
    rerender(<Shown slate={day('2026-12-01', [])} go={go} />)
    fireEvent.click(screen.getByRole('button', { name: 'See details' }))
    expect(go).toHaveBeenCalledWith('/predictions', { teams: 'followed', date: null })
  })
})

describe('the day\'s accumulators', () => {
  it('are announced once a day to those who asked', () => {
    ask('tickets'); act(() => seeTickets('2026-12-03'))
    const { rerender } = render(<Shown slate={day(TODAY, [], posted)} />)
    expect(screen.getByRole('status')).toHaveTextContent("Today's accumulators are posted: 2 tickets, 3 Dec, 22:06.")
    rerender(<Shown slate={day(TODAY, [], posted)} path="/accumulators" />)
    expect(screen.queryByRole('status')).toBeNull()
    rerender(<Shown slate={day(TODAY, [], posted)} />)
    expect(screen.queryByRole('status')).toBeNull()
  })
  it('not while they may still change, when there are none, or for another day', () => {
    ask('tickets')
    for (const s of [day(TODAY, [], { ...posted, accumulatorsMeta: { provisional: true } }), day(TODAY, []), day('2026-12-05', [], posted)]) {
      const { unmount } = render(<Shown slate={s} />)
      expect(screen.queryByRole('status')).toBeNull()
      unmount()
    }
  })
  it('turned on before the day\'s are posted, start with those', () => {
    const { rerender } = render(<><Shown slate={day(TODAY, [])} /><NoticeSwitch kind="tickets" /></>)
    fireEvent.click(screen.getByRole('checkbox'))
    rerender(<><Shown slate={day(TODAY, [], posted)} /><NoticeSwitch kind="tickets" /></>)
    expect(screen.getByRole('status')).toHaveTextContent('accumulators are posted')
  })
  it('turned on today, start with tomorrow\'s; the switch says what it does and is remembered', () => {
    render(<><Shown slate={day(TODAY, [], posted)} /><NoticeSwitch kind="tickets" seen={TODAY} /></>)
    const box = screen.getByRole('checkbox', { name: "Show a notice when the day's accumulators are posted" })
    expect(box).not.toBeChecked()
    fireEvent.click(box)
    expect(box).toBeChecked()
    expect(screen.queryByRole('status')).toBeNull()
    expect(JSON.parse(window.localStorage.getItem(NOTICES_KEY) ?? '')).toMatchObject({ tickets: true, matches: false, ticketsSeen: TODAY })
  })
})

describe('restraint', () => {
  const lost = day(TODAY, [game('a', 'Arsenal', 'Chelsea', 30), match({ id: 'l', home: 'Leeds', away: 'Hull', result: { status: 'lost', score: '0-1' } })], posted)
  const bet = { id: 'b1', name: 'Mine', legs: [{ date: TODAY, sport: 'football', matchId: 'l', home: 'Leeds', away: 'Hull', market: 'Match Result', pick: 'Leeds to win', odds: 2 }], stake: 10, currency: 'R', savedAt: 'x', placedAt: '2026-12-04T01:00:00Z' }
  it('a visit that reports a lost bet shows neither, also after that is closed', () => {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([bet]))
    window.localStorage.setItem(SEEN_KEY, JSON.stringify({ b1: 'pending' }))
    follow('Arsenal'); ask('matches'); ask('tickets')
    render(<Shown slate={lost} />)
    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect(screen.getByRole('status')).toHaveTextContent('Mine lost')
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('status')).toBeNull()
  })
  it('shows neither on the support page', () => {
    follow('Arsenal'); ask('matches'); ask('tickets')
    const { rerender } = render(<Shown slate={lost} quiet />)
    expect(screen.queryByRole('status')).toBeNull()
    rerender(<Shown slate={lost} />)
    expect(screen.getAllByRole('status')).toHaveLength(2)
  })
  it('ignores a damaged store', () => {
    for (const raw of ['{', '"x"', '{"matches":"yes","matchesSeen":[1],"ticketsSeen":4}']) {
      window.localStorage.setItem(NOTICES_KEY, raw)
      act(() => { window.dispatchEvent(new StorageEvent('storage', { key: NOTICES_KEY })) })
      const { unmount } = render(<NoticeSwitch kind="matches" />)
      expect(screen.getByRole('checkbox')).not.toBeChecked()
      unmount()
    }
  })
})
