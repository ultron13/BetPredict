// Phase 3: the backtesting dashboard on the Analytics page (src/components/backtest.jsx).
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import { BacktestDashboard, ProfitLine, backtestFilters, backtestUrl, yieldText, historyText, clvNote } from '../../src/components/backtest.jsx'
import { trackRecordLedger, backtestReport } from '../../scripts/lib/track-record.mjs'
import { slate, match, tip } from '../fixtures.mjs'

const settled = (id, day, league, odds, grade) => slate(day, [{ key: 'football', name: 'Football', matches: [
  match({ id, home: `H${id}`, away: `A${id}`, league, tips: [tip('oddsapi', 'Match Result', `H${id} to win`, { odds, oddsKind: 'bookmaker' })], result: { status: grade, score: '1-0', tip: { source: 'oddsapi', market: 'Match Result' }, tipResults: [grade] } }),
] }])
const rows = trackRecordLedger([settled('a', '2026-12-01', 'Ligue 1', 2.5, 'won'), settled('b', '2026-12-02', 'Serie A', 2, 'lost'), settled('c', '2026-12-03', 'Ligue 1', 1.8, 'won')])
const json = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))

afterEach(() => { vi.unstubAllGlobals() })

describe('backtest helpers', () => {
  it('reads valid filters from the URL and builds the API URL', () => {
    const p = new URLSearchParams('bt_league=Ligue%201&bt_from=2026-12-01&bt_to=bad&days=7')
    expect(backtestFilters(p)).toEqual({ league: 'Ligue 1', from: '2026-12-01' })
    expect(backtestUrl({ league: 'Ligue 1', from: '2026-12-01' })).toBe('/api/backtest?league=Ligue+1&from=2026-12-01')
    expect(backtestUrl({})).toBe('/api/backtest')
    expect(yieldText(0.0321)).toBe('+3.2%')
    expect(yieldText(-0.04)).toBe('−4.0%')
    expect(yieldText(null)).toBe('—')
  })
})

describe('historyText (iteration 50)', () => {
  const report = (history) => ({ ...backtestReport(rows), windowDays: 31, history })
  it('says where the record comes from', () => {
    expect(historyText(report(undefined))).toBeNull()
    expect(historyText(report({ archive: 'ok', archivedDays: 40, windowFrom: '2026-12-01' })))
      .toBe('Graded predictions from 1 Dec 2026 to 3 Dec 2026: the last 31 days of stored slates, and 40 earlier days from the archive, kept as they were last graded.')
    expect(historyText(report({ archive: 'ok', archivedDays: 1, windowFrom: '2026-12-01' }))).toContain('and 1 earlier day from the archive')
    expect(historyText(report({ archive: 'none', archivedDays: 0, windowFrom: '2026-12-01' }))).toMatch(/stored slates\. Earlier days join from the archive as they leave that window\.$/)
    expect(historyText(report({ archive: 'unavailable', archivedDays: 0, windowFrom: '2026-12-01' }))).toMatch(/stored slates only\. The archive of earlier days could not be read just now\.$/)
  })
  it('shows it on the dashboard', async () => {
    vi.stubGlobal('fetch', vi.fn(() => json(report({ archive: 'ok', archivedDays: 2, windowFrom: '2026-12-01' }))))
    render(<BacktestDashboard params={new URLSearchParams()} setParams={() => {}} />)
    expect(await screen.findByText(/and 2 earlier days from the archive/)).toBeInTheDocument()
  })
})

