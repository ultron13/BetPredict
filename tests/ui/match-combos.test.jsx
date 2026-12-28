// Iteration 157: the Combos view on the Accumulators page.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import Accumulators from '../../src/pages/Accumulators.jsx'
import { buildCombos } from '../../shared/match-combos.mjs'
import { SlipContext, useSlipState } from '../../src/hooks/useSlip.js'
import { slate, match, partial } from '../fixtures.mjs'

const D = '2026-12-04'
const rates = { lambda: 2.1, mu: 0.8, avgHome: 1.5, avgAway: 1.2, home: { games: 16, scored: 34, conceded: 12 }, away: { games: 16, scored: 14, conceded: 26 } }
const testSlate = (/** @type {string | null} */ score = null) => {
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

beforeEach(() => window.localStorage.clear())

describe('Combos', () => {
  it('tracks a combo as placed, once, as one bet with no price of its own', async () => {
    const seen = { current: /** @type {ReturnType<typeof useSlipState> | null} */ (null) }
    const go = vi.fn()
    function Page() {
      const slip = useSlipState()
      seen.current = slip
      return <SlipContext.Provider value={slip}><Accumulators slate={testSlate()} params={new URLSearchParams('view=combos')} setParams={vi.fn()} stats={partial(null)} go={go} /></SlipContext.Provider>
    }
    render(<Page />)
    await userEvent.click(screen.getByRole('button', { name: 'Track as placed' }))
    expect(screen.queryByRole('button', { name: 'Track as placed' })).toBeNull()
    const [bet] = seen.current?.saved ?? []
    expect(bet).toMatchObject({ source: 'betpredict', name: expect.stringMatching(/^BetPredict 2-match combo · ticket 1 · /) })
    expect(bet.legs.map((l) => l.odds)).toEqual(Array(6).fill(null))
    await userEvent.click(screen.getByRole('button', { name: 'View in Bet tracker' }))
    expect(go).toHaveBeenCalledWith('/tracker')
  })
  it('opens on the combo a link names, and says when it is not here', () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    show(testSlate(), {}, 'view=combos&size=2&ticket=1')
    expect(scroll).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/is not here/)).toBeNull()
    show(testSlate(), {}, 'view=combos&size=3&ticket=2')
    expect(screen.getByText(/The 3-match combo, ticket 2, is not here/)).toBeInTheDocument()
  })
  it('says when a ticket was added later in the day, and why (iteration 176)', () => {
    const s = testSlate()
    show(s)
    expect(screen.queryByText(/^Added /)).toBeNull()
    const [t] = s.combos.tickets
    if (t) t.addedAt = `${D}T12:00:00.000Z`
    show(s)
    expect(screen.getByText(/^Added 4 Dec, \d\d:\d\d, after a match on an earlier ticket was taken off the list or postponed\.$/)).toBeInTheDocument()
  })
  it('shares its own link', async () => {
    show(testSlate())
    const writeText = vi.fn(async (/** @type {string} */ _t) => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await userEvent.click(screen.getByRole('button', { name: 'Share link' }))
    expect(writeText.mock.calls[0][0]).toMatch(/\/share\?date=2026-12-04&size=2&ticket=1&view=combos$/)
  })
  it('shows each match with its three selections, their joint chance and the season behind them', () => {
    show(testSlate())
    const card = screen.getByRole('article', { name: '2-match combo · Ticket 1' })
    const part = within(card).getByRole('group', { name: 'Arsenal v Hull' })
    expect(within(part).getAllByRole('listitem')).toHaveLength(3)
    expect(within(part).getByRole('heading')).toHaveTextContent(/fair odds \d/)
    expect(part).toHaveTextContent('Arsenal: 2.1 scored and 0.8 conceded a game (16 games)')
    expect(card).toHaveTextContent(/Estimated chance \d+% \(about 1 in \d+\)/)
    expect(screen.getByText(/Cards, corners and "2 up" are not offered/)).toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent('18+. Predictions and estimated chances are not guarantees')
  })
  it('marks each selection once its match is settled', () => {
    show(testSlate('2-0'))
    const part = screen.getByRole('group', { name: 'Arsenal v Hull' })
    expect(within(part).getAllByText('Won')).toHaveLength(3)
    expect(within(screen.getByRole('group', { name: 'Chelsea v Leeds' })).queryByText('Won')).toBeNull()
  })
  it('copies the ticket, match by match', async () => {
    show(testSlate())
    const writeText = vi.fn(async (/** @type {string} */ _t) => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await userEvent.click(screen.getByRole('button', { name: 'Copy selections' }))
    const lines = writeText.mock.calls[0][0].split('\n')
    expect(lines.at(-1)).toBe('An estimate, not a guarantee. 18+.') // iteration 179
    expect(lines).toHaveLength(4) // the heading, a line per match, the warning
    expect(lines.slice(1).join()).toMatch(/Arsenal v Hull: .+ \+ .+ \+ .+/)
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
  })
  it('shows the day and the kind as two choices, one picked in each (iteration 180)', async () => {
    const days = { today: D, setDate: vi.fn(), days: ['2026-12-05'], upcoming: [{ date: '2026-12-05', matches: 3, tickets: 2 }] }
    const picked = (/** @type {string} */ group) => within(screen.getByRole('group', { name: group })).getAllByRole('button', { pressed: true }).map((b) => b.textContent)
    show(slate(D, []), days)
    expect(picked('Day')).toEqual([expect.stringMatching(/^Today/)])
    expect(picked('Kind of accumulator')).toEqual(['Combos'])
    cleanup()
    show(slate(D, []), days, '')
    expect(picked('Kind of accumulator')).toEqual(['Daily'])
    cleanup()
    // Mixed tickets span three days, so no single day is picked.
    show(slate(D, []), days, 'view=mixed')
    expect(picked('Kind of accumulator')).toEqual([expect.stringMatching(/^Mixed/)])
    expect(within(screen.getByRole('group', { name: 'Day' })).queryByRole('button', { pressed: true })).toBeNull()
  })
  it('says when there are none, and closes from the day bar', async () => {
    const setParams = show(slate(D, []), { today: D, setDate: vi.fn(), days: [D], upcoming: [] })
    expect(screen.getByText('No combos for this date')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Daily' }))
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
