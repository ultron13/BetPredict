// Iteration 188: the first and last market price of an opened match.
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, within, act } from '@testing-library/react'
import { PredictionBreakdown, SignalComparison } from '../../src/components/MatchDetails.jsx'
import { SlateContext } from '../../src/components/predictions.jsx'
import { setOddsFormat } from '../../src/hooks/useOddsFormat.js'
import { enrichSlate } from '../../src/lib/matches.js'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { slate, match } from '../fixtures.mjs'
import { slateCtx } from './contexts.js'

const KICK = '2026-12-05T15:00:00.000Z'
const base = {
  kickoffUtc: KICK, tips: [], probsSource: 'market', probs: { home: 0.5, draw: 0.3, away: 0.2 },
  forecasts: { market: { probs: [0.4, 0.35, 0.25], snapshotAt: '2026-12-04T09:00:00.000Z', commenceAt: KICK } },
  closing: { probs: { home: 0.5, draw: 0.3, away: 0.2 }, snapshotAt: '2026-12-05T14:00:00.000Z', commenceAt: KICK },
}
/** The match as the page gets it. */
const view = (over = {}) => enrichSlate(normalizeSlate(slate('2026-12-05', [{ key: 'football', name: 'Football', matches: [match({ ...base, ...over })] }])))[0]
const table = (/** @type {string} */ which) => screen.getByRole('table', { name: `${which} market chance for Arsenal vs Chelsea` })

describe('opening and closing price', () => {
  afterEach(() => act(() => setOddsFormat('decimal')))

  it('shows chance and fair price at both readings, in the chosen odds format', () => {
    render(<SignalComparison match={view()} started />)
    const t = table('First and closing')
    expect(within(t).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Outcome', expect.stringMatching(/^First seen4 Dec/), expect.stringMatching(/^Closing5 Dec/)])
    expect(within(t).getByRole('row', { name: /^Arsenal/ })).toHaveTextContent('40.0%2.5050.0%2.00')
    expect(within(t).getByRole('row', { name: /^Draw/ })).toHaveTextContent('35.0%2.8630.0%3.33')
    act(() => setOddsFormat('american'))
    expect(within(t).getByRole('row', { name: /^Arsenal/ })).toHaveTextContent('+150')
  })

  it('calls the last price closing only once the match has started', () => {
    const soon = new Date(Date.now() + 3_600_000).toISOString()
    const { rerender } = render(<SlateContext.Provider value={slateCtx({})}><PredictionBreakdown match={view({ kickoffUtc: soon })} /></SlateContext.Provider>)
    expect(table('First and latest')).toBeInTheDocument()
    expect(screen.queryByText(/Closing is the last price/)).toBeNull()
    rerender(<SlateContext.Provider value={slateCtx({})}><PredictionBreakdown key="b" match={view({ kickoffUtc: '2020-01-01T15:00:00.000Z' })} /></SlateContext.Provider>)
    expect(table('First and closing')).toBeInTheDocument()
  })

  it('says so when there was one reading, and shows nothing without any', () => {
    const { rerender } = render(<SignalComparison match={view({ closing: null })} />)
    expect(screen.getByText(/^Prices first seen 4 Dec.*No later price seen yet\.$/)).toBeInTheDocument()
    rerender(<SignalComparison match={view({ closing: null })} started />)
    expect(screen.getByText(/We saw no later price before kick-off\.$/)).toBeInTheDocument()
    rerender(<SignalComparison match={view({ closing: null, forecasts: null })} />)
    expect(screen.queryByText(/first seen/i)).toBeNull()
  })

  it('keeps the record when the bookmakers have taken their prices down', () => {
    render(<SignalComparison match={view({ probs: null, probsSource: null })} started />)
    expect(screen.getByText('No current bookmaker prices for this match.')).toBeInTheDocument()
    expect(table('First and closing')).toBeInTheDocument()
  })
})
