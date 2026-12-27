// M-35: probabilities as "x in 10" (TEST.md M35-1..2).
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { frequencyCounts, FrequencyGrid, SignalComparison } from '../../src/components/MatchDetails.jsx'
import { enrichSlate } from '../../src/lib/matches.js'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { slate, match } from '../fixtures.mjs'

describe('frequencyCounts (M35-1)', () => {
  it.each([
    [[0.58, 0.24, 0.18], [6, 2, 2]],
    [[0.45, 0.30, 0.25], [5, 3, 2]], // 4.5, 3, 2.5: remainders tie, the earlier outcome gets it
    [[0.34, 0.33, 0.33], [4, 3, 3]],
    [[0.96, 0.03, 0.01], [10, 0, 0]],
    [[0.7, 0.3], [7, 3]],
    [[0.5, 0.2, 0.2], [6, 2, 2]], // not summing to 1: scaled first (0.556, 0.222, 0.222)
    [[0, 0, 0], [0, 0, 0]],
  ])('%j → %j', (p, want) => {
    const got = frequencyCounts(p)
    expect(got).toEqual(want)
    if (p.some((x) => x > 0)) expect(got.reduce((a, b) => a + b, 0)).toBe(10)
  })
  it('works for other totals', () => {
    expect(frequencyCounts([0.58, 0.24, 0.18], 20)).toEqual([12, 5, 3])
  })
})

describe('FrequencyGrid (M35-2)', () => {
  it('draws ten marks coloured by outcome and says the counts in words', () => {
    const { container } = render(<FrequencyGrid probs={{ home: 0.58, draw: 0.24, away: 0.18 }} draws home="Arsenal" away="Chelsea" />)
    expect(screen.getByText('Out of 10 matches like this: Arsenal win 6, draw 2, Chelsea win 2.')).toBeInTheDocument()
    expect(container.querySelectorAll('.freq-mark')).toHaveLength(10)
    expect(container.querySelectorAll('.freq-mark--home')).toHaveLength(6)
    expect(container.querySelector('.freq-marks')).toHaveAttribute('aria-hidden', 'true') // the sentence carries it
  })
  it('says "under 1" for an outcome too small to get a mark; two-way sports have no draw; nothing without probabilities', () => {
    const { rerender, container } = render(<FrequencyGrid probs={{ home: 0.96, draw: 0.03, away: 0.01 }} draws home="A" away="B" />)
    expect(screen.getByText('Out of 10 matches like this: A win 10, draw under 1, B win under 1.')).toBeInTheDocument()
    rerender(<FrequencyGrid probs={{ home: 0.62, away: 0.38 }} draws={false} home="Celtics" away="Knicks" />)
    expect(screen.getByText('Out of 10 matches like this: Celtics win 6, Knicks win 4.')).toBeInTheDocument()
    rerender(<FrequencyGrid probs={null} draws home="A" away="B" />)
    expect(container.querySelector('.freq')).toBeNull()
  })
  it('appears under the market bar in the match comparison', () => {
    const s = normalizeSlate(slate('2026-12-04', [{ key: 'football', matches: [match({ probsSource: 'market', probs: { home: 0.58, draw: 0.24, away: 0.18 }, tips: [] })] }]))
    const m = enrichSlate(s, { todayISO: '2026-12-04', now: new Date(2026, 11, 4, 10, 0) })[0]
    render(<SignalComparison match={m} />)
    expect(screen.getByText(`Out of 10 matches like this: ${m.home} win 6, draw 2, ${m.away} win 2.`)).toBeInTheDocument()
  })
})
