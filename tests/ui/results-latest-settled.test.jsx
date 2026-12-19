// Live 2026-12-13: Results opens on today, which has nothing settled in the morning, so the
// page said "No settled matches for this day" while 12 Dec had 211 graded picks one chip away.
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import Results from '../../src/pages/Results.jsx'

const pending = { id: 'p', sportKey: 'football', home: 'Home p', away: 'Away p', status: 'pending', tips: [{ source: 'sm', market: 'Match Result', pick: 'Home p to win' }] }
const dates = [
  { date: '2026-12-13', total: 462, settled: 0, won: 0, lost: 0 },
  { date: '2026-12-12', total: 841, settled: 211, won: 100, lost: 111 },
  { date: '2026-12-11', total: 370, settled: 68, won: 39, lost: 29 },
]
const page = (props) => render(<Results matches={[pending]} slate={{ slateDate: '2026-12-13' }} stats={null} dates={dates} date="2026-12-13" setDate={() => {}} {...props} />)

describe('Results points to the latest day with settled matches', () => {
  it('offers the newest earlier day that has results, and opens it', async () => {
    const setDate = vi.fn()
    page({ setDate })
    const btn = screen.getByRole('button', { name: 'See Sat 12 Dec: 100 won, 111 lost' })
    await userEvent.click(btn)
    expect(setDate).toHaveBeenCalledWith('2026-12-12')
  })

  it('offers nothing when no earlier day has results', () => {
    page({ dates: dates.map((d) => ({ ...d, settled: 0, won: 0, lost: 0 })) })
    expect(screen.queryByRole('button', { name: /^See / })).toBeNull()
  })

  it('never points forward to a newer day', () => {
    page({ slate: { slateDate: '2026-12-11' }, date: '2026-12-11', dates: dates.map((d) => (d.date === '2026-12-11' ? { ...d, settled: 0, won: 0, lost: 0 } : d)) })
    expect(screen.queryByRole('button', { name: /^See / })).toBeNull()
  })
})

describe('the daily record while the statistics load (live 2026-12-15)', () => {
  it('shows a loading state, not "No settled matches", until stats and dates arrive', () => {
    page({ dates: [], origins: {} })
    expect(screen.queryByText(/No settled matches in the retained window/)).toBeNull()
    expect(screen.getByRole('status', { name: 'Loading the daily record' })).toBeTruthy()
  })
  it('once loaded, an empty record still says so', () => {
    page({ dates: dates.map((d) => ({ ...d, won: 0, lost: 0 })), origins: { stats: 'live' } })
    expect(screen.getByText(/No settled matches in the retained window/)).toBeTruthy()
  })
  it('draws the record from the dates as soon as they hold one', () => {
    page({ origins: {} })
    expect(screen.queryByRole('status', { name: 'Loading the daily record' })).toBeNull()
  })
})
