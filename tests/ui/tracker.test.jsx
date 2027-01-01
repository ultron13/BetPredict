import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useLayoutEffect } from 'react'
import { act, render, screen, within, waitFor, fireEvent } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import Tracker, { legCounts, sortBets, historyCsv } from '../../src/pages/Tracker.jsx'
import Builder from '../../src/pages/Builder.jsx'
import { SlateContext } from '../../src/components/predictions.jsx'
import { SlipContext, useSlipState, SAVED_KEY } from '../../src/hooks/useSlip.js'
import { slateToday } from '../../src/lib/format.js'
import { slate, match, tip, partial } from '../fixtures.mjs'
import { slateCtx } from './contexts.js'

const D = '2026-12-04'
function testSlate() {
  return slate(D, [{
    key: 'football', name: 'Football', matches: [
      match({ id: 'w', home: 'Arsenal', away: 'Chelsea', result: { status: 'won', score: '2-0' }, tips: [tip('model', 'Match Result', 'Arsenal to win', { prob: 0.6 })] }),
      match({ id: 'l', home: 'Leeds', away: 'Hull', result: { status: 'lost', score: '0-1' }, tips: [tip('model', 'Match Result', 'Leeds to win', { prob: 0.6 })] }),
      match({ id: 'p', home: 'Derby', away: 'Stoke', tips: [tip('model', 'Match Result', 'Derby to win', { prob: 0.6 })] }),
    ],
  }])
}
const leg = (matchId, home, away, odds) => ({ date: D, sport: 'football', matchId, home, away, market: 'Match Result', pick: `${home} to win`, odds, oddsKind: 'model-fair', prob: 0.6 })
const saved = (id, name, legs, extra = {}) => ({ id, name, legs, stake: 100, currency: 'R', savedAt: '2026-12-04T08:00:00Z', placedAt: '2026-12-04T09:00:00Z', ...extra })

let api
function Providers({ s, children }) {
  const value = useSlipState()
  useLayoutEffect(() => { api = value })
  return (
    <SlateContext.Provider value={slateCtx({ sources: s.sources, generatedAt: s.generatedAt, slateDate: s.slateDate })}>
      <SlipContext.Provider value={value}>{children}</SlipContext.Provider>
    </SlateContext.Provider>
  )
}
const json = (body, status = 200) => ({ ok: status < 400, status, headers: { get: (/** @type {string} */ h) => (/type/i.test(h) ? 'application/json' : null) }, json: async () => body })
const HISTORY = [
  { date: '2026-12-03', size: 6, status: 'won', combinedProb: 0.05, fairOdds: 20, won: 6, lost: 0, void: 0, pending: 0, legs: [{ home: 'A', away: 'B', market: 'Match Result', pick: 'A to win', prob: 0.6, result: 'won' }] },
  { date: '2026-12-02', size: 8, status: 'lost', combinedProb: 0.01, fairOdds: 100, won: 5, lost: 1, void: 1, pending: 0, legs: [] },
  { date: '2026-12-04', size: 6, status: 'pending', combinedProb: 0.05, fairOdds: 20, won: 0, lost: 0, void: 0, pending: 6, legs: [] },
]

