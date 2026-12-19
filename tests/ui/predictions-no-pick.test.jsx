// Live 2026-12-13: 242 of 467 matches had no tip, and the Predictions list opened on one
// ("No prediction · No external verdict"). One tap hides them.
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import Predictions from '../../src/pages/Predictions.jsx'
import { enrichSlate, FILTER_DEFAULTS } from '../../src/lib/matches.js'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { slate, match, tip } from '../fixtures.mjs'

const matches = enrichSlate(normalizeSlate(slate('2026-12-04', [
  { key: 'football', matches: [
    match({ id: 'a', home: 'Leeds', away: 'Hull', tips: [tip('sm', 'Match Result', 'Leeds to win')] }),
    match({ id: 'b', home: 'Stoke', away: 'Derby', tips: [] }),
  ] },
  { key: 'basketball', matches: [match({ id: 'c', home: 'Celtics', away: 'Knicks', tips: [] })] },
])))
const page = (filters, setFilters = vi.fn()) => render(
  <Predictions matches={matches} filters={{ ...FILTER_DEFAULTS, ...filters }} setFilters={setFilters} dates={[]} date="2026-12-04" setDate={() => {}} sourcesMap={{}} go={() => {}} />,
)

describe('Predictions: hide matches with no pick', () => {
  it('counts the matches without a pick in the selected sport and hides them on request', async () => {
    const setFilters = vi.fn()
    page({}, setFilters)
    await userEvent.click(screen.getByRole('button', { name: 'Hide the 2 with no pick' }))
    expect(setFilters).toHaveBeenCalledWith({ type: 'picked' })
  })

  it('counts only the selected sport', () => {
    page({ sport: 'football' })
    expect(screen.getByRole('button', { name: 'Hide the 1 with no pick' })).toBeInTheDocument()
  })

  it('offers nothing once a type filter is set, or when every match has a pick', () => {
    const { unmount } = page({ type: 'picked' })
    expect(screen.getByText(/Showing/)).toHaveTextContent('Showing 1 of 3 matches')
    expect(screen.queryByRole('button', { name: /with no pick/ })).toBeNull()
    unmount()
    render(<Predictions matches={matches.filter((m) => m.id === 'a')} filters={FILTER_DEFAULTS} setFilters={vi.fn()} dates={[]} date="2026-12-04" setDate={() => {}} sourcesMap={{}} go={() => {}} />)
    expect(screen.queryByRole('button', { name: /with no pick/ })).toBeNull()
  })
})
