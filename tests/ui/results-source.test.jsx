// I-24: the Results page says where each final score came from.
import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import Results from '../../src/pages/Results.jsx'

const row = (id, source) => ({
  id, sportKey: 'football', home: `Home ${id}`, away: `Away ${id}`, status: 'won', tips: [],
  result: { status: 'won', score: '2-1', tip: { source: 'sm', market: 'Match Result', pick: `Home ${id} to win` }, settledAt: '2026-12-10T22:00:00.000Z', ...(source ? { source } : {}) },
})

describe('I-24 score source on the Results page', () => {
  it('IMP-24-24 shows the score source per settled match, and "Not recorded" for results settled before sources were recorded', () => {
    render(<Results matches={[row('a', 'OpenLigaDB'), row('b')]} slate={{ slateDate: '2026-12-10' }} stats={null} dates={[]} date="2026-12-10" setDate={() => {}} />)
    const table = screen.getByRole('table')
    expect(within(table).getByRole('columnheader', { name: 'Score from' })).toBeInTheDocument()
    expect(within(screen.getByRole('row', { name: /Home a/ })).getByText('OpenLigaDB')).toBeInTheDocument()
    expect(within(screen.getByRole('row', { name: /Home b/ })).getByText('Not recorded')).toBeInTheDocument()
  })
})
