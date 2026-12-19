// Phase 3: expected value with confidence intervals (shared/value.mjs).
import { describe, it, expect } from 'vitest'
import { tCritical95, impliedProbability, fairOdds, expectedValue, edge, meanInterval, valueAt, tipValue, evText, bestValue } from '../../shared/value.mjs'

describe('price arithmetic', () => {
  it('implied probability, fair odds, EV and edge', () => {
    expect(impliedProbability(2.5)).toBeCloseTo(0.4)
    expect(fairOdds(0.4)).toBeCloseTo(2.5)
    expect(expectedValue(0.45, 2.5)).toBeCloseTo(0.125)
    expect(edge(0.45, 2.5)).toBeCloseTo(0.05)
    expect(expectedValue(0.4, 2.5)).toBeCloseTo(0) // a fair price breaks even
  })
  it('refuses unusable inputs', () => {
    for (const odds of /** @type {number[]} */ (/** @type {unknown[]} */ ([1, 0.5, NaN, null, undefined, '2']))) {
      expect(impliedProbability(odds)).toBeNull()
      expect(expectedValue(0.5, odds)).toBeNull()
    }
    for (const p of [-0.1, 1.1, NaN, null]) expect(expectedValue(p, 2)).toBeNull()
    expect(fairOdds(0)).toBeNull()
  })
  it('uses Student-t critical values for small samples and 1.96 beyond 30', () => {
    expect(tCritical95(1)).toBeCloseTo(12.706)
    expect(tCritical95(4)).toBeCloseTo(2.776)
    expect(tCritical95(30)).toBeCloseTo(2.042)
    expect(tCritical95(31)).toBe(1.96)
    expect(tCritical95(0)).toBe(1.96)
  })
})

describe('meanInterval', () => {
  it('is the mean with a t-interval over the estimates', () => {
    const r = meanInterval([0.5, 0.52, 0.54])
    expect(r.mean).toBeCloseTo(0.52)
    expect(r.n).toBe(3)
    // sd 0.02, se 0.02/√3, t(2) 4.303 → half-width ≈ 0.0497
    expect(r.interval[0]).toBeCloseTo(0.52 - 0.0497, 3)
    expect(r.interval[1]).toBeCloseTo(0.52 + 0.0497, 3)
  })
  it('narrows as books agree and clamps to [0, 1]', () => {
    expect(meanInterval([0.6, 0.6, 0.6]).interval).toEqual([0.6, 0.6])
    expect(meanInterval([0.01, 0.2]).interval[0]).toBe(0)
    expect(meanInterval([0.99, 0.8]).interval[1]).toBe(1)
  })
  it('has no interval from one estimate and nothing from none', () => {
    expect(meanInterval([0.4])).toEqual({ mean: 0.4, interval: null, n: 1 })
    expect(meanInterval([])).toBeNull()
    expect(meanInterval([NaN, 0.4]).n).toBe(1)
  })
})

describe('valueAt', () => {
  it('maps the probability interval to an EV interval and a verdict', () => {
    const pos = valueAt({ p: 0.5, odds: 2.2, interval: [0.47, 0.53] })
    expect(pos.ev).toBeCloseTo(0.1)
    expect(pos.evInterval[0]).toBeCloseTo(0.034)
    expect(pos.evInterval[1]).toBeCloseTo(0.166)
    expect(pos.verdict).toBe('positive')
    expect(pos).toMatchObject({ implied: 1 / 2.2, fairOdds: 2 })
    expect(valueAt({ p: 0.5, odds: 2.05, interval: [0.45, 0.55] }).verdict).toBe('uncertain')
    expect(valueAt({ p: 0.4, odds: 2, interval: [0.38, 0.42] }).verdict).toBe('negative')
  })
  it('widens the interval to hold the point estimate', () => {
    const v = valueAt({ p: 0.5, odds: 2.2, interval: [0.52, 0.56] })
    expect(v.probInterval).toEqual([0.5, 0.56])
  })
  it('is unrated without a usable interval and null without a value', () => {
    expect(valueAt({ p: 0.5, odds: 2.2 })).toMatchObject({ verdict: 'unrated', evInterval: null, probInterval: null })
    expect(valueAt({ p: 0.5, odds: 2.2, interval: [0.6, 0.4] }).verdict).toBe('unrated')
    expect(valueAt({ p: 0.5, odds: 1 })).toBeNull()
  })
})

describe('tipValue', () => {
  const match = { home: 'A', away: 'B', probs: { home: 0.5, draw: 0.25, away: 0.25 }, probsSource: 'market', market: { intervals: { home: /** @type {[number, number]} */ ([0.47, 0.53]) } } }
  it('values a tip against the match probability for its outcome, with the market interval', () => {
    expect(tipValue({ odds: 2.2 }, match, 'home')).toMatchObject({ outcome: 'home', against: 'market', verdict: 'positive' })
    expect(tipValue({ odds: 5 }, match, 'away')).toMatchObject({ verdict: 'unrated', ev: 0.25 })
  })
  it('uses no market interval for model probabilities', () => {
    expect(tipValue({ odds: 2.2 }, { ...match, probsSource: 'model' }, 'home')).toMatchObject({ against: 'model', verdict: 'unrated' })
  })
  it('is null without a price, an outcome or probabilities', () => {
    expect(tipValue({ odds: null }, match, 'home')).toBeNull()
    expect(tipValue({ odds: 2 }, match, null)).toBeNull()
    expect(tipValue({ odds: 2 }, { ...match, probs: null }, 'home')).toBeNull()
  })
})

it('evText signs the percentage', () => {
  expect(evText(0.031)).toBe('+3.1 %')
  expect(evText(-0.02)).toBe('−2.0 %')
  expect(evText(0)).toBe('+0.0 %')
})

describe('bestValue (the match list\'s +EV marker)', () => {
  const market = (best, intervals) => ({ probs: { home: 0.5, draw: 0.3, away: 0.2 }, probsSource: 'market', market: { best, intervals } })
  const iv = { home: [0.47, 0.53], draw: [0.28, 0.32], away: [0.18, 0.22] }

  it('picks the highest-EV outcome positive across its whole interval', () => {
    // home: 0.47 × 2.3 − 1 = +8.1 % at the low end; draw: 0.28 × 3.8 − 1 = +6.4 %; away negative.
    const v = bestValue(market({ home: { price: 2.3, book: 'Book A' }, draw: { price: 3.8, book: 'Book B' }, away: { price: 4.5, book: 'Book C' } }, iv))
    expect(v).toMatchObject({ outcome: 'home', book: 'Book A', verdict: 'positive', odds: 2.3 })
    expect(v.ev).toBeCloseTo(0.15)
  })
  it('is null when no outcome is positive across its interval, or nothing has an interval', () => {
    // home 0.53 × 2.0 − 1 = +6 % but 0.47 × 2.0 − 1 = −6 %: the range spans zero.
    expect(bestValue(market({ home: { price: 2.0, book: 'A' } }, iv))).toBeNull()
    expect(bestValue(market({ home: { price: 2.3, book: 'A' } }, null))).toBeNull()
  })
  it('rates only market probabilities, and ignores missing or malformed prices', () => {
    expect(bestValue({ ...market({ home: { price: 2.3 } }, iv), probsSource: 'model' })).toBeNull()
    expect(bestValue(market({ home: { price: '2.3' }, draw: null }, iv))).toBeNull()
    expect(bestValue(market({ home: { price: 2.3 } }, iv))).toMatchObject({ outcome: 'home', book: null })
    expect(bestValue(null)).toBeNull()
    expect(bestValue({ probs: null })).toBeNull()
  })
})
