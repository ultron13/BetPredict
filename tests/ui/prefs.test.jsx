// Viewer preferences (2026-12-18): odds shown as decimal, fractional or American, and followed
// teams with a "My teams" filter on Predictions.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, act, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toFractional, toAmerican, formatOdds, setCurrentOddsFormat } from '../../src/lib/odds.js'
import { fmtOdds } from '../../src/lib/format.js'
import { usePrefsState, PrefsContext, ODDS_KEY, FOLLOW_KEY, storedFollowed, storedOddsFormat, teamKey, MAX_FOLLOWED } from '../../src/hooks/usePrefs.js'
import Predictions from '../../src/pages/Predictions.jsx'
import { enrichSlate, FILTER_DEFAULTS, filterMatches, filtersFromParams } from '../../src/lib/matches.js'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { slate, match, tip } from '../fixtures.mjs'

afterEach(() => { window.localStorage.clear(); setCurrentOddsFormat('decimal'); vi.restoreAllMocks() })

describe('odds formats', () => {
  it('prints bookmaker fractions', () => {
    expect(toFractional(2)).toBe('Evens')
    expect(toFractional(2.5)).toBe('3/2')
    expect(toFractional(1.91)).toBe('10/11')
    expect(toFractional(1.36)).toBe('4/11')
    expect(toFractional(1.25)).toBe('1/4')
    expect(toFractional(11)).toBe('10/1')
    expect(toFractional(1.62)).toBe('5/8')
    expect(toFractional(1.01)).toBe('1/100')
    expect(toFractional(1)).toBeNull()
    expect(toFractional(NaN)).toBeNull()
  })
  it('prints American odds with a sign', () => {
    expect(toAmerican(2.5)).toBe('+150')
    expect(toAmerican(2)).toBe('+100')
    expect(toAmerican(1.5)).toBe('−200')
    expect(toAmerican(151)).toBe('+15,000')
    expect(toAmerican(0.9)).toBeNull()
  })
  it('falls back to decimal where a form does not exist, and keeps the dash for no price', () => {
    expect(formatOdds(1, 'american')).toBe('1.00')
    expect(formatOdds(1, 'fractional')).toBe('1.00')
    expect(formatOdds(undefined, 'american')).toBe('—')
    expect(formatOdds(2.5)).toBe('2.50')
  })
  it('fmtOdds follows the chosen format', () => {
    expect(fmtOdds(2.5)).toBe('2.50')
    setCurrentOddsFormat('american')
    expect(fmtOdds(2.5)).toBe('+150')
    setCurrentOddsFormat('nonsense')
    expect(fmtOdds(2.5)).toBe('2.50')
    expect(fmtOdds(2.5, 'fractional')).toBe('3/2')
  })
})

function Probe() {
  const p = usePrefsState()
  return (
    <PrefsContext.Provider value={p}>
      <p>format {p.oddsFormat} · {fmtOdds(3)}</p>
      <button type="button" onClick={() => p.setOddsFormat('fractional')}>fractional</button>
      <button type="button" onClick={() => p.setOddsFormat('bogus')}>bogus</button>
      <button type="button" onClick={() => p.toggleFollow('Arsenal')}>arsenal</button>
      <button type="button" onClick={() => p.toggleFollow('  ')}>blank</button>
      <p>following {p.followed.join(',') || 'none'} · {String(p.isFollowed('ARSENAL '))}</p>
    </PrefsContext.Provider>
  )
}

describe('usePrefsState', () => {
  it('switches and remembers the odds format; ignores unknown formats', async () => {
    render(<Probe />)
    expect(screen.getByText(/format decimal · 3\.00/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'fractional' }))
    expect(screen.getByText(/format fractional · 2\/1/)).toBeInTheDocument()
    expect(window.localStorage.getItem(ODDS_KEY)).toBe('fractional')
    await userEvent.click(screen.getByRole('button', { name: 'bogus' }))
    expect(storedOddsFormat()).toBe('fractional')
  })
  it('follows and unfollows teams regardless of case, and remembers them', async () => {
    render(<Probe />)
    await userEvent.click(screen.getByRole('button', { name: 'arsenal' }))
    expect(screen.getByText('following Arsenal · true')).toBeInTheDocument()
    expect(storedFollowed()).toEqual(['Arsenal'])
    await userEvent.click(screen.getByRole('button', { name: 'blank' }))
    await userEvent.click(screen.getByRole('button', { name: 'arsenal' }))
    expect(screen.getByText('following none · false')).toBeInTheDocument()
  })
  it('picks up changes made in another tab', () => {
    render(<Probe />)
    act(() => {
      window.localStorage.setItem(ODDS_KEY, 'american')
      window.localStorage.setItem(FOLLOW_KEY, JSON.stringify(['Arsenal']))
      window.dispatchEvent(new StorageEvent('storage', { key: ODDS_KEY }))
      window.dispatchEvent(new StorageEvent('storage', { key: FOLLOW_KEY }))
    })
    expect(screen.getByText(/format american · \+200/)).toBeInTheDocument()
    expect(screen.getByText('following Arsenal · true')).toBeInTheDocument()
  })
  it('reads malformed or blocked storage as defaults, and caps the list', () => {
    window.localStorage.setItem(FOLLOW_KEY, '{not json')
    expect(storedFollowed()).toEqual([])
    window.localStorage.setItem(FOLLOW_KEY, JSON.stringify({ a: 1 }))
    expect(storedFollowed()).toEqual([])
    window.localStorage.setItem(FOLLOW_KEY, JSON.stringify([...Array.from({ length: MAX_FOLLOWED + 5 }, (_, i) => `T${i}`), 3, '']))
    expect(storedFollowed()).toHaveLength(MAX_FOLLOWED)
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    expect(storedOddsFormat()).toBe('decimal')
    expect(storedFollowed()).toEqual([])
    render(<Probe />)
    act(() => { screen.getByRole('button', { name: 'arsenal' }).click() })
    expect(screen.getByText('following Arsenal · true')).toBeInTheDocument()
  })
  it('keys teams without accents, case or extra spaces', () => {
    expect(teamKey('  Atlético   Madrid ')).toBe('atletico madrid')
    expect(teamKey(null)).toBe('')
  })
})

