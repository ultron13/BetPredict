import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { RefreshCw } from 'lucide-react'
import { IconButton, ExternalAnchor, Panel, EmptyState, ErrorState, LoadingSkeleton, Figure, AccuracyText } from '../../src/components/ui.jsx'
import {
  SlateContext, SourceBadge, KindTag, ResultBadge, GradeBadge, ProbabilityBar, OddsDisplay, ConsensusIndicator,
} from '../../src/components/predictions.jsx'
import { SignalComparison, PredictionBreakdown } from '../../src/components/MatchDetails.jsx'
import { MatchRow, MatchList } from '../../src/components/MatchRow.jsx'
import { DateNavigator, SportSelector, SearchBar, FilterPanel } from '../../src/components/filters.jsx'
import { AccuracyBars } from '../../src/components/AccuracyBars.jsx'
import { DailyRecordChart, RollingLine } from '../../src/components/charts.jsx'
import { enrichSlate, FILTER_DEFAULTS } from '../../src/lib/matches.js'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { slate, match, tip, partial } from '../fixtures.mjs'
import { providerRows } from '../../src/components/ProviderStatus.jsx'
import { MODEL_UNAVAILABLE_REASON } from '../../scripts/lib/providers.mjs'
import { slateCtx } from './contexts.js'

const sources = slate().sources
const ctx = slateCtx({ sources, trackRecord: { sm: { settled: 12, accuracy: 58.3 } }, generatedAt: '2026-12-04T06:00:00Z' })
const withCtx = (ui) => render(<SlateContext.Provider value={ctx}>{ui}</SlateContext.Provider>)

function viewMatch(over = {}) {
  const s = normalizeSlate(slate('2026-12-04', [{ key: 'football', matches: [match(over)] }]))
  return enrichSlate(s, { todayISO: '2026-12-04', now: new Date(2026, 11, 4, 10, 0) })[0]
}

describe('ui primitives', () => {
  it('IconButton has an accessible name and tooltip', async () => {
    const onClick = vi.fn()
    render(<IconButton icon={RefreshCw} label="Refresh data" onClick={onClick} active />)
    const b = screen.getByRole('button', { name: 'Refresh data' })
    expect(b).toHaveAttribute('data-tip', 'Refresh data')
    expect(b).toHaveClass('is-active')
    await userEvent.click(b)
    expect(onClick).toHaveBeenCalled()
  })
  it('ExternalAnchor opens safely in a new tab, and renders nothing without a URL', () => {
    const { container } = render(<><ExternalAnchor href="https://x.test" label="Open X" /><ExternalAnchor href="#" label="none" /><ExternalAnchor href="https://y.test">Y site</ExternalAnchor></>)
    const a = screen.getByRole('link', { name: 'Open X' })
    expect(a).toHaveAttribute('target', '_blank')
    expect(a.getAttribute('rel')).toContain('noopener')
    expect(screen.getByRole('link', { name: /Y site/ })).not.toHaveAttribute('data-tip')
    expect(container.querySelectorAll('a')).toHaveLength(2)
  })
  it('Panel, states and figures render their content', async () => {
    const retry = vi.fn()
    render(<>
      <Panel title="T" meta="M" actions={<span>act</span>} id="p">body</Panel>
      <Panel>bare</Panel>
      <EmptyState title="Empty" action={<button type="button">Do</button>}>Why</EmptyState>
      <EmptyState title="Plain" />
      <ErrorState error={{ details: ['a', 'b'] }} onRetry={retry} />
      <ErrorState />
      <LoadingSkeleton rows={3} />
      <Figure label="L" value="1" note="n" tone="won" />
      <AccuracyText row={{ settled: 4, accuracy: 75 }} />
      <AccuracyText row={{ settled: 0 }} />
      <AccuracyText row={{ won: 30, lost: 20, settled: 50, accuracy: 60 }} />
    </>)
    expect(screen.getByText('n = 4 · small sample')).toBeInTheDocument() // no won/lost, so no interval and no dangling separator
    expect(screen.getByText('n = 50 · 95% CI 46–72%')).toBeInTheDocument() // 50 ≥ 20: not flagged
    expect(screen.getByRole('heading', { name: 'T' })).toBeInTheDocument()
    expect(screen.getAllByRole('alert')[0]).toHaveTextContent('(2 attempts)')
    await userEvent.click(screen.getByRole('button', { name: /Try again/ }))
    expect(retry).toHaveBeenCalled()
    expect(screen.getByRole('status', { name: 'Loading' }).children).toHaveLength(3)
    expect(screen.getByText('75%')).toBeInTheDocument()
    expect(screen.getByText('No settled sample')).toBeInTheDocument()
  })
})

