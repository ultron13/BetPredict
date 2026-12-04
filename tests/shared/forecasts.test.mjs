// A2 slice 3a: frozen probability forecasts (PROMPT rule 12; research "walk-forward,
// store predictions immutably with createdAt and the odds snapshot").
import { describe, it, expect } from 'vitest'
import { forecastVector, outcomeIndex, makeForecasts, mergeForecasts, isPreKickoff } from '../../shared/forecasts.mjs'

describe('forecastVector', () => {
  it('orders [home, draw, away] for sports with draws and [home, away] otherwise', () => {
    expect(forecastVector({ home: 0.5, draw: 0.3, away: 0.2 }, true)).toEqual([0.5, 0.3, 0.2])
    expect(forecastVector({ home: 0.6, draw: 0, away: 0.4 }, false)).toEqual([0.6, 0.4])
  })
  it('renormalises legacy probabilities rounded to 2 dp', () => {
    const v = forecastVector({ home: 0.34, draw: 0.33, away: 0.34 }, true)
    expect(v.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12)
    expect(v[0]).toBeCloseTo(0.34 / 1.01, 12)
  })
  it('rejects missing, negative or non-numeric probabilities', () => {
    expect(forecastVector(null, true)).toBeNull()
    expect(forecastVector({ home: 0.5, away: 0.5 }, true)).toBeNull()
    expect(forecastVector({ home: -0.1, draw: 0.5, away: 0.6 }, true)).toBeNull()
    expect(forecastVector({ home: 0, draw: 0, away: 0 }, true)).toBeNull()
    expect(forecastVector({ home: '0.5', away: 0.5 }, false)).toBeNull()
  })
})

describe('outcomeIndex', () => {
  it('maps a final score onto the forecast vector', () => {
    expect(outcomeIndex(2, 1, true)).toBe(0)
    expect(outcomeIndex(1, 1, true)).toBe(1)
    expect(outcomeIndex(0, 3, true)).toBe(2)
    expect(outcomeIndex(101, 99, false)).toBe(0)
    expect(outcomeIndex(99, 101, false)).toBe(1)
  })
  it('a tie in a two-way market cannot be scored', () => {
    expect(outcomeIndex(1, 1, false)).toBeNull()
    expect(outcomeIndex(NaN, 1, true)).toBeNull()
  })
})

describe('makeForecasts', () => {
  const market = { method: 'power', param: 1.05, booksum: 1.05, bookmakers: 4, snapshotAt: '2026-12-05T09:00:00.000Z', commenceAt: '2026-12-05T15:00:00.000Z' }
  it('freezes the market and model vectors with when they were made', () => {
    const f = makeForecasts({
      draws: true, createdAt: '2026-12-05T06:00:00.000Z',
      marketProbs: { home: 0.5, draw: 0.3, away: 0.2 }, market,
      modelProbs: { home: 0.4, draw: 0.3, away: 0.3 },
    })
    expect(f.market).toEqual({ probs: [0.5, 0.3, 0.2], createdAt: '2026-12-05T06:00:00.000Z', method: 'power', booksum: 1.05, bookmakers: 4, snapshotAt: market.snapshotAt, commenceAt: market.commenceAt })
    expect(f.model).toEqual({ probs: [0.4, 0.3, 0.3], createdAt: '2026-12-05T06:00:00.000Z' })
  })
  it('omits forecasters without a valid vector', () => {
    expect(makeForecasts({ draws: true, createdAt: 't', modelProbs: { home: 0.4, draw: 0.3, away: 0.3 } })).toEqual({ model: { probs: [0.4, 0.3, 0.3], createdAt: 't' } })
    expect(makeForecasts({ draws: true, createdAt: 't' })).toEqual({})
  })
})

describe('mergeForecasts keeps the earliest frozen forecast', () => {
  it('never replaces a forecaster already frozen, but adds new ones', () => {
    const prev = { market: { probs: [0.5, 0.3, 0.2], createdAt: '06:00' } }
    const next = { market: { probs: [0.9, 0.05, 0.05], createdAt: '16:00' }, model: { probs: [0.4, 0.3, 0.3], createdAt: '16:00' } }
    expect(mergeForecasts(prev, next)).toEqual({ market: prev.market, model: next.model })
    expect(mergeForecasts(undefined, next)).toEqual(next)
    expect(mergeForecasts(prev, undefined)).toEqual(prev)
  })
})

describe('isPreKickoff (leakage guard)', () => {
  it('accepts a snapshot taken before the event started', () => {
    expect(isPreKickoff({ snapshotAt: '2026-12-05T09:00:00Z', commenceAt: '2026-12-05T15:00:00Z' })).toBe(true)
  })
  it('rejects an in-play or post-start snapshot', () => {
    expect(isPreKickoff({ snapshotAt: '2026-12-05T15:00:00Z', commenceAt: '2026-12-05T15:00:00Z' })).toBe(false)
    expect(isPreKickoff({ createdAt: '2026-12-05T16:00:00Z', commenceAt: '2026-12-05T15:00:00Z' })).toBe(false)
  })
  it('cannot check a forecast without a start time, and says so', () => {
    expect(isPreKickoff({ createdAt: '2026-12-05T06:00:00Z' })).toBeNull()
    expect(isPreKickoff(null)).toBe(false)
  })
})