const matches = enrichSlate(normalizeSlate(slate('2026-12-04', [
  { key: 'football', matches: [
    match({ id: 'a', home: 'Leeds', away: 'Hull', tips: [tip('sm', 'Match Result', 'Leeds to win')] }),
    match({ id: 'b', home: 'Stoke', away: 'Derby', tips: [] }),
  ] },
])))

describe('My teams filter', () => {
  it('filters to followed teams; reads only known values from the address', () => {
    const f = { ...FILTER_DEFAULTS, teams: 'followed' }
    expect(filterMatches(matches, f).map((m) => m.id)).toEqual([])
    expect(filterMatches(matches, f, { isFollowed: (t) => t === 'Hull' }).map((m) => m.id)).toEqual(['a'])
    expect(filtersFromParams(new URLSearchParams('teams=followed')).teams).toBe('followed')
    expect(filtersFromParams(new URLSearchParams('teams=x')).teams).toBe('all')
  })

  function Page({ filters = {}, setFilters = vi.fn() }) {
    const prefs = usePrefsState()
    return (
      <PrefsContext.Provider value={prefs}>
        <Predictions matches={matches} filters={{ ...FILTER_DEFAULTS, ...filters }} setFilters={setFilters} dates={[]} date="2026-12-04" setDate={() => {}} sourcesMap={{}} go={() => {}} />
      </PrefsContext.Provider>
    )
  }

  it('offers the toggle once a team is followed, from a match row', async () => {
    const setFilters = vi.fn()
    render(<Page setFilters={setFilters} />)
    expect(screen.queryByRole('button', { name: /My teams/ })).toBeNull()
    const row = screen.getByRole('article', { name: 'Stoke vs Derby' })
    await userEvent.click(within(row).getByRole('button', { name: /Show/ }))
    await userEvent.click(within(row).getByRole('button', { name: 'Follow Derby' }))
    expect(within(row).getByRole('button', { name: 'Following Derby' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(row).getByText('(followed)', { exact: false })).toBeInTheDocument()
    const toggle = screen.getByRole('button', { name: /My teams/ })
    expect(toggle).toHaveTextContent('My teams 1')
    await userEvent.click(toggle)
    expect(setFilters).toHaveBeenCalledWith({ teams: 'followed' })
  })

  it('explains an empty "My teams" view', () => {
    render(<Page filters={{ teams: 'followed' }} />)
    expect(screen.getByRole('button', { name: /My teams/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('None of your teams play on this day')).toBeInTheDocument()
  })
})

describe('Overview: Your teams', async () => {
  const { YourTeamsPanel } = await import('../../src/pages/Overview.jsx')
  function Wrap({ go }) {
    const prefs = usePrefsState()
    return <PrefsContext.Provider value={prefs}><YourTeamsPanel matches={matches} go={go} /></PrefsContext.Provider>
  }
  it('shows nothing until a team is followed', () => {
    const { container } = render(<Wrap go={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })
  it("lists the followed teams' matches and opens them on Predictions", async () => {
    window.localStorage.setItem(FOLLOW_KEY, JSON.stringify(['leeds']))
    const go = vi.fn()
    render(<Wrap go={go} />)
    expect(screen.getByText('1 followed team · 1 match on this slate')).toBeInTheDocument()
    expect(screen.getByText('Leeds to win')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Show all/ }))
    expect(go).toHaveBeenCalledWith('/predictions', { teams: 'followed' })
  })
  it('says when none of them play', () => {
    window.localStorage.setItem(FOLLOW_KEY, JSON.stringify(['Spurs', 'A', 'B', 'C', 'D', 'E', 'F']))
    render(<Wrap go={() => {}} />)
    expect(screen.getByText('None of your teams play on this day')).toBeInTheDocument()
    expect(screen.getByText(/Following: Spurs, A, B, C, D, E and 1 more\./)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull()
  })
})
