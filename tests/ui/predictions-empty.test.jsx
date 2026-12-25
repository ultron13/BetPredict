// Live 2026-12-25: the slate had no match, and Predictions said "No matches fit these filters"
// with a Reset button, though no filter was set.
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import Predictions from '../../src/pages/Predictions.jsx'
import { enrichSlate, FILTER_DEFAULTS } from '../../src/lib/matches.js'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { slate, match } from '../fixtures.mjs'

const football = enrichSlate(normalizeSlate(slate('2026-12-25', [{ key: 'football', matches: [match({ id: 'a', home: 'Leeds', away: 'Hull', tips: [] })] }])))
const page = (props = {}) => {
  const fns = { setFilters: vi.fn(), setDate: vi.fn() }
  render(<Predictions matches={[]} filters={FILTER_DEFAULTS} dates={[]} date="2026-12-25" today="2026-12-25" days={[]} upcoming={[]} sourcesMap={{}} go={() => {}} {...fns} {...props} />)
  return fns
}

describe('Predictions with nothing to list', () => {
  it('today with no match: says so, and offers the next day that has some', async () => {
    const { setDate } = page({ upcoming: [{ date: '2026-12-26', matches: 43, tickets: 0 }] })
    expect(screen.getByRole('heading', { name: 'No matches listed for today' })).toBeInTheDocument()
    expect(screen.getByText(/checked again every hour/)).toBeInTheDocument()
    expect(screen.queryByText(/filters/, { selector: '.state *' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'See Sat 26 Dec (43 matches)' }))
    expect(setDate).toHaveBeenCalledWith('2026-12-26')
  })
  it('offers no day when none has matches; an earlier day is not promised an update', () => {
    page({ date: '2026-12-24' })
    expect(screen.getByRole('heading', { name: 'No matches listed for Thu 24 Dec' })).toBeInTheDocument()
    expect(screen.getByText('Choose another day above.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^See / })).toBeNull()
  })
  it('today with every match finished says that, and links to the results (finished games are hidden today)', async () => {
    const go = vi.fn()
    page({ allMatches: football, go })
    expect(screen.getByRole('heading', { name: "Today's matches are all finished" })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: "See today's results" }))
    expect(go).toHaveBeenCalledWith('/results', { date: '2026-12-25' })
  })
  it('a sport whose matches are all finished today is not said to have had none', () => {
    const cricket = enrichSlate(normalizeSlate(slate('2026-12-25', [{ key: 'cricket', matches: [match({ id: 'c', home: 'India', away: 'Kenya', tips: [] })] }])))
    page({ matches: football, allMatches: [...football, ...cricket], filters: { ...FILTER_DEFAULTS, sport: 'cricket' } })
    expect(screen.getByRole('heading', { name: 'No cricket matches left today' })).toBeInTheDocument()
  })
  it('a sport with no match that day offers every sport: Reset keeps the sport', async () => {
    const { setFilters } = page({ matches: football, filters: { ...FILTER_DEFAULTS, sport: 'basketball' } })
    expect(screen.getByRole('heading', { name: 'No basketball matches on this day' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Show all sports' }))
    expect(setFilters).toHaveBeenCalledWith({ sport: 'all' })
  })
  it('filters that match nothing still say so, with Reset', () => {
    page({ matches: football, filters: { ...FILTER_DEFAULTS, q: 'zzz' } })
    expect(screen.getByRole('heading', { name: 'No team matches “zzz”' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reset filters' })).toBeInTheDocument()
  })
})
