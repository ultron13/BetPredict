// M-13: where the model's probabilities come from, on the match panel and the Sources page.
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { SignalComparison, modelProbs } from '../../src/components/MatchDetails.jsx'
import { ModelProvenance } from '../../src/components/value.jsx'
import { ModelDataSources } from '../../src/pages/Sources.jsx'
import { enrichSlate } from '../../src/lib/matches.js'
import { normalizeSlate, buildConsensus } from '../../shared/predictions.mjs'
import { slate, match, tip } from '../fixtures.mjs'

const info = { model: 'dixon-coles', div: 'E0', fitDate: '2026-12-07', xi: 0.002, lambda: 1.8, mu: 0.9, skill: 0.012, testSeason: 2025, n: 380, source: 'Results and closing odds: football-data.co.uk' }
const forecasts = { model: { probs: [0.55, 0.25, 0.2], createdAt: '2026-12-04T06:00:00Z' } }

function viewMatch(over = {}) {
  const s = normalizeSlate(slate('2026-12-04', [{ key: 'football', matches: [match(over)] }]))
  return enrichSlate(s, { todayISO: '2026-12-04', now: new Date(2026, 11, 4, 10, 0) })[0]
}

describe('model provenance (M13-1)', () => {
  it('the model panel shows the model forecast, its fit, its backtest and the data credit', async () => {
    const m = viewMatch({ probsSource: 'model', probs: { home: 0.55, draw: 0.25, away: 0.2 }, modelInfo: info, forecasts, tips: [] })
    render(<SignalComparison match={m} />)
    expect(screen.getByText(/Backs/)).toHaveTextContent(`Backs ${m.home}`)
    expect(screen.getByRole('img', { name: /Model estimate: .*55%/ })).toBeInTheDocument()
    const note = await screen.findByText(/Dixon–Coles model fitted to Premier League results/)
    expect(note).toHaveTextContent(/beat the closing market in a 2025\/26 backtest \(380 matches\): the error of its chances, measured by log-loss, was 1\.2% smaller/)
    expect(screen.getByRole('link', { name: 'football-data.co.uk' })).toHaveAttribute('href', 'https://www.football-data.co.uk')
  })

  it('with a market price leading, the model panel still shows the model\'s own numbers', () => {
    const m = viewMatch({ probsSource: 'market', probs: { home: 0.4, draw: 0.3, away: 0.3 }, modelInfo: info, forecasts, tips: [tip('sm', 'Match Result', `${match().away} to win`)] })
    expect(modelProbs(m)).toEqual({ home: 0.55, draw: 0.25, away: 0.2 })
    render(<SignalComparison match={m} />)
    expect(screen.getByRole('img', { name: /Model estimate: .*55%/ })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Market-implied: .*40%/ })).toBeInTheDocument()
    expect(screen.getByText('differs')).toBeInTheDocument() // model backs home, the expert the away side
  })

  it('a stored model forecast without modelInfo (an old slate) is not shown as the model', () => {
    const m = viewMatch({ probsSource: 'unavailable', probs: null, forecasts, tips: [] })
    expect(buildConsensus(m).model).toBeNull()
    expect(modelProbs(m)).toBeNull()
    render(<SignalComparison match={m} />)
    expect(screen.getByText('The model does not cover this match.')).toBeInTheDocument()
  })

  it('leaves out the backtest sentence when its numbers are missing; two-way forecasts map to home/away', () => {
    render(<ModelProvenance info={{ div: 'XX', fitDate: '2026-12-07' }} />)
    expect(screen.getByText(/fitted to XX results/)).not.toHaveTextContent(/backtest/)
    expect(modelProbs({ modelInfo: info, forecasts: { model: { probs: [0.7, 0.3] } } })).toEqual({ home: 0.7, draw: 0, away: 0.3 })
  })
})

describe('blend provenance (M31-4)', () => {
  it('says when the model forecast is the 50/50 blend with the market, and that the blend beat it', () => {
    render(<ModelProvenance info={{ ...info, blend: 0.5, skill: 0.011 }} />)
    const note = screen.getByText(/A 50\/50 blend of the market and a Dixon–Coles model fitted to Premier League results/)
    expect(note).toHaveTextContent(/The blend beat the closing market in a 2025\/26 backtest \(380 matches\): the error of its chances, measured by log-loss, was 1\.1% smaller/)
  })
})

describe('Sources page credit (M13-2)', () => {
  it('credits football-data.co.uk and says only derived statistics are shown', () => {
    render(<ModelDataSources />)
    expect(screen.getByRole('link', { name: /football-data\.co\.uk/ })).toHaveAttribute('href', 'https://www.football-data.co.uk')
    expect(screen.getByText(/only statistics derived from them/)).toBeInTheDocument()
  })
})