beforeEach(() => {
  window.localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).startsWith('/api/accumulators/history') ? json(HISTORY) : json({}, 404))))
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('Bet tracker', () => {
  it('prints the report from the toolbar', async () => {
    const print = vi.fn(); window.print = print
    const s = testSlate()
    render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    expect(screen.getByText(/BetPredict bet tracker report · printed/)).toHaveClass('print-only')
    await userEvent.click(screen.getByRole('button', { name: 'Print report' }))
    expect(print).toHaveBeenCalled()
  })

  it('prints which filter the accumulator history shows (live 2026-12-15: 20 winners under "Every daily accumulator")', async () => {
    const s = testSlate()
    render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    expect(await screen.findByText('Filter: All (3 of 3)')).toHaveClass('print-only')
    await userEvent.click(within(screen.getByRole('group', { name: 'Filter accumulator history' })).getByRole('button', { name: /^Won/ }))
    expect(screen.getByText('Filter: Won (1 of 3)')).toHaveClass('print-only')
  })

  it('explains how to track a bet when there are none', async () => {
    const go = vi.fn()
    render(<Providers s={testSlate()}><Tracker slate={testSlate()} go={go} /></Providers>)
    expect(screen.getByText('No tracked bets yet')).toBeInTheDocument()
    // T-3: the names of the buttons as they are now.
    expect(screen.getByText(/“Save & track as placed” in the builder, or “Track as placed” on a BetPredict accumulator/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Open the builder' }))
    expect(go).toHaveBeenCalledWith('/builder')
  })

  it('shows which leg of a tracked bet won, lost or is pending, with its day', async () => {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([
      saved('b', 'Three legs', [leg('w', 'Arsenal', 'Chelsea', 2), leg('l', 'Leeds', 'Hull', 2), leg('p', 'Derby', 'Stoke', 2)]),
    ]))
    const s = testSlate()
    render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    const table = screen.getByRole('table', { name: 'Tracked bets' })
    expect(screen.queryByRole('list', { name: 'Selections of Three legs' })).toBeNull()
    const show = within(table).getByRole('button', { name: 'Show selections of Three legs' })
    expect(show).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(show)
    const items = within(screen.getByRole('list', { name: 'Selections of Three legs' })).getAllByRole('listitem').map((li) => li.textContent)
    expect(items).toEqual([
      'Fri 4 Dec · Arsenal v Chelsea: Match Result Arsenal to winWon',
      'Fri 4 Dec · Leeds v Hull: Match Result Leeds to winLost',
      'Fri 4 Dec · Derby v Stoke: Match Result Derby to winPending',
    ])
    await userEvent.click(within(table).getByRole('button', { name: 'Hide selections of Three legs' }))
    expect(screen.queryByRole('list', { name: 'Selections of Three legs' })).toBeNull()
  })

  it('puts no single currency symbol on totals that add bets in different currencies', async () => {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([
      saved('a', 'Rand winner', [leg('w', 'Arsenal', 'Chelsea', 2.5)]),
      saved('b', 'Pound loser', [leg('l', 'Leeds', 'Hull', 2)], { currency: '£', placedAt: '2026-12-04T10:00:00Z' }),
    ]))
    const s = testSlate()
    render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    const mine = screen.getByRole('region', { name: 'My bets' })
    const fig = (label) => within(mine).getByText(label, { selector: 'dt' }).nextElementSibling
    expect(fig('Staked (settled)')).toHaveTextContent(/^200\.00$/)
    expect(fig('Profit / loss')).toHaveTextContent(/^\+50\.00$/)
    expect(within(mine).getByText(/more than one currency/)).toHaveTextContent('no currency symbol')
    // Each bet keeps its own currency.
    const rows = within(within(mine).getByRole('table', { name: 'Tracked bets' })).getAllByRole('row').slice(1)
    expect(rows.find((r) => r.textContent.includes('Pound loser'))).toHaveTextContent('−£100.00')
  })

  it('grades placed bets and totals profit, loss, hit rate and ROI', async () => {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([
      saved('a', 'Winner', [leg('w', 'Arsenal', 'Chelsea', 2.5)]),
      saved('b', 'Loser', [leg('w', 'Arsenal', 'Chelsea', 2), leg('l', 'Leeds', 'Hull', 2)], { placedAt: '2026-12-04T10:00:00Z' }),
      saved('c', 'Open', [leg('p', 'Derby', 'Stoke', 1.5)], { stake: null }),
      saved('d', 'Not placed', [leg('w', 'Arsenal', 'Chelsea', 2)], { placedAt: null }),
    ]))
    const s = testSlate()
    render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    const mine = screen.getByRole('region', { name: 'My bets' })
    const figures = within(mine).getAllByRole('definition')
    expect(figures.map((f) => f.textContent)).toEqual(expect.arrayContaining(['3', '50%', 'R200.00', '+R50.00', '25%']))
    const table = within(mine).getByRole('table', { name: 'Tracked bets' })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows.map((r) => /** @type {HTMLTableRowElement} */ (r).cells[0].textContent)).toEqual(['Loser', 'Winner', 'Open'])
    expect(rows[1]).toHaveTextContent('R250.00')
    expect(rows[1]).toHaveTextContent('+R150.00')
    expect(rows[0]).toHaveTextContent('−R100.00')
    expect(rows[2]).toHaveTextContent('Add stake')
    expect(within(mine).queryByText('Not placed')).toBeNull()
    const sizes = within(mine).getByRole('table', { name: 'Tracked bets by number of selections' })
    expect(within(sizes).getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual([
      'Singles21–0100% n = 1 · small sample+R150.00150% n = 1 · small sample',
      '2–4 selections10–10% n = 1 · small sample−R100.00−100% n = 1 · small sample',
    ])

    URL.createObjectURL = vi.fn(() => 'blob:bets'); URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    await userEvent.click(within(mine).getByRole('button', { name: 'Export CSV' }))
    expect(click).toHaveBeenCalledTimes(1)
    const blob = /** @type {Blob} */ (vi.mocked(URL.createObjectURL).mock.calls[0][0])
    const text = await blob.text()
    expect(text).toContain('Loser')
    expect(text).not.toContain('Not placed')
    click.mockRestore()
    await userEvent.click(within(mine).getByRole('button', { name: /^Won/ }))
    expect(within(table).getAllByRole('row').slice(1).map((r) => /** @type {HTMLTableRowElement} */ (r).cells[0].textContent)).toEqual(['Winner'])
    await userEvent.click(within(mine).getByRole('button', { name: /^Void/ }))
    expect(within(mine).getByText('No void bets.')).toBeInTheDocument()

    // Running P/L in the order placed: Winner (+150 at 09:00) then Loser (−100 at 10:00).
    await userEvent.click(within(within(mine).getByRole('group', { name: 'Filter tracked bets' })).getByRole('button', { name: /^All/ }))
    const chart = within(mine).getByRole('img', { name: 'Running profit / loss over 2 settled bets, ending at +R50.00' })
    const svg = chart
    svg.getBoundingClientRect = () => partial({ left: 0, width: 200, top: 0, height: 100 })
    fireEvent.mouseMove(svg, { clientX: 100 })
    expect(within(mine).getByRole('status')).toHaveTextContent('Winner won +R150.00 · total +R150.00')
    fireEvent.mouseLeave(svg)
    expect(within(mine).queryByRole('status')).toBeNull()
    const plRows = within(within(mine).getByText('View as table').closest('details')).getAllByRole('row').slice(1)
    expect(plRows.map((r) => /** @type {HTMLTableRowElement} */ (r).cells[4].textContent)).toEqual(['+R150.00', '+R50.00'])
  })

  it('keeps a bet graded after its slate ages out, by storing leg results', async () => {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([saved('a', 'Winner', [leg('w', 'Arsenal', 'Chelsea', 2.5), leg('l', 'Leeds', 'Hull', 2)].map((l, i) => ({ ...l, pick: i ? 'Hull to win' : l.pick })))]))
    const s = testSlate()
    const { unmount } = render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    // Both legs settle on the current slate; their results are stored on the bet.
    await waitFor(() => expect(Object.values(JSON.parse(window.localStorage.getItem(SAVED_KEY))[0].results)).toEqual(['won', 'won']))
    unmount()

    // 40 days later: the server no longer has that slate (404), only stored results remain.
    const later = slate('2027-01-13', [{ key: 'football', name: 'Football', matches: [] }])
    render(<Providers s={later}><Tracker slate={later} go={vi.fn()} /></Providers>)
    const table = within(screen.getByRole('region', { name: 'My bets' })).getByRole('table', { name: 'Tracked bets' })
    const row = within(table).getAllByRole('row')[1]
    expect(row).toHaveTextContent('Won')
    expect(row).toHaveTextContent('R500.00') // 100 × 2.5 × 2
  })

  it('records, validates, edits and removes a cash-out', async () => {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([saved('c', 'Open bet', [leg('p', 'Derby', 'Stoke', 3)])]))
    const s = testSlate()
    render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    const mine = screen.getByRole('region', { name: 'My bets' })
    const toggle = within(mine).getByRole('button', { name: 'Record a cash-out for Open bet' })
    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const form = within(mine).getByRole('form', { name: 'Cash-out for Open bet' })
    const input = within(form).getByLabelText('Amount received (R)')
    expect(input).toHaveFocus()
    await userEvent.type(input, 'abc')
    await userEvent.click(within(form).getByRole('button', { name: 'Save cash-out' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Enter the amount you received')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    await userEvent.clear(input)
    await userEvent.type(input, '160,5{Enter}')

    expect(within(mine).queryByRole('form')).toBeNull()
    const row = within(within(mine).getByRole('table', { name: 'Tracked bets' })).getAllByRole('row')[1]
    expect(row).toHaveTextContent('Cashed out')
    expect(row).toHaveTextContent('R160.50')
    expect(row).toHaveTextContent('+R60.50')
    expect(JSON.parse(window.localStorage.getItem(SAVED_KEY))[0].cashOut).toBe(160.5)
    expect(within(mine).getByRole('button', { name: /Cashed out/ })).toBeInTheDocument() // filter appears

    await userEvent.click(within(mine).getByRole('button', { name: 'Edit cash-out of Open bet' }))
    expect(within(mine).getByLabelText('Amount received (R)')).toHaveValue('160.5')
    await userEvent.click(within(mine).getByRole('button', { name: 'Remove cash-out' }))
    expect(within(mine).getAllByRole('row')[1]).toHaveTextContent('Pending')

    await userEvent.click(within(mine).getByRole('button', { name: 'Record a cash-out for Open bet' }))
    await userEvent.click(within(mine).getByRole('button', { name: 'Cancel' }))
    expect(within(mine).queryByRole('form')).toBeNull()
  })

  it('narrows the totals and table to a reporting period', async () => {
    const ago = (d) => new Date(Date.now() - d * 86400000).toISOString()
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([
      saved('a', 'Recent win', [leg('w', 'Arsenal', 'Chelsea', 2.5)], { placedAt: ago(1) }),
      saved('b', 'Old loss', [leg('l', 'Leeds', 'Hull', 2)], { placedAt: ago(20) }),
    ]))
    const s = testSlate()
    render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    const mine = screen.getByRole('region', { name: 'My bets' })
    const periods = within(mine).getByRole('group', { name: 'Reporting period' })
    const names = () => within(within(mine).getByRole('table', { name: 'Tracked bets' })).getAllByRole('row').slice(1).map((r) => /** @type {HTMLTableRowElement} */ (r).cells[0].textContent)
    expect(names()).toEqual(['Recent win', 'Old loss'])
    const pl = () => within(mine).getByText('Profit / loss', { selector: 'dt' }).nextElementSibling.textContent
    expect(pl()).toBe('+R50.00') // +150 − 100

    await userEvent.click(within(periods).getByRole('button', { name: '7 days' }))
    expect(within(periods).getByRole('button', { name: '7 days' })).toHaveAttribute('aria-pressed', 'true')
    expect(names()).toEqual(['Recent win'])
    expect(within(mine).getByText('Bets placed in the last 7 days.')).toBeInTheDocument()
    expect(pl()).toBe('+R150.00')
  })

  it('says when no bet falls in the chosen period', async () => {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([saved('b', 'Old loss', [leg('l', 'Leeds', 'Hull', 2)], { placedAt: new Date(Date.now() - 20 * 86400000).toISOString() })]))
    const s = testSlate()
    render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    const mine = screen.getByRole('region', { name: 'My bets' })
    await userEvent.click(within(mine).getByRole('button', { name: '7 days' }))
    expect(within(mine).getByText('No bets placed in the last 7 days')).toBeInTheDocument()
    expect(within(mine).getByText('You have 1 tracked bet placed earlier.')).toBeInTheDocument()
    await userEvent.click(within(mine).getByRole('button', { name: 'Show all time' }))
    expect(within(mine).getByRole('table', { name: 'Tracked bets' })).toBeInTheDocument()
  })

  it('shows the highs and lows once a bet has settled, a loss beside each win', async () => {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([
      saved('a', 'Big one', [leg('w', 'Arsenal', 'Chelsea', 2.5)], { placedAt: '2026-12-04T09:00:00Z' }),
      saved('b', 'Small one', [leg('w', 'Arsenal', 'Chelsea', 1.5)], { placedAt: '2026-12-04T10:00:00Z' }),
      saved('c', 'Miss', [leg('l', 'Leeds', 'Hull', 2)], { placedAt: '2026-12-04T11:00:00Z' }),
    ]))
    const s = testSlate()
    render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    const hl = screen.getByRole('region', { name: 'Highs and lows' })
    const value = (label) => within(hl).getByText(label).nextElementSibling.textContent
    expect(value('Biggest win')).toBe('+R150.00 Big one')
    expect(value('Longest odds landed')).toBe('2.50 Big one · 1 selection')
    expect(value('Biggest loss')).toBe('−R100.00 Miss')
    expect(value('Longest winning run')).toBe('2 wins')
    expect(value('Longest losing run')).toBe('1 loss')
    expect(value('Current run')).toBe('1 loss')
  })

  it('expected and actual: implied wins, wins, the range from luck and the total cost (iteration 192)', () => {
    const priced = (/** @type {ReturnType<typeof leg>} */ l) => ({ ...l, oddsKind: 'bookmaker' })
    const bets = [
      saved('a', 'One', [priced(leg('w', 'Arsenal', 'Chelsea', 2))]),
      saved('b', 'Two', [priced(leg('l', 'Leeds', 'Hull', 4))]),
      saved('c', 'Three', [priced(leg('l', 'Leeds', 'Hull', 4))]),
      saved('d', 'Ours', [leg('l', 'Leeds', 'Hull', 2)]),
      saved('e', 'Open', [priced(leg('p', 'Derby', 'Stoke', 2))]),
    ]
    const show = (/** @type {object[]} */ list) => {
      window.localStorage.setItem(SAVED_KEY, JSON.stringify(list))
      const s = testSlate()
      return render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    }
    const value = (/** @type {string} */ label) => within(screen.getByRole('region', { name: 'Expected and actual' })).getByText(label).nextElementSibling.textContent
    const first = show(bets)
    expect(value('Wins the prices implied')).toBe('1.0 of 3 bets')
    expect(value('Actual wins')).toBe('1 of 3 bets')
    expect(value('Usual range from luck alone')).toBe('0 to 3 wins, 95 times in 100') // all three win 1 time in 32, 3.1 %: over the 2.5 % cut off at each end
    expect(value('Total cost')).toBe('R200.00 R400.00 staked, R200.00 returned')
    expect(screen.getByText(/Not counted here: 1 settled bet whose/)).toBeInTheDocument()
    first.unmount()

    const winner = show([bets[0]])
    expect(value('Total cost')).toBe('None R100.00 staked, R200.00 returned')
    expect(screen.queryByText(/Not counted here/)).toBeNull()
    winner.unmount()

    const mixed = show([bets[0], { ...bets[1], currency: '£' }]) // several currencies have no one cost
    expect(within(screen.getByRole('region', { name: 'Expected and actual' })).queryByText('Total cost')).toBeNull()
    mixed.unmount()

    show([bets[4]]) // nothing settled
    expect(screen.queryByRole('region', { name: 'Expected and actual' })).toBeNull()
  })

  it('shows open bets that share a match, as a fact and no advice (iteration 196)', async () => {
    const day = slateToday()
    const on = (/** @type {string} */ id, pick = `${id} to win`) => ({ ...leg(id, id, 'Visitors', 2), date: day, pick })
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([
      ...['Mon', 'Tue', 'Wed', 'Thu'].map((n) => saved(n, n, [on('Ants'), on('Bees')], { stake: 50, placedAt: new Date().toISOString() })),
      saved('fri', 'Fri', [on('Ants', 'Draw'), on('Cats'), on('Dogs')], { stake: null }),
      saved('sat', 'Sat', [on('Cats'), on('Dogs')], { stake: 10 }),
    ]))
    const s = testSlate()
    render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    const box = screen.getByRole('region', { name: 'Open bets that share a match' })
    expect(box).toHaveTextContent('In 5 of your 6 open bets. R200.00 staked on those bets; 1 has no stake recorded. Some of them cannot win together.')
    expect(box).toHaveTextContent('Match Result: Ants to win (Mon, Tue, Wed and 1 more)')
    expect(box).toHaveTextContent('Match Result: Draw (Fri)')
    expect(box).not.toHaveTextContent(/cash|hedge|cover/i)
    expect(box).not.toHaveTextContent('Dogs v Visitors')
    await userEvent.click(within(box).getByRole('button', { name: 'Show all 4 matches' }))
    expect(box).toHaveTextContent('Dogs v Visitors')
    // A shorter period hides older bets from the totals, not from this.
    await userEvent.click(screen.getByRole('button', { name: '7 days' }))
    expect(box).toHaveTextContent('In 5 of your 6 open bets.')
    expect(box).toHaveTextContent('Every open bet is counted here, whenever it was placed.')
  })

  it('sorts tracked bets by column, announcing the order', async () => {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([
      saved('a', 'Winner', [leg('w', 'Arsenal', 'Chelsea', 2.5)], { placedAt: '2026-12-04T09:00:00Z' }),
      saved('b', 'Loser', [leg('w', 'Arsenal', 'Chelsea', 2), leg('l', 'Leeds', 'Hull', 2)], { placedAt: '2026-12-04T10:00:00Z' }),
      saved('c', 'Open', [leg('p', 'Derby', 'Stoke', 1.5)], { stake: null, placedAt: '2026-12-04T08:00:00Z' }),
    ]))
    const s = testSlate()
    render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    const table = within(screen.getByRole('region', { name: 'My bets' })).getByRole('table', { name: 'Tracked bets' })
    const names = () => within(table).getAllByRole('row').slice(1).map((r) => /** @type {HTMLTableRowElement} */ (r).cells[0].textContent)
    const header = (name) => within(table).getByRole('button', { name }).closest('th')
    expect(header('Placed')).toHaveAttribute('aria-sort', 'descending')
    expect(names()).toEqual(['Loser', 'Winner', 'Open'])

    await userEvent.click(within(table).getByRole('button', { name: 'Profit / loss' }))
    expect(header('Profit / loss')).toHaveAttribute('aria-sort', 'descending')
    expect(header('Placed')).toHaveAttribute('aria-sort', 'none')
    expect(names()).toEqual(['Winner', 'Loser', 'Open']) // no stake: no profit, last
    await userEvent.click(within(table).getByRole('button', { name: 'Profit / loss' }))
    expect(header('Profit / loss')).toHaveAttribute('aria-sort', 'ascending')
    expect(names()).toEqual(['Loser', 'Winner', 'Open']) // missing values stay last

    await userEvent.click(within(table).getByRole('button', { name: 'Accumulator' }))
    expect(header('Accumulator')).toHaveAttribute('aria-sort', 'ascending') // text starts A–Z
    expect(names()).toEqual(['Loser', 'Open', 'Winner'])
    await userEvent.click(within(table).getByRole('button', { name: 'Selections' }))
    expect(names()).toEqual(['Loser', 'Winner', 'Open']) // 2 legs first; 1-leg tie: newest first
  })

  it('sortBets falls back to the placed time for an unknown column', () => {
    /** @type {Parameters<typeof sortBets>[0]} */
    const bets = partial([{ placedAt: '1', legs: [] }, { placedAt: '3', legs: [] }, { placedAt: '2', legs: [] }])
    expect(sortBets(bets, 'nope', 'desc').map((b) => b.placedAt)).toEqual(['3', '2', '1'])
    expect(sortBets(bets, 'placed', 'asc').map((b) => b.placedAt)).toEqual(['1', '2', '3'])
    expect(sortBets(partial([{ placedAt: null, legs: [] }, { placedAt: null, legs: [] }]), 'placed', 'asc')).toHaveLength(2)
  })

  it('adds a stake to a bet tracked without one', async () => {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([saved('t', 'BetPredict 6-selection', [leg('w', 'Arsenal', 'Chelsea', 2.5)], { stake: null, currency: '' })]))
    const s = testSlate()
    render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    const mine = screen.getByRole('region', { name: 'My bets' })
    expect(within(mine).queryByRole('button', { name: /cash-out/ })).toBeNull() // needs a stake first
    await userEvent.click(within(mine).getByRole('button', { name: /^Add stake ?to BetPredict 6-selection$/ }))
    const form = within(mine).getByRole('form', { name: 'Stake for BetPredict 6-selection' })
    const input = within(form).getByLabelText('Stake')
    expect(input).toHaveFocus()
    await userEvent.type(input, '0{Enter}')
    expect(within(form).getByRole('alert')).toHaveTextContent('Enter a stake above 0 and up to 1,000,000, without thousands separators')
    // "1,000" could be a thousand or one: it is refused, never read as 1.
    await userEvent.clear(input)
    await userEvent.type(input, '1,000{Enter}')
    expect(within(form).getByRole('alert')).toHaveTextContent('without thousands separators')
    await userEvent.selectOptions(within(form).getByLabelText('Currency'), '£')
    await userEvent.clear(input)
    await userEvent.type(input, '25,50{Enter}')
    expect(within(mine).queryByRole('form')).toBeNull()
    const row = within(within(mine).getByRole('table', { name: 'Tracked bets' })).getAllByRole('row')[1]
    expect(row).toHaveTextContent('£25.50')
    expect(row).toHaveTextContent('£63.75') // won at 2.50
    expect(JSON.parse(window.localStorage.getItem(SAVED_KEY))[0]).toMatchObject({ stake: 25.5, currency: '£' })
    // With a stake, a cash-out can now be recorded.
    expect(within(mine).getByRole('button', { name: 'Record a cash-out for BetPredict 6-selection' })).toBeInTheDocument()
  })

  it('counts what has been decided, so a new bet does not read as losing (iteration 180)', () => {
    const at = (/** @type {string} */ id, /** @type {string} */ h) => leg(id, h, `${h} Rovers`, 2)
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([saved('n', 'New', [at('n1', 'Derby'), at('n2', 'Stoke')])]))
    const s = testSlate()
    render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    const row = within(screen.getByRole('table', { name: 'Tracked bets' })).getAllByRole('row')[1]
    expect(row).toHaveTextContent('0 won · 0 lost · 2 pending')
    expect(row).not.toHaveTextContent('0/2')
  })
  it('names every way a selection can end', () => {
    expect(legCounts({ won: 1, lost: 0, 'half-won': 1, 'half-lost': 2, void: 1, pending: 0 })).toBe('1 won · 0 lost · 1 half won · 2 half lost · 1 void')
  })

  it('takes one price for a bet whose linked selections have none, and changes or removes it (iteration 158)', async () => {
    const legs = [leg('w', 'Arsenal', 'Chelsea', null), { ...leg('w', 'Arsenal', 'Chelsea', null), market: 'Total Goals', pick: 'Over 1.5' }]
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([saved('c', 'Combo', legs)]))
    const s = testSlate()
    render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    const mine = screen.getByRole('region', { name: 'My bets' })
    const row = () => within(within(mine).getByRole('table', { name: 'Tracked bets' })).getAllByRole('row')[1]
    expect(row()).toHaveTextContent('2 won · 0 lost')
    expect(row()).not.toHaveTextContent('R350.00')
    await userEvent.click(within(mine).getByRole('button', { name: /^Add odds ?to Combo$/ }))
    const input = within(mine).getByLabelText('Total odds (decimal)')
    await userEvent.type(input, '1{Enter}')
    expect(within(mine).getByRole('alert')).toHaveTextContent('Enter decimal odds from 1.01 to 1,000,000')
    await userEvent.clear(input)
    await userEvent.type(input, '3,5{Enter}')
    expect(row()).toHaveTextContent('R350.00')
    expect(JSON.parse(window.localStorage.getItem(SAVED_KEY))[0]).toMatchObject({ totalOdds: 3.5 })
    // Opened in the builder, the price goes with the bet until its selections change.
    act(() => api.open('c'))
    expect(api.slip.totalOdds).toBe(3.5)
    act(() => api.applySlip({ legs: api.slip.legs, stake: 50, currency: 'R' }))
    expect(api.slip).toMatchObject({ totalOdds: 3.5, stake: 50 })
    act(() => api.applySlip({ legs: api.slip.legs.slice(0, 1), stake: 50, currency: 'R' }))
    expect(api.slip.totalOdds).toBeNull()
    act(() => api.open('c'))
    act(() => api.remove(api.slip.legs[1].key))
    expect(api.slip.totalOdds).toBeNull()
    // A price or stake entered here while the bet is open in the builder survives a save there.
    act(() => api.open('c'))
    act(() => { api.setTotalOdds('c', 4); api.setSavedStake('c', 100, 'R') })
    act(() => { api.save() })
    expect(api.saved[0]).toMatchObject({ id: 'c', totalOdds: 4, stake: 100 })
    expect(row()).toHaveTextContent('R400.00')
    await userEvent.click(within(mine).getByRole('button', { name: /edit the odds of Combo/ }))
    await userEvent.click(within(mine).getByRole('button', { name: 'Remove odds' }))
    expect(row()).not.toHaveTextContent('R400.00')
  })

  it('lists the combos apart, by their matches (iteration 158)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => json(String(url).includes('kind=combos') ? [{ ...HISTORY[1], size: 3, ticket: 2 }] : HISTORY)))
    const s = testSlate()
    render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    const hist = screen.getByRole('region', { name: 'BetPredict accumulator history' })
    await userEvent.click(within(hist).getByRole('button', { name: 'Combos' }))
    expect(await within(hist).findByText('3 matches · no. 2')).toBeInTheDocument()
    expect(within(hist).getByText(/0 of 1 settled combos won/)).toBeInTheDocument()
    expect(within(hist).getByRole('button', { name: /Show selections of number 2 of the 3-match combo/ })).toBeInTheDocument()
  })

  it('lists every BetPredict accumulator, not the winners first (iteration 89), and can filter them, with legs', async () => {
    const s = testSlate()
    render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    const hist = screen.getByRole('region', { name: 'BetPredict accumulator history' })
    expect(within(hist).getByRole('status', { name: 'Loading accumulator history' })).toBeInTheDocument()
    const table = await within(hist).findByRole('table', { name: 'BetPredict accumulator history' })
    expect(within(hist).getByText(/1 of 2 settled daily accumulators won \(50%, n = 2 · small sample\)/)).toBeInTheDocument()
    expect(within(hist).getByRole('button', { name: /^All/ })).toHaveAttribute('aria-pressed', 'true')
    expect(within(table).getAllByRole('row')).toHaveLength(4)
    await userEvent.click(within(hist).getByRole('button', { name: /^Won/ }))
    expect(within(table).getAllByRole('row')).toHaveLength(2)
    await userEvent.click(within(table).getByRole('button', { name: /Show selections of the 6-selection/ }))
    expect(within(table).getByText(/A v B/)).toBeInTheDocument()
    await userEvent.click(within(table).getByRole('button', { name: /Hide selections/ }))
    URL.createObjectURL = vi.fn(() => 'blob:h'); URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    await userEvent.click(within(hist).getByRole('button', { name: 'Export CSV' }))
    expect(click).toHaveBeenCalledTimes(1)
    click.mockRestore()
    await userEvent.click(within(hist).getByRole('button', { name: /^All/ }))
    expect(within(table).getAllByRole('row')).toHaveLength(4)
    await userEvent.click(within(hist).getByRole('button', { name: /^Void/ }))
    expect(within(hist).getByText('No void accumulators in the last 31 days.')).toBeInTheDocument()
  })

  it('IMP-10-2 regression: several tickets of one size and date are separate rows with their ticket number (were duplicate React keys)', async () => {
    const ticket = (n) => ({ ...HISTORY[0], ticket: n, legs: [{ home: `H${n}`, away: `A${n}`, market: 'Match Result', pick: `H${n} to win`, prob: 0.6, result: 'won' }] })
    vi.stubGlobal('fetch', vi.fn(async () => json([ticket(1), ticket(2), ticket(3)])))
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const s = testSlate()
    render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    const table = await screen.findByRole('table', { name: 'BetPredict accumulator history' })
    expect(within(table).getAllByRole('row')).toHaveLength(4)
    expect(within(table).getByText('6 selections · no. 2')).toBeInTheDocument()
    await userEvent.click(within(table).getByRole('button', { name: /Show selections of number 3 of the 6-selection/ }))
    expect(within(table).getByText(/H3 v A3/)).toBeInTheDocument()
    expect(errors.mock.calls.filter((c) => String(c[0]).includes('same key'))).toEqual([])
  })

  it('lists the mixed tickets, losses included, and fetches a ticket’s selections when it is opened (iteration 132)', async () => {
    const row = (batch, ticket, status) => ({ date: '2026-12-03', batch, size: 2, ticket, status, combinedProb: 0.3, fairOdds: 3.3, won: 1, lost: status === 'lost' ? 1 : 0, void: 0, pending: 0 })
    const list = [row(2, 1, 'lost'), row(1, 1, 'won'), row(1, 2, 'lost')]
    const legs = (n) => [{ date: '2026-12-04', home: `H${n}`, away: `A${n}`, market: 'Match Result', pick: `H${n} to win`, prob: 0.6, result: 'won' }]
    let fail = true
    const fetchMock = vi.fn(async (url) => {
      const q = new URL(String(url), 'http://x').searchParams
      if (q.get('batch')) {
        if (fail) { fail = false; return json({ error: 'down' }, 500) }
        return json(list.filter((r) => r.batch === Number(q.get('batch'))).map((r) => ({ ...r, legs: legs(`${r.batch}${r.ticket}`) })))
      }
      return json(q.get('kind') === 'mixed' ? list : HISTORY)
    })
    vi.stubGlobal('fetch', fetchMock)
    const s = testSlate()
    render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    const hist = screen.getByRole('region', { name: 'BetPredict accumulator history' })
    await within(hist).findByRole('table')
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('kind=mixed'))).toBe(false) // only when asked for
    await userEvent.click(within(hist).getByRole('button', { name: 'Mixed' }))
    expect(await within(hist).findByText(/1 of 3 settled mixed accumulators won/)).toBeInTheDocument()
    expect(within(hist).getByText('2 selections · batch 1 · no. 2')).toBeInTheDocument()
    // The first request fails: the row says so, and opening it again asks again.
    const open = () => within(hist).getByRole('button', { name: /(Show|Hide) selections of number 1 of mixed batch 1/ })
    await userEvent.click(open())
    expect(await within(hist).findByText(/could not be loaded/)).toBeInTheDocument()
    await userEvent.click(open())
    await userEvent.click(open())
    expect(await within(hist).findByText(/H11 v A11/)).toHaveTextContent('Fri 4 Dec: H11 v A11')
    // Another ticket of the batch needs no other request.
    const asked = fetchMock.mock.calls.length
    await userEvent.click(within(hist).getByRole('button', { name: /Show selections of number 2 of mixed batch 1/ }))
    expect(await within(hist).findByText(/H12 v A12/)).toBeInTheDocument()
    expect(fetchMock.mock.calls.length).toBe(asked)
    expect(historyCsv(list).split(/\r?\n/)[0]).toBe('Date,Mixed batch,Size,Number,Status,Fair odds,Estimated chance,Won,Lost,Void,Pending')
  })

  it('T-2: lists 50 accumulators at a time, and a new filter starts again from 50', async () => {
    const many = Array.from({ length: 120 }, (_, i) => ({ ...HISTORY[1], ticket: i + 1, status: i % 2 ? 'lost' : 'won' }))
    vi.stubGlobal('fetch', vi.fn(async () => json(many)))
    const s = testSlate()
    render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    const table = await screen.findByRole('table', { name: 'BetPredict accumulator history' })
    const hist = screen.getByRole('region', { name: 'BetPredict accumulator history' })
    const count = () => within(table).getAllByRole('row').length - 1
    expect(count()).toBe(50)
    expect(within(hist).getByText('Showing 50 of 120, newest first')).toBeInTheDocument()
    await userEvent.click(within(hist).getByRole('button', { name: 'Show 50 more' }))
    expect(count()).toBe(100)
    await userEvent.click(within(hist).getByRole('button', { name: 'Show 20 more' }))
    expect(count()).toBe(120)
    expect(within(hist).queryByRole('button', { name: /more$/ })).toBeNull()
    expect(within(hist).getByText('Showing 120 of 120, newest first')).toHaveFocus()
    await userEvent.click(within(hist).getByRole('button', { name: /^Won/ }))
    expect(count()).toBe(50)
    expect(within(hist).getByText('Showing 50 of 60, newest first')).toBeInTheDocument()
  })

  it('says when no accumulator has won, and when the API is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json([HISTORY[1]])))
    const s = testSlate()
    const { unmount } = render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    expect(await screen.findByRole('table', { name: 'BetPredict accumulator history' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^Won/ }))
    expect(screen.getByText('No BetPredict accumulator has won in the last 31 days.')).toBeInTheDocument()
    unmount()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    expect(await screen.findByText(/needs a connection to BetPredict/)).toBeInTheDocument()
  })

  it('tracks a saved accumulator as placed from the builder, and stops tracking it', async () => {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([saved('a', 'Winner', [leg('w', 'Arsenal', 'Chelsea', 2.5)], { placedAt: null })]))
    const s = testSlate()
    render(<Providers s={s}><Builder slate={s} /></Providers>)
    const btn = screen.getByRole('button', { name: 'Track Winner as a placed bet' })
    expect(btn).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(btn)
    await waitFor(() => expect(api.saved[0].placedAt).toEqual(expect.any(String)))
    // Saving changes keeps the placed flag; a duplicate is not placed.
    api.open('a')
    await waitFor(() => expect(api.slip.id).toBe('a'))
    api.save()
    await waitFor(() => expect(api.saved[0].savedAt).not.toBe('2026-12-04T08:00:00Z'))
    expect(api.saved[0].placedAt).toEqual(expect.any(String))
    api.duplicate('a')
    await waitFor(() => expect(api.saved).toHaveLength(2))
    expect(api.saved[0].placedAt).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Stop tracking Winner as a placed bet' }))
    await waitFor(() => expect(api.saved.find((x) => x.id === 'a').placedAt).toBeNull())
  })

  it('saves and tracks the slip in one step from the builder', async () => {
    const go = vi.fn()
    const s = testSlate()
    render(<Providers s={s}><Builder slate={s} go={go} /></Providers>)
    await userEvent.click(screen.getByRole('button', { name: /^Add Derby v Stoke: Match Result Derby to win/ }))
    const slip = screen.getByRole('region', { name: 'Your accumulator' })
    await userEvent.click(within(slip).getByRole('button', { name: 'Save & track as placed' }))
    await waitFor(() => expect(api.saved).toHaveLength(1))
    expect(api.saved[0].placedAt).toEqual(expect.any(String))
    expect(api.slip.id).toBe(api.saved[0].id)
    expect(within(slip).getByText('Saved and tracked.')).toBeInTheDocument()
    // Already tracked: the button gives way to a link to the tracker.
    expect(within(slip).queryByRole('button', { name: 'Save & track as placed' })).toBeNull()
    await userEvent.click(within(slip).getByRole('button', { name: 'View in Bet tracker' }))
    expect(go).toHaveBeenCalledWith('/tracker')
    // Plain saves of a tracked slip keep it tracked, and say so.
    await userEvent.click(within(slip).getByRole('button', { name: /Save changes/ }))
    expect(api.saved[0].placedAt).toEqual(expect.any(String))
    expect(within(slip).getByRole('button', { name: 'Tracked as placed · view' })).toBeInTheDocument()
  })
})

