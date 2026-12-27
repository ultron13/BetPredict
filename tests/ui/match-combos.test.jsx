// Iteration 157: the Combos view on the Accumulators page.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import Accumulators from '../../src/pages/Accumulators.jsx'
import { buildCombos } from '../../shared/match-combos.mjs'
import { slate, match, partial } from '../fixtures.mjs'

const D = '2026-12-04'
const rates = { lambda: 2.1, mu: 0.8, avgHome: 1.5, avgAway: 1.2, home: { games: 16, scored: 34, conceded: 12 }, away: { games: 16, scored: 14, conceded: 26 } }
const testSlate = (score) => {
  const matches = [['Arsenal', 'Hull'], ['Chelsea', 'Leeds']].map(([home, away], i) => match({ id: `m${i}`, home, away, tips: [], kickoffUtc: `${D}T15:00:00.000Z`, stats: { competition: { name: 'Premier League' }, rates } }))
  const s = slate(D, [{ key: 'football', name: 'Football', matches }])
  s.combos = { builtAt: `${D}T00:10:00.000Z`, tickets: buildCombos(s, { now: new Date(`${D}T00:10:00Z`) }) }
  if (score) Object.assign(matches[0], { result: { status: 'won', score, tipResults: [] } })
  return s
}
const show = (s, extra = {}, view = 'view=combos') => {
  const setParams = vi.fn()
  render(<Accumulators slate={s} params={new URLSearchParams(view)} setParams={setParams} stats={partial(null)} {...extra} />)
  return setParams
}

describe('Combos', () => {
  it('shows each match with its three selections, their joint chance and the season behind them', () => {
    show(testSlate())
    const card = screen.getByRole('article', { name: '2-match combo · Ticket 1' })
    const part = within(card).getByRole('region', { name: 'Arsenal v Hull' })
    expect(within(part).getAllByRole('listitem')).toHaveLength(3)
    expect(within(part).getByRole('heading')).toHaveTextContent(/fair odds \d/)
    expect(part).toHaveTextContent('Arsenal: 2.1 scored and 0.8 conceded a game (16 games)')
    expect(card).toHaveTextContent(/Estimated chance \d+% \(about 1 in \d+\)/)
    expect(screen.getByText(/Cards, corners and "2 up" are not offered/)).toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent('18+. Predictions and estimated chances are not guarantees')
  })
  it('marks each selection once its match is settled', () => {
    show(testSlate('2-0'))
    const part = screen.getByRole('region', { name: 'Arsenal v Hull' })
    expect(within(part).getAllByText('Won')).toHaveLength(3)
    expect(within(screen.getByRole('region', { name: 'Chelsea v Leeds' })).queryByText('Won')).toBeNull()
  })
  it('copies the ticket, match by match', async () => {
    show(testSlate())
    const writeText = vi.fn(async (/** @type {string} */ _t) => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await userEvent.click(screen.getByRole('button', { name: 'Copy selections' }))
    const lines = writeText.mock.calls[0][0].split('\n')
    expect(lines).toHaveLength(3)
    expect(lines.slice(1).join()).toMatch(/Arsenal v Hull: .+ \+ .+ \+ .+/)
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
  })
  it('says when there are none, and closes from the day bar', async () => {
    const setParams = show(slate(D, []), { today: D, setDate: vi.fn(), days: [D], upcoming: [] })
    expect(screen.getByText('No combos for this date')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Combos' }))
    expect(setParams).toHaveBeenCalledWith({ size: null, ticket: null, view: null, batch: null })
  })
  it('opens from the day bar, on today when a coming day is shown', async () => {
    const setDate = vi.fn()
    const setParams = show(slate('2026-12-05', []), { today: D, setDate, days: [D], upcoming: [] }, '')
    await userEvent.click(screen.getByRole('button', { name: 'Combos' }))
    expect(setDate).toHaveBeenCalledWith(D)
    expect(setParams).toHaveBeenCalledWith({ size: null, ticket: null, view: 'combos', batch: null })
  })
  it('says a coming day has none yet, not that it has too few matches', () => {
    show(slate('2026-12-05', []), { today: D, setDate: vi.fn(), days: [D], upcoming: [] })
    expect(screen.getByText('Combos are posted on the day')).toBeInTheDocument()
    expect(screen.queryByText('No combos for this date')).toBeNull()
  })
  it('has its own record, by matches', () => {
    const row = { built: 4, won: 1, lost: 2, void: 0, pending: 1, settled: 3, accuracy: 1 / 3, legs: { won: 14, lost: 4, void: 0, settled: 18, accuracy: 0.78 } }
    show(testSlate(), { stats: partial({ comboAccumulators: { 2: row } }) })
    expect(screen.getByRole('cell', { name: '2 matches' })).toBeInTheDocument()
  })
})