describe('prediction badges', () => {
  it('SourceBadge names the source and its kind', () => {
    withCtx(<><SourceBadge id="sm" /><SourceBadge id="model" withName /><SourceBadge id="zz" /><SourceBadge /></>)
    expect(screen.getByTitle('SportsMole — Expert')).toHaveTextContent('SM')
    expect(screen.getByTitle('BetPredict Model — BetPredict Model')).toHaveTextContent('BetPredict Model')
    expect(screen.getByTitle('zz — Expert')).toHaveTextContent('ZZ')
    expect(screen.getByTitle('undefined — Expert')).toHaveTextContent('?')
  })
  it('KindTag and ResultBadge always pair icon with text', () => {
    render(<>
      <KindTag kind="market" /><KindTag kind="other" />
      <ResultBadge status="won" score="2-1" /><ResultBadge status="lost" /><ResultBadge status="void" />
      <ResultBadge status="upcoming" /><ResultBadge status="scheduled" /><ResultBadge status="weird" /><ResultBadge status="awaiting" compact />
      <GradeBadge grade="won" /><GradeBadge />
    </>)
    expect(screen.getByText('Bookmaker market')).toBeInTheDocument()
    expect(screen.getByText('other')).toBeInTheDocument()
    expect(screen.getByText('2-1')).toBeInTheDocument()
    expect(screen.getAllByText('Won')).toHaveLength(2)
    expect(screen.getAllByText('Awaiting result')).toHaveLength(2)
    expect(screen.getByText('Time TBC')).toBeInTheDocument()
  })
  it('ProbabilityBar labels its provenance and hides draws where they do not exist', () => {
    const { rerender } = render(<ProbabilityBar probs={{ home: 0.5, draw: 0.2, away: 0.3 }} source="market" draws home="A" away="B" />)
    expect(screen.getByRole('img')).toHaveAccessibleName('Market-implied: A 50%, Draw 20%, B 30%')
    expect(screen.getByText('Market-implied')).toBeInTheDocument()
    rerender(<ProbabilityBar probs={{ home: 0.6, draw: 0, away: 0.4 }} source="model" draws={false} home="A" away="B" compact />)
    expect(screen.getByRole('img')).toHaveAccessibleName('Model estimate: A 60%, B 40%')
    expect(screen.queryByText('Model estimate')).toBeNull()
    rerender(<ProbabilityBar probs={null} source="unavailable" />)
    // ALG-INT-03: no percentage is shown when neither a market nor a model exists
    expect(screen.getByText('Model unavailable')).toBeInTheDocument()
    expect(screen.getByText('Model unavailable').parentElement).toHaveTextContent('Model unavailable · no bookmaker prices')
    expect(screen.queryByText(/%/)).toBeNull()
  })
  it('OddsDisplay distinguishes missing, fair and bookmaker prices', () => {
    render(<><OddsDisplay odds={null} /><OddsDisplay odds={1.9} kind="model-fair" /><OddsDisplay odds={2.1} kind="bookmaker" /><OddsDisplay odds={3} kind="new" /></>)
    expect(screen.getByTitle('No odds published by this source')).toHaveTextContent('—')
    expect(screen.getByTitle('Model fair price')).toHaveTextContent('1.90 fair')
    expect(screen.getByTitle('Bookmaker average')).toHaveTextContent('2.10')
    expect(screen.getByTitle('Odds')).toHaveTextContent('3.00')
  })
  it('ConsensusIndicator covers none, split, agreement and disagreement flags', () => {
    const base = { counts: { home: 0, draw: 0, away: 0 }, n: 0 }
    const { rerender } = render(<ConsensusIndicator consensus={partial({ ...base, status: 'none' })} home="A" away="B" />)
    expect(screen.getByText('No external verdict')).toBeInTheDocument()
    rerender(<ConsensusIndicator consensus={partial({ status: 'split', counts: { home: 1, draw: 1, away: 1 }, n: 3 })} home="A" away="B" />)
    expect(screen.getByText(/Experts split 1–1–1/)).toBeInTheDocument()
    rerender(<ConsensusIndicator consensus={partial({ status: 'split', counts: { home: 1, draw: 0, away: 1 }, n: 2 })} home="A" away="B" />)
    expect(screen.getByText(/Experts split 1–1$/)).toBeInTheDocument()
    rerender(<ConsensusIndicator consensus={partial({ status: 'majority', outcome: 'away', counts: { home: 1, draw: 0, away: 2 }, n: 3, marketDisagrees: true, modelDisagrees: true })} home="A" away="B" />)
    expect(screen.getByText('2 of 3 experts:')).toBeInTheDocument() // P-4: it read "2/3"
    expect(screen.getByText('Market differs')).toBeInTheDocument()
    expect(screen.getByText('Model differs')).toBeInTheDocument()
    rerender(<ConsensusIndicator consensus={partial({ status: 'single', outcome: 'draw', counts: { home: 0, draw: 1, away: 0 }, n: 1 })} home="A" away="B" />)
    expect(screen.getByText(/Draw/)).toHaveTextContent('1 expert: Draw')
    rerender(<ConsensusIndicator consensus={partial({ status: 'single', outcome: 'home', counts: { home: 1, draw: 0, away: 0 }, n: 1 })} home="A" away="B" />)
    expect(screen.getByText(/A$/)).toBeInTheDocument()
  })
})