describe('BacktestDashboard', () => {
  it('shows hit rate, yield with its interval, profit and breakdowns; filters write to the URL', async () => {
    const fetchMock = vi.fn((url) => {
      const q = Object.fromEntries(new URL(url, 'http://x').searchParams)
      return json(backtestReport(rows, q))
    })
    vi.stubGlobal('fetch', fetchMock)
    const setParams = vi.fn()
    render(<BacktestDashboard params={new URLSearchParams()} setParams={setParams} sourcesMap={{ oddsapi: { name: 'The Odds API' } }} />)
    expect(await screen.findByText('Yield', { selector: 'dt' })).toBeInTheDocument()
    // 2.5 won, 2 lost, 1.8 won: profit +1.3 over 3 bets
    const figure = (label) => screen.getByText(label, { selector: 'dt' }).parentElement
    expect(figure('Yield')).toHaveTextContent('+43.3%')
    expect(figure('Yield')).toHaveTextContent('3 priced bets · 95% CI')
    expect(figure('Profit')).toHaveTextContent('+1.30 u')
    expect(figure('Hit rate')).toHaveTextContent('67%')
    // AN-3: a rate's range is written as everywhere else; a signed one keeps "to".
    expect(figure('Hit rate')).toHaveTextContent('95% CI 21–94%')
    expect(figure('Yield')).toHaveTextContent(/95% CI −[\d.]+% to \+[\d.]+%/)
    expect(screen.getByRole('img', { name: /Running profit .* \+1\.30 u after 3 days with priced picks/ })).toBeInTheDocument()
    const byLeague = screen.getByRole('table', { name: 'By league' })
    expect(within(byLeague).getAllByRole('row').slice(1).map((r) => /** @type {HTMLTableRowElement} */ (r).cells[0].textContent)).toEqual(['Ligue 1', 'Serie A'])
    expect(within(screen.getByRole('table', { name: 'By provider' })).getByText('The Odds API')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/backtest', expect.anything())
    fireEvent.change(screen.getByLabelText('League'), { target: { value: 'Ligue 1' } })
    expect(setParams).toHaveBeenCalledWith({ bt_league: 'Ligue 1' })
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-02' } })
    expect(setParams).toHaveBeenCalledWith({ bt_from: '2026-12-02' })
  })

  it('applies URL filters, offers to clear them and says when nothing matches', async () => {
    vi.stubGlobal('fetch', vi.fn((url) => json(backtestReport(rows, Object.fromEntries(new URL(url, 'http://x').searchParams)))))
    const setParams = vi.fn()
    render(<BacktestDashboard params={new URLSearchParams('bt_sport=tennis')} setParams={setParams} />)
    expect(await screen.findByText('No graded predictions match these filters')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(setParams).toHaveBeenCalledWith(expect.objectContaining({ bt_sport: null, bt_league: null, bt_from: null }))
  })

  it('explains that the backtest needs the live API', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('<html>', { status: 200, headers: { 'Content-Type': 'text/html' } }))))
    render(<BacktestDashboard params={new URLSearchParams()} setParams={() => {}} />)
    expect(await screen.findByText('The backtest needs the live API')).toBeInTheDocument()
  })
})

describe('the running profit chart (AN-2)', () => {
  const day = (date, staked, profit, cumulative) => ({ date, n: 2, won: 1, lost: 1, staked, profit, cumulative })
  const labels = (c) => [...c.querySelectorAll('.plot-y span')].map((e) => e.textContent)

  it('says there is nothing to draw instead of a flat line when no pick had a price', () => {
    const { container, rerender } = render(<ProfitLine daily={[day('2026-12-01', 0, 0, 0), day('2026-12-02', 0, 0, 0)]} />)
    expect(screen.getByText(/none of these picks had a real price/)).toBeInTheDocument()
    expect(container.querySelector('svg')).toBeNull()
    rerender(<ProfitLine daily={[day('2026-12-01', 2, 1, 1), day('2026-12-02', 0, 0, 1)]} />)
    expect(screen.getByText(/needs at least two days with priced picks/)).toBeInTheDocument()
    expect(container.querySelector('svg')).toBeNull()
  })

  it('labels zero, the highest and the lowest, and leaves unpriced days out', () => {
    const { container, rerender } = render(<ProfitLine daily={[day('2026-12-01', 2, 3, 3), day('2026-12-02', 0, 0, 3), day('2026-12-03', 2, -5, -2)]} />)
    expect(screen.getByRole('img', { name: /−2\.00 u after 2 days with priced picks/ })).toBeInTheDocument()
    expect(labels(container)).toEqual(['0 u', '+3.00 u', '−2.00 u'])
    // A low just under zero would print over the zero label.
    rerender(<ProfitLine daily={[day('2026-12-01', 2, -0.1, -0.1), day('2026-12-03', 2, 9.1, 9)]} />)
    expect(labels(container)).toEqual(['0 u', '+9.00 u'])
  })
})

describe('closing line on the dashboard (iteration 51)', () => {
  it('shows the mean closing-line value and the share that beat the close, per group too', async () => {
    const report = backtestReport(rows)
    report.overall = { ...report.overall, clvN: 3, clv: 0.0667, beatClose: 0.6667 }
    report.bySource = report.bySource.map((r) => ({ ...r, clvN: 3, clv: 0.0667, beatClose: 0.6667 }))
    vi.stubGlobal('fetch', vi.fn(() => json(report)))
    render(<BacktestDashboard params={new URLSearchParams()} setParams={() => {}} />)
    const fig = (await screen.findByText('Closing line', { selector: 'dt' })).parentElement
    expect(fig).toHaveTextContent('+6.7%')
    expect(fig).toHaveTextContent('3 picks · 66.7% beat the close')
    expect(screen.getAllByRole('columnheader', { name: 'Closing line' }).length).toBeGreaterThan(0)
    expect(clvNote({ clvN: 1, beatClose: 0 })).toBe('1 pick · 0.0% beat the close')
  })

  it('says when there are no closing prices yet', async () => {
    vi.stubGlobal('fetch', vi.fn(() => json(backtestReport(rows))))
    render(<BacktestDashboard params={new URLSearchParams()} setParams={() => {}} />)
    const fig = (await screen.findByText('Closing line', { selector: 'dt' })).parentElement
    expect(fig).toHaveTextContent('No closing prices yet')
  })
})
