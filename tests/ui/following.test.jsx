import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, screen, act, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { FollowButtons, FollowingPanel } from '../../src/components/follow.jsx'
import { PANEL_MATCHES } from '../../src/components/following.jsx'
import { MatchRow } from '../../src/components/MatchRow.jsx'
import Predictions from '../../src/pages/Predictions.jsx'
import { FOLLOWED_KEY, toggleFollow, isFollowed } from '../../src/hooks/useFollowed.js'
import { enrichSlate, filtersFromParams, activeFilterCount, FILTER_DEFAULTS } from '../../src/lib/matches.js'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { slate, match, tip } from '../fixtures.mjs'

const game = (id, home, away, league = null) => match({ id, home, away, league, tips: [tip('sm', 'Match Result', 'Draw')] })
const matches = enrichSlate(normalizeSlate(slate('2026-12-04', [{ key: 'football', matches: [
  game('a', 'Man City', 'Chelsea', 'Premier League'), game('b', 'Leeds', 'Hull', 'ENGLAND - PREMIER LEAGUE'), game('c', 'Arsenal Women', 'Spurs Women'),
] }])), { todayISO: '2026-12-04', now: new Date(2026, 11, 4, 10, 0) })

const city = /** @type {typeof matches[number]} */ (matches.find((m) => m.home === 'Man City'))

/** What another tab storing `raw` does here. @param {string | null} raw */
const otherTab = (raw) => act(() => {
  if (raw === null) window.localStorage.removeItem(FOLLOWED_KEY)
  else window.localStorage.setItem(FOLLOWED_KEY, raw)
  window.dispatchEvent(new StorageEvent('storage', { key: FOLLOWED_KEY, newValue: raw }))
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
    await userEvent.click(await screen.findByRole('button', { name: 'Follow Man City' }))
    expect(JSON.parse(window.localStorage.getItem(FOLLOWED_KEY) ?? '')).toEqual([{ sport: 'football', name: 'Man City' }])
    await userEvent.click(screen.getByRole('button', { name: 'Unfollow Man City' }))
    expect(window.localStorage.getItem(FOLLOWED_KEY)).toBe('[]')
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
    render(<FollowingPanel matches={matches} go={vi.fn()} />)
    for (const raw of ['{', '5', 'null', '[null,{"sport":1},{"sport":"football"}]']) {
      otherTab(raw)
      expect(screen.queryByText('Following')).toBeNull()
    }
    otherTab('[{"sport":"football","name":"Leeds"}]')
    expect(screen.getByText('Following')).toBeTruthy()
  })
})

describe('Following on Predictions', () => {
  it('is not offered until a team is followed', () => {
    render(page())
    expect(screen.queryByRole('button', { name: /Following/ })).toBeNull()
    follow('Leeds')
    expect(screen.getByRole('button', { name: 'Following (1)' })).toHaveAttribute('aria-pressed', 'false')
  })
  it('switches the filter, lists only their matches and lets one be dropped there', async () => {
    follow('Leeds'); follow('Man City')
    const setFilters = vi.fn()
    const { rerender } = render(page('all', setFilters))
    await userEvent.click(screen.getByRole('button', { name: 'Following (2)' }))
    expect(setFilters).toHaveBeenCalledWith({ teams: 'followed' })
    rerender(page('followed', setFilters))
    expect(rows()).toHaveLength(2)
    await userEvent.click(screen.getByRole('button', { name: 'Unfollow Leeds' }))
    expect(rows()).toEqual(['Man City vs Chelsea'])
  })
  it('says why the list is empty', () => {
    render(page('followed'))
    expect(screen.getByText(/You follow nothing yet/)).toBeTruthy()
    follow('Barnsley')
    expect(screen.getByText('No match you follow')).toBeTruthy()
    expect(screen.queryByText(/You follow nothing yet/)).toBeNull()
  })
  it('is kept in the address, and an unknown value is ignored', () => {
    expect(filtersFromParams(new URLSearchParams('teams=followed')).teams).toBe('followed')
    expect(filtersFromParams(new URLSearchParams('teams=x')).teams).toBe('all')
    expect(activeFilterCount({ ...FILTER_DEFAULTS, teams: 'followed' })).toBe(0) // it has its own switch
  })
})

