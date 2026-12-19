// I-24: the Results page says where each final score came from.
import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import Results from '../../src/pages/Results.jsx'
import { partial } from '../fixtures.mjs'

const row = (id, source) => partial({
  id, sportKey: 'football', home: `Home ${id}`, away: `Away ${id}`, status: 'won', tips: [],
  result: { status: 'won', score: '2-1', tip: { source: 'sm', market: 'Match Result', pick: `Home ${id} to win` }, settledAt: '2026-12-10T22:00:00.000Z', ...(source ? { source } : {}) },
})

describe('I-24 score source on the Results page', () => {
  it('IMP-24-24 shows the score source per settled match, and "Not recorded" for results settled before sources were recorded', () => {
    render(<Results matches={[row('a', 'OpenLigaDB'), row('b')]} slate={partial({ slateDate: '2026-12-10' })} stats={null} dates={[]} date="2026-12-10" setDate={() => {}} />)
    const table = screen.getByRole('table')
    expect(within(table).getByRole('columnheader', { name: 'Score from' })).toBeInTheDocument()
    expect(within(screen.getByRole('row', { name: /Home a/ })).getByText('OpenLigaDB')).toBeInTheDocument()
    expect(within(screen.getByRole('row', { name: /Home b/ })).getByText('Not recorded')).toBeInTheDocument()
  })
})

describe('the day\'s figures agree with its record (live 2026-12-14: 11 Dec read 58–44 under a bar of 39–29)', () => {
  const lost = (id) => ({ ...row(id), status: 'lost', result: { ...row(id).result, status: 'lost' } })
  const matches = [row('a'), row('b'), lost('c'), lost('d')]
  const render4 = (dates) => render(<Results matches={matches} slate={partial({ slateDate: '2026-12-11' })} stats={null} dates={dates} date="2026-12-11" setDate={() => {}} />)
  const fig = (label) => screen.getByText(label, { selector: 'dt' }).nextElementSibling.textContent
  it('leaves out the matches counted on another day, and marks them in the table', () => {
    render4([{ date: '2026-12-11', won: 1, lost: 1, duplicates: 2, duplicateIds: ['football|b', 'football|d'] }])
    expect(fig('Won')).toBe('1')
    expect(fig('Lost')).toBe('1')
    expect(screen.getByText(/2 of this day's matches are also listed on another day and counted there in the record above; they are left out of these figures and marked in the table\./)).toBeInTheDocument()
    const table = screen.getByRole('columnheader', { name: 'Score from' }).closest('table')
    expect(within(table).getAllByRole('row')).toHaveLength(5) // all four graded matches stay listed
    expect(within(screen.getByRole('row', { name: /Home b/ })).getByText(/counted on another day/)).toBeInTheDocument()
    expect(within(screen.getByRole('row', { name: /Home a/ })).queryByText(/counted on another day/)).toBeNull()
  })
  it('counts every match when the index does not name them (an older API)', () => {
    render4([{ date: '2026-12-11', duplicates: 2 }])
    expect(fig('Won')).toBe('2')
    expect(screen.getByText(/counted there in the record above\.$/)).toBeInTheDocument()
    expect(screen.queryByText(/counted on another day/)).toBeNull()
  })
})

describe('the window chart\'s note keeps its place while the statistics load (Core Web Vitals, 2026-12-18)', () => {
  const props = { matches: [], slate: { slateDate: '2026-12-11' }, dates: [], date: '2026-12-11', setDate: () => {} }
  it('reserves the line, hidden, before the statistics arrive', () => {
    const { container } = render(<Results {...props} stats={null} />)
    expect(container.querySelector('.note.is-placeholder')).toHaveAttribute('aria-hidden', 'true')
  })
  it('then says how many days are graded', () => {
    const { container } = render(<Results {...props} stats={partial({ settledDays: 31, windowDays: 31, days: [], kpis: {} })} />)
    expect(screen.getByText('Graded picks on every day of the window.')).toBeInTheDocument()
    expect(container.querySelector('.is-placeholder')).toBeNull()
  })
})