describe('comparison and breakdown', () => {
  it('SignalComparison separates experts, market and model', () => {
    const m = viewMatch({
      probsSource: 'market', probs: { home: 0.6, draw: 0.2, away: 0.2 },
      tips: [tip('sm', 'Match Result', 'Arsenal to win'), tip('sm', 'Match Result', 'Chelsea to win'), tip('oddsapi', 'Match Result', 'Arsenal to win'), tip('model', 'Match Result', 'Chelsea to win')],
    })
    render(<SignalComparison match={m} />)
    expect(screen.getByRole('row', { name: /Arsenal 1 of 1 100%/ })).toHaveClass('is-lead')
    expect(screen.getByText(/conflicting result tips/)).toBeInTheDocument()
    expect(screen.getByText(/Not an expert opinion/)).toBeInTheDocument()
    expect(screen.getByText('differs')).toBeInTheDocument()
  })
  it('SignalComparison handles missing signals', () => {
    render(<SignalComparison match={viewMatch({ tips: [tip('model', 'Total Goals', 'Over 2.5')], draws: false })} />)
    expect(screen.getByText('No expert gave a match-result verdict.')).toBeInTheDocument()
    expect(screen.getByText('No bookmaker prices for this match.')).toBeInTheDocument()
    expect(screen.getByText('The model does not cover this match.')).toBeInTheDocument()
  })
  it('PredictionBreakdown lists every tip grouped by provenance, with links, grades and track record', () => {
    const m = viewMatch({
      link: 'https://www.sportsmole.co.uk/football/x.html',
      tips: [tip('model', 'Match Result', 'Arsenal to win', { odds: 1.9, oddsKind: 'model-fair', confidence: 4 }), tip('sm', 'Match Result', 'Arsenal to win', { note: 'Strong home form' }), tip('oddsapi', 'Match Result', 'Arsenal to win', { odds: 1.8, oddsKind: 'bookmaker' }), tip('bettingexpert', 'X', 'y')],
      result: { status: 'won', score: '1-0', tip: { source: 'sm', market: 'Match Result', pick: 'Arsenal to win' }, tipResults: ['won', 'won', 'won', 'void'] },
    })
    withCtx(<PredictionBreakdown match={m} />)
    const rows = within(screen.getByRole('table', { name: /All predictions/ })).getAllByRole('row').slice(1)
    expect(rows.map((r) => /** @type {HTMLTableRowElement} */ (r).cells[0].textContent)).toEqual(['SportsMole', 'The Odds API', 'BetPredict Model', 'bettingexpert'])
    expect(rows[0]).toHaveTextContent('58% (n = 12 · small sample) all markets') // no per-market record in this context
    expect(rows[0]).toHaveTextContent('Strong home form')
    expect(within(rows[0]).getByRole('link')).toHaveAttribute('href', 'https://www.sportsmole.co.uk/football/x.html')
    expect(within(rows[1]).getByRole('link')).toHaveAttribute('href', 'https://the-odds-api.com')
    expect(within(rows[2]).queryByRole('link')).toBeNull()
    expect(rows[2]).toHaveTextContent('4/5')
    expect(screen.getByText(/Retrieved/)).toBeInTheDocument()
  })
  it('PredictionBreakdown shows EV for real prices only, with the market interval and verdict (Phase 3)', async () => {
    const m = viewMatch({
      probsSource: 'market', probs: { home: 0.5, draw: 0.25, away: 0.25 },
      market: { method: 'power', intervals: { home: [0.47, 0.53] }, best: { home: { price: 2.2, book: 'Book A' }, draw: { price: 3.7, book: 'Book B' } }, intervalBooks: 6 },
      tips: [tip('oddsapi', 'Match Result', 'Arsenal to win', { odds: 2.2, oddsKind: 'bookmaker' }), tip('model', 'Match Result', 'Arsenal to win', { odds: 1.9, oddsKind: 'model-fair' }), tip('sm', 'Correct Score', '2-0', { odds: 9, oddsKind: 'quoted' })],
    })
    withCtx(<PredictionBreakdown match={m} />)
    // The EV figures load with the first opened details (src/components/value.jsx).
    const value = await screen.findByRole('table', { name: /Best price value/ })
    await waitFor(() => expect(screen.getAllByText('+EV').length).toBeGreaterThan(0))
    const table = screen.getByRole('table', { name: /All predictions/ })
    const ev = within(table).getAllByRole('columnheader').findIndex((h) => h.textContent === 'EV')
    const rows = within(table).getAllByRole('row').slice(1)
    const byProvider = Object.fromEntries(rows.map((r) => [/** @type {HTMLTableRowElement} */ (r).cells[0].textContent, /** @type {HTMLTableRowElement} */ (r).cells[ev]]))
    expect(byProvider['The Odds API']).toHaveTextContent('+10.0%+EV')
    expect(byProvider['The Odds API']).toHaveTextContent('95% interval +3.4% to +16.6%')
    expect(byProvider['BetPredict Model'].textContent).toBe('—') // the model's own fair price is no bet
    expect(byProvider.SportsMole.textContent).toBe('—') // not a result pick
    // The market panel's best-price table: implied vs estimate, fair odds, EV.
    // Each outcome's name heads its own row of figures, so the table fits a phone (iteration 189).
    const [home, draw] = within(value).getAllByRole('rowgroup').slice(1)
    expect(within(home).getByRole('rowheader')).toHaveTextContent('Arsenal')
    expect(within(value).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Best price', 'Estimate (95%)', 'Fair odds', 'EV'])
    expect(home).toHaveTextContent('Book A')
    expect(home).toHaveTextContent('45.5% implied') // 1 / 2.2
    expect(home).toHaveTextContent('47.0–53.0%')
    expect(home).toHaveTextContent('+EV')
    expect(draw).toHaveTextContent('−7.5%No interval')
    expect(screen.getByText(/across 6 bookmakers/)).toBeInTheDocument()
  })
  it('PredictionBreakdown tolerates an unparseable link', () => {
    withCtx(<PredictionBreakdown match={viewMatch({ link: 'not a url', tips: [tip('sm', 'Match Result', 'Arsenal to win')] })} />)
    expect(screen.getByRole('link', { name: /Sports/ })).toHaveAttribute('href', 'https://www.sportsmole.co.uk')
  })
})

describe('MatchRow', () => {
  it('marks a +EV price on the row, with what it is in words (Phase 3)', () => {
    const value = partial({ outcome: 'home', odds: 2.3, book: 'Book A', ev: 0.15, verdict: 'positive' })
    const { rerender } = withCtx(<MatchRow match={{ ...viewMatch({ tips: [tip('sm', 'Match Result', 'Arsenal to win')] }), value }} />)
    const row = screen.getByRole('article', { name: 'Arsenal vs Chelsea' })
    expect(within(row).getByText(/^\+EV: Arsenal \(home win\) at 2\.30 with Book A, \+15\.0% per unit staked/)).toBeInTheDocument()
    rerender(<SlateContext.Provider value={ctx}><MatchRow match={{ ...viewMatch({ tips: [tip('sm', 'Match Result', 'Arsenal to win')] }), value: null }} /></SlateContext.Provider>)
    expect(within(screen.getByRole('article', { name: 'Arsenal vs Chelsea' })).queryByText(/\+EV/)).toBeNull()
  })
  it('shows the essentials and expands into the breakdown', async () => {
    const m = viewMatch({ tips: [tip('sm', 'Match Result', 'Arsenal to win'), tip('model', 'Match Result', 'Arsenal to win', { odds: 1.9, oddsKind: 'model-fair' })] })
    withCtx(<MatchRow match={m} />)
    const row = screen.getByRole('article', { name: 'Arsenal vs Chelsea' })
    expect(row).toHaveTextContent('15:00')
    expect(row).toHaveTextContent('Upcoming')
    expect(row).toHaveTextContent('Arsenal to win')
    expect(screen.getByRole('link', { name: 'Open on bettingexpert' })).toBeInTheDocument()
    const toggle = screen.getByRole('button', { name: /: show all 2 predictions$/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(toggle)
    expect(screen.getByRole('button', { name: /: hide details$/ })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('table', { name: /All predictions/ })).toBeInTheDocument()
  })
  it('shows settled results with the graded marker and handles matches without tips', () => {
    const settled = viewMatch({ result: { status: 'lost', score: '0-2', tip: { source: 'model', market: 'Match Result', pick: 'Arsenal to win' } } })
    const empty = { ...viewMatch(), tips: [], headline: undefined, sources: [] }
    withCtx(<MatchList matches={[settled, { ...empty, id: 'z', league: 'Cup' }]} showSport />)
    expect(screen.getByText('0-2')).toBeInTheDocument()
    expect(screen.getByText(/· graded/)).toBeInTheDocument()
    expect(screen.getByText('No prediction')).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
  })
  it('shows the league when not listing sports', () => {
    withCtx(<MatchRow match={{ ...viewMatch(), league: 'Premier League' }} defaultOpen />)
    expect(screen.getByText('Premier League')).toBeInTheDocument()
  })
})

describe('filters and navigation', () => {
  const dates = [
    { date: '2026-12-04', total: 10, settled: 0, won: 0, lost: 0 },
    { date: '2026-12-03', total: 9, settled: 5, won: 3, lost: 2 },
    { date: '2026-12-02', total: 8, settled: 0, won: 0, lost: 0 },
  ]
  it('DateNavigator moves through retained days', async () => {
    const onChange = vi.fn()
    const { rerender } = render(<DateNavigator dates={dates} value="2026-12-03" onChange={onChange} />)
    expect(screen.getByRole('button', { name: /Thu 3 Dec, 3 won 2 lost/ })).toHaveAttribute('aria-current', 'date')
    await userEvent.click(screen.getByRole('button', { name: 'Previous day' }))
    expect(onChange).toHaveBeenLastCalledWith('2026-12-02')
    await userEvent.click(screen.getByRole('button', { name: 'Next day' }))
    expect(onChange).toHaveBeenLastCalledWith('2026-12-04')
    await userEvent.click(screen.getByText('Fri 4 Dec'))
    expect(onChange).toHaveBeenLastCalledWith('2026-12-04')
    rerender(<DateNavigator dates={dates} value="2026-12-04" onChange={onChange} />)
    expect(screen.getByRole('button', { name: 'Next day' })).toBeDisabled()
    rerender(<DateNavigator dates={dates} value="1999-01-01" onChange={onChange} />)
    expect(screen.getByRole('button', { name: 'Previous day' })).toBeDisabled()
    rerender(<DateNavigator dates={[]} value="x" onChange={onChange} />)
    expect(screen.queryByRole('navigation')).toBeNull()
  })
  it('SportSelector shows counts per sport and selects', async () => {
    const onChange = vi.fn()
    render(<SportSelector counts={{ football: 3, tennis: 2 }} value="tennis" onChange={onChange} />)
    expect(screen.getByRole('tab', { name: /All sports 5/ })).toHaveAttribute('aria-selected', 'false')
    expect(screen.getByRole('tab', { name: /Tennis 2/ })).toHaveAttribute('aria-selected', 'true')
    await userEvent.click(screen.getByRole('tab', { name: /Football/ }))
    expect(onChange).toHaveBeenCalledWith('football')
    await userEvent.click(screen.getByRole('tab', { name: /All sports/ }))
    expect(onChange).toHaveBeenCalledWith('all')
  })
  it('SearchBar types and clears', async () => {
    const onChange = vi.fn()
    const { rerender } = render(<SearchBar value="" onChange={onChange} />)
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ars' } })
    expect(onChange).toHaveBeenCalledWith('ars')
    rerender(<SearchBar value="ars" onChange={onChange} />)
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(onChange).toHaveBeenLastCalledWith('')
  })
  it('FilterPanel changes each filter and resets', async () => {
    const onChange = vi.fn()
    const onReset = vi.fn()
    const facets = { markets: ['Match Result'], sources: ['sm', 'xx'] }
    const { rerender } = render(<FilterPanel filters={FILTER_DEFAULTS} facets={facets} sourceNames={sources} onChange={onChange} onReset={onReset} />)
    expect(screen.queryByRole('button', { name: /Reset filters/ })).toBeNull()
    const pick = (label, value) => fireEvent.change(screen.getByRole('combobox', { name: label }), { target: { value } })
    pick('Match status', 'won')
    pick('Prediction source', 'sm')
    pick('Prediction type', 'expert')
    pick('Market', 'Match Result')
    pick('Top pick outcome', 'away')
    pick('Source agreement', 'disagree')
    pick('Odds availability', 'with')
    expect(onChange.mock.calls.map((c) => c[0])).toEqual([
      { status: 'won' }, { source: 'sm' }, { type: 'expert' }, { market: 'Match Result' }, { outcome: 'away' }, { agreement: 'disagree' }, { odds: 'with' },
    ])
    expect(screen.getByRole('option', { name: 'xx' })).toBeInTheDocument()
    rerender(<FilterPanel filters={{ ...FILTER_DEFAULTS, status: 'won' }} facets={facets} sourceNames={sources} onChange={onChange} onReset={onReset} />)
    // P-6: "More filters" counts only what it hides; match status is always shown.
    expect(screen.getByRole('button', { name: 'More filters' })).toHaveAttribute('aria-expanded', 'false')
    rerender(<FilterPanel filters={{ ...FILTER_DEFAULTS, status: 'won', odds: 'with', type: 'expert' }} facets={facets} sourceNames={sources} onChange={onChange} onReset={onReset} />)
    expect(screen.getByRole('button', { name: /^More filters\s*2 active$/ })).toBeInTheDocument()
    const toggle = screen.getByRole('button', { name: /^Filters/ })
    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: /^Fewer filters/ })).toHaveAttribute('aria-expanded', 'true')
    await userEvent.click(screen.getByRole('button', { name: /Reset filters/ }))
    expect(onReset).toHaveBeenCalled()
  })
})