describe('Following on Overview', () => {
  it('lists their matches, or says there are none', async () => {
    const go = vi.fn()
    follow('Hull')
    render(<FollowingPanel matches={matches} go={go} />)
    expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(1)
    await userEvent.click(screen.getByRole('button', { name: 'See their picks' }))
    expect(go).toHaveBeenCalledWith('/predictions', { teams: 'followed' })
    follow('Hull'); follow('Barnsley')
    expect(screen.getByText('No match you follow')).toBeTruthy()
  })
})

describe('following a competition (iteration 145)', () => {
  const followLeague = (/** @type {string} */ name, sport = 'football') => act(() => toggleFollow(sport, name, 'competition'))
  it('is a third button on the match, only where a source names the competition', async () => {
    const { unmount } = render(<FollowButtons match={city} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Follow Premier League' }))
    expect(JSON.parse(window.localStorage.getItem(FOLLOWED_KEY) ?? '')).toEqual([{ sport: 'football', name: 'Premier League', kind: 'competition' }])
    expect(screen.getByRole('button', { name: 'Unfollow Premier League' })).toHaveFocus()
    unmount()
    render(<FollowButtons match={/** @type {typeof city} */ (matches.find((m) => m.home === 'Arsenal Women'))} />)
    expect(await screen.findAllByRole('button')).toHaveLength(2)
  })
  it('lists its matches however a source writes it, and says so in the row', async () => {
    followLeague('Premier League')
    render(page('followed'))
    expect(await screen.findByRole('button', { name: 'Following (2)' })).toBeTruthy()
    expect(rows().sort()).toEqual(['Leeds vs Hull', 'Man City vs Chelsea'])
    expect(screen.getAllByText(/^Followed:/)).toHaveLength(2)
    expect(screen.getByText(/ENGLAND - PREMIER LEAGUE/)).toBeTruthy() // the sport is named there otherwise
    await userEvent.click(screen.getByRole('button', { name: 'Unfollow Premier League' }))
    expect(rows()).toEqual([])
  })
  it('a team and a competition of one name are apart, as are two sports', () => {
    const list = [{ sport: 'football', name: 'Superliga', kind: /** @type {const} */ ('competition') }]
    expect(isFollowed(list, 'football', 'Superliga', 'competition')).toBe(true)
    expect(isFollowed(list, 'football', 'Superliga')).toBe(false)
    expect(isFollowed(list, 'handball', 'Superliga', 'competition')).toBe(false)
    expect(isFollowed(list, 'football', null, 'competition')).toBe(false)
  })
  it('names in another alphabet are not all one (review of iteration 145)', () => {
    expect(isFollowed([{ sport: 'football', name: 'Премьер-лига', kind: 'competition' }], 'football', '中超', 'competition')).toBe(false)
    expect(isFollowed([{ sport: 'football', name: 'Зенит' }], 'football', 'Спартак')).toBe(false)
    expect(isFollowed([{ sport: 'football', name: 'Зенит' }], 'football', 'Зенит')).toBe(true)
  })
  it('the Overview shows the first matches of a busy day and how many more there are', async () => {
    followLeague('Premier League')
    const many = Array.from({ length: PANEL_MATCHES + 3 }, (_, i) => ({ ...city, id: `m${i}` }))
    render(<FollowingPanel matches={many} go={vi.fn()} />)
    expect(within(await screen.findByRole('list')).getAllByRole('listitem')).toHaveLength(PANEL_MATCHES + 1)
    expect(screen.getByText('and 3 more under Predictions')).toBeTruthy()
  })
})