describe('ProfitLine', () => {
  it('needs two settled bets, and draws below zero in the loss colour', async () => {
    const { ProfitLine } = await import('../../src/components/charts.jsx')
    const fmt = (n) => `${n}`
    const { rerender, container } = render(<ProfitLine points={[{ id: 'a', name: 'A', status: 'won', profit: 5, cumulative: 5 }]} format={fmt} />)
    expect(screen.getByText(/At least two settled bets/)).toBeInTheDocument()
    rerender(<ProfitLine points={[{ id: 'a', name: 'A', status: 'lost', profit: -5, cumulative: -5 }, { id: 'b', name: 'B', status: 'lost', profit: -5, cumulative: -10 }]} format={fmt} />)
    expect(container.querySelector('path.line')).toHaveClass('line--neg')
    expect([...container.querySelectorAll('.plot-y span')].map((s) => s.textContent)).toEqual(['0', '-10'])
    const svg = screen.getByRole('img')
    fireEvent.mouseMove(svg, { clientX: 10 }) // zero-width in jsdom: ignored
    expect(screen.queryByRole('status')).toBeNull()
  })
})

describe('TRK-03 saved accumulator outcomes panel', () => {
  it('is empty with a hint, then lists totals and categories with n beside every rate', async () => {
    const { SavedOutcomes } = await import('../../src/pages/Tracker.jsx')
    const { SlipContext } = await import('../../src/hooks/useSlip.js')
    const { slate, match } = await import('../fixtures.mjs')
    const s = slate('2026-12-04', [{ key: 'football', name: 'Football', matches: [match({ id: 'a', result: { status: 'won', score: '2-0', tipResults: [] } }), match({ id: 'b' })] }])
    const leg = (id) => ({ key: `2026-12-04|football|${id}|Match Result|Arsenal to win`, date: '2026-12-04', sport: 'football', matchId: id, market: 'Match Result', pick: 'Arsenal to win', home: 'Arsenal', away: 'Chelsea', odds: 2 })
    const { unmount } = render(<SlipContext.Provider value={partial({ saved: [] })}><SavedOutcomes slate={s} /></SlipContext.Provider>)
    expect(screen.getByText('No saved accumulators yet')).toBeInTheDocument()
    unmount()
    const saved = [
      { id: '1', name: 'Won single', legs: [leg('a')], savedAt: 'x' },
      { id: '2', name: 'Open double', legs: [leg('a'), leg('b')], savedAt: 'x', placedAt: '2026-12-04T09:00:00Z' },
    ]
    render(<SlipContext.Provider value={partial({ saved })}><SavedOutcomes slate={s} /></SlipContext.Provider>)
    const table = screen.getByRole('table', { name: 'Saved accumulator outcomes by category' })
    const rows = within(table).getAllByRole('row').slice(1).map((r) => r.textContent)
    expect(rows[0]).toBe('Small (1–3 selections)21–001100% n = 1 · small sample')
    expect(screen.getByText('Win rate', { selector: 'dt' }).closest('.figure')).toHaveTextContent('100%n = 1 · small sample')
  })
})