describe('charts', () => {
  it('AccuracyBars shows hit rate, record, voids and small-sample warnings', () => {
    render(<AccuracyBars caption="c" rows={[
      { key: 'a', label: 'Alpha', won: 3, lost: 1, void: 1, settled: 4, accuracy: 75 },
      { key: 'b', label: 'Beta', won: 30, lost: 10, void: 0, settled: 40, accuracy: 75 },
      { key: 'c', label: 'Gamma', won: 0, lost: 0, void: 2, settled: 0, accuracy: null },
    ]} />)
    expect(screen.getAllByRole('row')).toHaveLength(3)
    expect(screen.getByRole('row', { name: /Alpha/ })).toHaveTextContent('small n')
    expect(screen.getByRole('row', { name: /Alpha/ })).toHaveTextContent('1 void')
    expect(screen.getByRole('row', { name: /Beta/ })).not.toHaveTextContent('small n')
    // 95 % Wilson intervals: 3 of 4 → 30–95 %; 30 of 40 → 60–86 %
    expect(screen.getByRole('row', { name: /Alpha/ })).toHaveTextContent('30–95%')
    expect(screen.getByRole('row', { name: /Beta/ })).toHaveTextContent('60–86%')
    expect(screen.getByRole('row', { name: /Beta/ }).title).toMatch(/95% interval 60–86%/)
  })
  it('AccuracyBars says what the odds of the priced picks implied (iteration 90)', () => {
    render(<AccuracyBars caption="c" rows={[
      { key: 'sm', label: 'SportsMole', won: 30, lost: 20, void: 0, settled: 50, accuracy: 60, priced: { n: 40, won: 25, implied: 26 } },
      { key: 'sa', label: 'Statarea', won: 30, lost: 21, void: 0, settled: 51, accuracy: 58.8 },
    ]} />)
    expect(screen.getByRole('row', { name: /SportsMole/ })).toHaveTextContent('Priced picks: 25 of 40 won, odds implied 65%')
    expect(screen.getByRole('row', { name: /Statarea/ })).not.toHaveTextContent('Priced picks')
    expect(screen.getByRole('row', { name: /Statarea/ })).toHaveTextContent('59%')
  })

  it('AccuracyBars writes counts of a thousand and over with separators, like the rest of the page', () => {
    // Live 2026-12-14, Performance, individual predictions: "n = 1,650 graded" over a row "n = 1650 · 717–933".
    render(<AccuracyBars caption="c" rows={[{ key: 'f', label: 'Football', won: 1717, lost: 1933, void: 1058, settled: 3650, accuracy: 47 }]} />)
    const row = screen.getByRole('row', { name: /Football/ })
    expect(row).toHaveTextContent('n = 3,650 · 1,717–1,933 · 1,058 void')
    expect(row.title).toMatch(/^Football: 1,717 won, 1,933 lost, 1,058 void/)
  })

  it('AccuracyBars prefers the server interval and draws it as a whisker on the bar', () => {
    const { container } = render(<AccuracyBars caption="c" rows={[
      { key: 'a', label: 'Alpha', won: 3, lost: 1, void: 0, settled: 4, accuracy: 75, ci: [0.1, 0.9] },
    ]} />)
    expect(screen.getByRole('row', { name: /Alpha/ })).toHaveTextContent('10–90%')
    const w = /** @type {HTMLElement} */ (container.querySelector('.accbars-ci'))
    expect(w.style.left).toBe('10%')
    expect(w.style.width).toBe('80%')
  })
  it('AccuracyBars empty state', () => {
    render(<AccuracyBars rows={[]} caption="c" />)
    expect(screen.getByText(/No settled predictions/)).toBeInTheDocument()
  })
  it('DailyRecordChart shows a hover readout and a table view', () => {
    const daily = [
      { date: '2026-12-01', won: 2, lost: 1, void: 1, pending: 0 },
      { date: '2026-12-02', won: 0, lost: 0 },
      { date: '2026-12-03', won: 0, lost: 3, void: 0, pending: 2 },
    ]
    const { container } = render(<DailyRecordChart daily={daily} />)
    expect(screen.getByRole('img', { name: 'Won and lost matches per day' })).toBeInTheDocument()
    fireEvent.mouseEnter(screen.getByLabelText('1 Dec: 2 won, 1 lost'))
    expect(screen.getByRole('status')).toHaveTextContent('1 Dec 2 won · 1 lost · 1 void · 67%')
    fireEvent.focus(screen.getByLabelText('2 Dec: 0 won, 0 lost'))
    expect(screen.getByRole('status')).toHaveTextContent('2 Dec 0 won · 0 lost')
    fireEvent.mouseLeave(container.querySelector('svg'))
    expect(screen.queryByRole('status')).toBeNull()
    expect(within(container.querySelector('details')).getAllByRole('row')).toHaveLength(4)
  })
  it('DailyRecordChart empty state', () => {
    render(<DailyRecordChart daily={[{ date: 'x', won: 0, lost: 0 }]} />)
    expect(screen.getByText(/No graded matches/)).toBeInTheDocument()
  })
  it('RollingLine draws a broken line with a crosshair readout', () => {
    const points = [
      { date: '2026-12-01', accuracy: 50, settled: 4 },
      { date: '2026-12-02', accuracy: null, settled: 0 },
      { date: '2026-12-03', accuracy: 60, settled: 5 },
      { date: '2026-12-04', accuracy: 70, settled: 10 },
    ]
    const { container } = render(<RollingLine points={points} window={7} />)
    const svg = screen.getByRole('img', { name: '7-day rolling hit rate' })
    expect(container.querySelector('path').getAttribute('d').match(/M/g)).toHaveLength(2)
    svg.getBoundingClientRect = () => partial({ left: 0, width: 640 })
    fireEvent.mouseMove(svg, { clientX: 632 })
    expect(screen.getByRole('status')).toHaveTextContent('4 Dec 70% over 10 settled')
    fireEvent.mouseMove(svg, { clientX: 230 })
    expect(screen.getByRole('status')).toHaveTextContent('No settled matches')
    fireEvent.mouseLeave(svg)
    expect(screen.queryByRole('status')).toBeNull()
    expect(within(container.querySelector('details')).getAllByRole('row')).toHaveLength(5)
  })
  it('RollingLine needs two points', () => {
    render(<RollingLine points={[partial({ date: 'x', accuracy: 50 })]} window={7} />)
    expect(screen.getByText(/At least two days/)).toBeInTheDocument()
  })
})

