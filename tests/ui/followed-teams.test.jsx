import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, screen, act, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { FollowButtons, MyTeamsPanel } from '../../src/components/follow.jsx'
import { MatchRow } from '../../src/components/MatchRow.jsx'
import Predictions from '../../src/pages/Predictions.jsx'
import { TEAMS_KEY, toggleFollow, isFollowed } from '../../src/hooks/useFollowed.js'
import { enrichSlate, filtersFromParams, activeFilterCount, FILTER_DEFAULTS } from '../../src/lib/matches.js'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { slate, match, tip } from '../fixtures.mjs'

const game = (id, home, away) => match({ id, home, away, tips: [tip('sm', 'Match Result', 'Draw')] })
const matches = enrichSlate(normalizeSlate(slate('2026-12-04', [{ key: 'football', matches: [
  game('a', 'Man City', 'Chelsea'), game('b', 'Leeds', 'Hull'), game('c', 'Arsenal Women', 'Spurs Women'),
] }])), { todayISO: '2026-12-04', now: new Date(2026, 11, 4, 10, 0) })

const city = /** @type {typeof matches[number]} */ (matches.find((m) => m.home === 'Man City'))

/** What another tab storing `raw` does here. @param {string | null} raw */
const otherTab = (raw) => act(() => {
  if (raw === null) window.localStorage.removeItem(TEAMS_KEY)
  else window.localStorage.setItem(TEAMS_KEY, raw)
  window.dispatchEvent(new StorageEvent('storage', { key: TEAMS_KEY, newValue: raw }))
})
afterEach(() => { vi.restoreAllMocks(); otherTab(null) })
const follow = (/** @type {string} */ name, sport = 'football') => act(() => toggleFollow(sport, name))

const page = (teams = 'all', setFilters = vi.fn()) => (
  <Predictions matches={matches} filters={{ ...FILTER_DEFAULTS, teams }} setFilters={setFilters} dates={[]} setDate={vi.fn()} sourcesMap={{}} go={vi.fn()} />
)
const rows = () => screen.queryAllByRole('article').map((r) => r.getAttribute('aria-label'))

describe('following a team', () => {
  it('is one button on the match, both ways, and is remembered', async () => {
    render(<FollowButtons match={city} />)
    await userEvent.click(screen.getByRole('button', { name: 'Follow Man City' }))
    expect(JSON.parse(window.localStorage.getItem(TEAMS_KEY) ?? '')).toEqual([{ sport: 'football', name: 'Man City' }])
    await userEvent.click(screen.getByRole('button', { name: 'Unfollow Man City' }))
    expect(window.localStorage.getItem(TEAMS_KEY)).toBe('[]')
  })
  it('knows a team by its other spelling, but not its women\'s side or another sport', () => {
    const list = [{ sport: 'football', name: 'Manchester City' }, { sport: 'football', name: 'Arsenal' }]
    expect(isFollowed(list, 'football', 'Man City')).toBe(true)
    expect(isFollowed(list, 'football', 'Arsenal Women')).toBe(false)
    expect(isFollowed(list, 'basketball', 'Arsenal')).toBe(false)
  })
  it('marks the team in the list, for screen readers too', () => {
    follow('Chelsea')
    render(<MatchRow match={city} />)
    expect(screen.getByText(/^Followed:/)).toBeTruthy()
  })
  it('shrugs off a damaged list', () => {
    render(<MyTeamsPanel matches={matches} go={vi.fn()} />)
    for (const raw of ['{', '5', 'null', '[null,{"sport":1},{"sport":"football"}]']) {
      otherTab(raw)
      expect(screen.queryByText('My teams')).toBeNull()
    }
    otherTab('[{"sport":"football","name":"Leeds"}]')
    expect(screen.getByText('My teams')).toBeTruthy()
  })
})

describe('My teams on Predictions', () => {
  it('is not offered until a team is followed', () => {
    render(page())
    expect(screen.queryByRole('button', { name: /My teams/ })).toBeNull()
    follow('Leeds')
    expect(screen.getByRole('button', { name: 'My teams (1)' })).toHaveAttribute('aria-pressed', 'false')
  })
  it('switches the filter, lists only their matches and lets one be dropped there', async () => {
    follow('Leeds'); follow('Man City')
    const setFilters = vi.fn()
    const { rerender } = render(page('all', setFilters))
    await userEvent.click(screen.getByRole('button', { name: 'My teams (2)' }))
    expect(setFilters).toHaveBeenCalledWith({ teams: 'followed' })
    rerender(page('followed', setFilters))
    expect(rows()).toHaveLength(2)
    await userEvent.click(screen.getByRole('button', { name: 'Unfollow Leeds' }))
    expect(rows()).toEqual(['Man City vs Chelsea'])
  })
  it('says why the list is empty', () => {
    render(page('followed'))
    expect(screen.getByText(/You follow no team yet/)).toBeTruthy()
    follow('Barnsley')
    expect(screen.getByText('No match for your teams')).toBeTruthy()
    expect(screen.queryByText(/You follow no team yet/)).toBeNull()
  })
  it('is kept in the address, and an unknown value is ignored', () => {
    expect(filtersFromParams(new URLSearchParams('teams=followed')).teams).toBe('followed')
    expect(filtersFromParams(new URLSearchParams('teams=x')).teams).toBe('all')
    expect(activeFilterCount({ ...FILTER_DEFAULTS, teams: 'followed' })).toBe(0) // it has its own switch
  })
})

describe('My teams on Overview', () => {
  it('lists their matches, or says there are none', async () => {
    const go = vi.fn()
    follow('Hull')
    render(<MyTeamsPanel matches={matches} go={go} />)
    expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(1)
    await userEvent.click(screen.getByRole('button', { name: 'See their picks' }))
    expect(go).toHaveBeenCalledWith('/predictions', { teams: 'followed' })
    follow('Hull'); follow('Barnsley')
    expect(screen.getByText('No match for your teams')).toBeTruthy()
  })
})
