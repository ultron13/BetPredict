import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ProbabilityScores, verdict } from '../../src/components/scores.jsx'

const s = (n, ll) => ({ n, logLoss: ll, rps: 0.2, brier: 0.6 })

describe('ProbabilityScores', () => {
  it('has an empty state, not zeros, before anything is scored', () => {
    render(<ProbabilityScores scores={{ market: s(0, null), model: s(0, null), paired: null, excluded: {} }} />)
    expect(screen.getByText('No scored forecasts yet')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
  })
  it('handles older stats without a scores block', () => {
    render(<ProbabilityScores scores={undefined} />)
    expect(screen.getByText('No scored forecasts yet')).toBeInTheDocument()
  })
  it('lists each forecaster with n and three scores, flags small samples and says what was left out', () => {
    render(<ProbabilityScores scores={{
      market: s(30, 0.95), model: s(12, 1.0123),
      paired: { n: 12, model: s(12, 1.0123), market: s(12, 0.95), skill: { logLoss: -0.0656 }, dm: { stat: 1.2, p: 0.25, n: 12 } },
      excluded: { inPlay: 2, unscorable: 1, unverifiedTiming: 3 },
    }} />)
    expect(screen.getByRole('row', { name: /^Market/ })).toHaveTextContent('300.9500.2000.600')
    expect(screen.getByRole('row', { name: /^BetPredict Model/ })).toHaveTextContent('12 · small1.012')
    expect(screen.getByText(/−6.6%/)).toHaveTextContent('no evidence of a real difference')
    expect(screen.getByText(/Left out: 2 forecasts made after the start, 1 without a usable result/)).toBeInTheDocument()
    expect(screen.getByText(/3 scored forecasts have no recorded start time/)).toBeInTheDocument()
  })
})

describe('verdict', () => {
  const paired = (stat, p, n = 40, skill = 0.05) => ({ n, skill: { logLoss: skill }, dm: { stat, p, n } })
  it('calls a difference only when Diebold–Mariano is significant, in the right direction', () => {
    expect(verdict(paired(-3, 0.004))).toMatch(/\+5.0%.*p = 0.004\): the model is better/)
    expect(verdict(paired(3, 0.0001, 40, -0.05))).toMatch(/−5.0%.*p = < 0.001\): the model is worse/)
    expect(verdict(paired(0.5, 0.6))).toMatch(/no evidence of a real difference/)
  })
  it('is explicit when there is nothing to compare or too little to test', () => {
    expect(verdict(null)).toMatch(/cannot be compared/)
    expect(verdict({ n: 1, skill: { logLoss: 0.1 }, dm: null })).toMatch(/On the 1 match both forecast.*Too few matches/)
  })
})
