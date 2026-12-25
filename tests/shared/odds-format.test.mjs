import { describe, it, expect } from 'vitest'
import { formatOdds, isOddsFormat } from '../../shared/odds-format.mjs'

/** @param {string} f */
const decimalOf = (f) => {
  if (f === 'Evens') return 2
  const [n, d] = f.replaceAll(',', '').split('/').map(Number)
  return 1 + n / d
}

describe('odds formats', () => {
  it('writes the prices bookmakers use the way they write them', () => {
    const known = [
      [1.2, '1/5', '−500'], [1.5, '1/2', '−200'], [1.62, '8/13', '−161'], [1.67, '4/6', '−149'], [1.91, '10/11', '−110'],
      [2, 'Evens', '+100'], [2.1, '11/10', '+110'], [2.38, '11/8', '+138'], [2.5, '6/4', '+150'], [2.75, '7/4', '+175'],
      [3, '2/1', '+200'], [4.33, '100/30', '+333'], [11, '10/1', '+1,000'], [1.01, '1/100', '−10,000'],
    ]
    for (const [o, frac, us] of known) expect([o, formatOdds(Number(o), 'fractional'), formatOdds(Number(o), 'american')]).toEqual([o, frac, us])
  })
  it('a fraction is always the same price to two decimals', () => {
    for (let c = 101; c <= 6000; c++) {
      const f = formatOdds(c / 100, 'fractional')
      expect(Math.abs(decimalOf(f) - c / 100), `${c / 100} as ${f}`).toBeLessThan(0.00501)
    }
  })
  it('a long price is given to 1, not as an odd-looking fraction', () => {
    expect(formatOdds(47.83, 'fractional')).toBe('46.83/1')
    expect(formatOdds(4.41, 'fractional')).toBe('3.41/1')
    expect(formatOdds(12500.4, 'fractional')).toBe('12,499.40/1')
    expect(formatOdds(10.5, 'fractional')).toBe('19/2')
  })
  it('just under evens is not written with a minus of 100', () => {
    expect(formatOdds(1.999, 'american')).toBe('+100')
  })
  it('no price is a dash, and 1.00 stays decimal, in every format', () => {
    for (const f of /** @type {const} */ (['decimal', 'fractional', 'american'])) {
      expect([null, undefined, NaN, Infinity].map((o) => formatOdds(o, f))).toEqual(['—', '—', '—', '—'])
      expect(formatOdds(1, f)).toBe('1.00')
    }
    expect(isOddsFormat('american')).toBe(true)
    expect(isOddsFormat('hongkong')).toBe(false)
  })
})