describe('ProviderStatus (B10 statuses)', () => {
  // Live 2026-12-13: the model's ingest status is "unavailable" (no validated model yet), which
  // had no label and showed "Not reported", as if the run had failed to report it.
  it('labels disabled, not configured and degraded sources, and older slates', async () => {
    const { ProviderStatus } = await import('../../src/pages/Sources.jsx')
    const { render: r, screen: sc } = await import('@testing-library/react')
    const cases = [['disabled', 'Disabled'], ['not_configured', 'Not configured'], ['degraded', 'No items: page may have changed'], ['skipped', 'Not configured'], ['unavailable', 'Switched off for now'], ['unrecorded', 'Run not recorded'], ['mystery', 'Not reported']]
    for (const [status, label] of cases) {
      const { container, unmount } = r(<ProviderStatus status={status} />)
      expect(sc.getByText(label)).toBeInTheDocument()
      expect(container.firstChild).toHaveClass(`pstatus--${status === 'mystery' ? 'unreported' : status}`)
      unmount()
    }
  })
})

describe('Data sources: the model row (iteration 181)', () => {
  it('says that the model is held back, and why, not that it failed', () => {
    const [model] = providerRows({ ingest: { providers: { model: { status: 'unavailable', at: '2026-12-28T16:00:00Z', note: MODEL_UNAVAILABLE_REASON } } } }, []).filter((p) => p.id === 'model')
    expect(model).toMatchObject({ status: 'unavailable', supplies: "BetPredict's own chances, worked out from past results", items: 0 })
    expect(model?.note).toBe("Still being tested. It gives chances only for leagues where tests show it beats bookmakers' prices, and none has passed yet.")
  })
})

