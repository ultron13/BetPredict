// Phase 4: self-exclusion periods (shared/self-exclusion.mjs).
import { describe, it, expect } from 'vitest'
import { EXCLUSION_PERIODS, isExclusionPeriod, exclusionEnd, activeExclusion } from '../../shared/self-exclusion.mjs'

const NOW = Date.parse('2026-12-18T12:00:00Z')

describe('self-exclusion', () => {
  it('offers periods from a day to a year', () => {
    expect(EXCLUSION_PERIODS.map((p) => p.id)).toEqual(['24h', '7d', '30d', '6m', '1y'])
    expect(isExclusionPeriod('7d')).toBe(true)
    for (const bad of ['1h', '', null, 7, '7D']) expect(isExclusionPeriod(bad)).toBe(false)
  })
  it('ends a period from now and never shortens a running break', () => {
    expect(exclusionEnd('24h', null, NOW)).toBe('2026-12-19T12:00:00.000Z')
    expect(exclusionEnd('1y', undefined, NOW)).toBe('2027-12-18T12:00:00.000Z')
    expect(exclusionEnd('24h', '2027-01-30T00:00:00.000Z', NOW)).toBe('2027-01-30T00:00:00.000Z') // keeps the longer one
    expect(exclusionEnd('30d', '2026-12-20T00:00:00.000Z', NOW)).toBe('2027-01-17T12:00:00.000Z') // extends
    expect(exclusionEnd('7d', 'garbage', NOW)).toBe('2026-12-25T12:00:00.000Z')
    // @ts-expect-error a duration that is not offered
    expect(() => exclusionEnd('2h', null, NOW)).toThrow(RangeError)
  })
  it('is active only before its end', () => {
    expect(activeExclusion({ excludedUntil: '2026-12-19T00:00:00.000Z' }, NOW)).toBe('2026-12-19T00:00:00.000Z')
    expect(activeExclusion({ excludedUntil: '2026-12-18T11:59:59.000Z' }, NOW)).toBeNull()
    expect(activeExclusion({ excludedUntil: 'nope' }, NOW)).toBeNull()
    expect(activeExclusion({}, NOW)).toBeNull()
    expect(activeExclusion(null, NOW)).toBeNull()
  })
})