describe('TRK-02 every percentage has its sample size', () => {
  it('accuracy bars: n beside each rate; under 20 flagged, 20 and over not', async () => {
    const { AccuracyBars } = await import('../../src/components/AccuracyBars.jsx')
    const { nText } = await import('../../src/lib/analytics.js')
    render(<AccuracyBars caption="c" rows={[{ key: 'a', label: 'A', won: 15, lost: 10, void: 1, settled: 25, accuracy: 60 }, { key: 'b', label: 'B', won: 3, lost: 2, void: 0, settled: 5, accuracy: 60 }]} />)
    const [a, b] = screen.getAllByRole('row').slice(1)
    expect(a).toHaveTextContent('n = 25 · 15–10')
    expect(within(a).queryByText('small n')).toBeNull()
    expect(b).toHaveTextContent('n = 5 · 3–2')
    expect(within(b).getByText('small n')).toBeInTheDocument()
    expect([nText(19), nText(20), nText(0), nText(undefined)]).toEqual(['n = 19 · small sample', 'n = 20', 'n = 0', 'n = 0'])
  })
})

describe('a match without a source link (B17 finding)', () => {
  it('renders, open and closed, with no external link', () => {
    withCtx(<MatchRow match={{ ...viewMatch(), link: null }} defaultOpen />)
    expect(screen.getAllByText('Arsenal', { exact: false }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('link', { name: /^Open on / })).toBeNull()
  })
})

// I-13: an empty state's title is a heading at the right level, so screen-reader users can jump
// to it: under a page's h1 it is an h2; inside a titled panel (h2) it is an h3.
describe('IMP-13 empty-state titles are headings', () => {
  it('IMP-13-1 is an h2 on its own and an h3 inside a titled panel; an untitled panel does not shift it', () => {
    const { unmount } = render(<EmptyState title="Nothing here">Body</EmptyState>)
    expect(screen.getByRole('heading', { level: 2, name: 'Nothing here' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Body')
    unmount()
    const r = render(<Panel title="Box" id="box"><EmptyState title="Empty box" /></Panel>)
    expect(screen.getByRole('heading', { level: 3, name: 'Empty box' })).toBeInTheDocument()
    r.unmount()
    render(<Panel><EmptyState title="Bare" /></Panel>)
    expect(screen.getByRole('heading', { level: 2, name: 'Bare' })).toBeInTheDocument()
  })
})

// 2026-12-13: every tip row showed its source's all-markets rate: 39 % for a SoccerVital correct
// score and for its match-result pick, which hit 59 % on match-result picks.
describe('PredictionBreakdown track record per market', () => {
  it('shows the source\'s record on the tip\'s market, and the all-markets one labelled when it has none', () => {
    const m = viewMatch({ tips: [tip('sm', 'Match Result', 'Arsenal to win'), tip('sm', 'Correct Score', '2-1'), tip('sm', 'Over 4.5 cards', 'Yes')] })
    render(
      <SlateContext.Provider value={{ ...ctx, trackRecord: { sm: { settled: 200, accuracy: 39 } }, trackRecordByMarket: { sm: { 'Match Result': { settled: 106, accuracy: 59.4 }, 'Correct Score': { settled: 90, accuracy: 7.8 } } } }}>
        <PredictionBreakdown match={m} />
      </SlateContext.Provider>,
    )
    const rows = within(screen.getByRole('table', { name: /All predictions/ })).getAllByRole('row').slice(1)
    const byPick = Object.fromEntries(rows.map((r) => [/** @type {HTMLTableRowElement} */ (r).cells[3].textContent.split('High')[0], r]))
    expect(byPick['Arsenal to win']).toHaveTextContent('59.4% (n = 106)')
    expect(byPick['Arsenal to win']).not.toHaveTextContent('all markets')
    expect(byPick['2-1']).toHaveTextContent('8% (n = 90)')
    expect(byPick.Yes).toHaveTextContent('39% (n = 200) all markets')
  })
})

describe('PredictionBreakdown while the statistics load', () => {
  it('says the track record is loading, not that there is no sample', () => {
    const m = viewMatch({ tips: [tip('sm', 'Match Result', 'Arsenal to win')] })
    const { rerender } = render(<SlateContext.Provider value={{ ...ctx, trackRecord: {}, statsLoading: true }}><PredictionBreakdown match={m} /></SlateContext.Provider>)
    const row = () => within(screen.getByRole('table', { name: /All predictions/ })).getAllByRole('row')[1]
    expect(row()).toHaveTextContent('Loading…')
    expect(row()).not.toHaveTextContent('No sample')
    rerender(<SlateContext.Provider value={{ ...ctx, trackRecord: {}, statsLoading: false }}><PredictionBreakdown match={m} /></SlateContext.Provider>)
    expect(row()).toHaveTextContent('No sample')
  })
})

// 2026-12-13: a match's details used h4 (signals) and h3 (statistics) under the page's h1.
describe('match detail heading levels', () => {
  it('follow the section the match list is in', async () => {
    const { Panel } = await import('../../src/components/ui.jsx')
    const m = viewMatch({ tips: [tip('sm', 'Match Result', 'Arsenal to win')] })
    const { unmount } = withCtx(<SignalComparison match={m} />)
    expect(screen.getByRole('heading', { level: 2, name: /Expert consensus/ })).toBeInTheDocument()
    unmount()
    withCtx(<Panel title="Matches" id="p"><SignalComparison match={m} /></Panel>)
    expect(screen.getByRole('heading', { level: 3, name: /Expert consensus/ })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 4 })).toBeNull()
  })
})

describe('a filter select shows a value its options lack (live 2026-12-14)', async () => {
  const { Select } = await import('../../src/components/filters.jsx')
  it('adds the value as an option, selected, instead of reading "Any market"', () => {
    render(<Select label="Market" value="Over 2.5 goals" options={[['all', 'Any market'], ['Total Goals', 'Total Goals']]} onChange={vi.fn()} />)
    const select = screen.getByRole('combobox', { name: 'Market' })
    expect(select).toHaveValue('Over 2.5 goals')
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Any market', 'Total Goals', 'Over 2.5 goals'])
  })
})
