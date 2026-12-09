// FRESH-01: the slate date is the Africa/Johannesburg local date, not the UTC date.
import { describe, it, expect, vi } from 'vitest'
import { localDate, slateZone, addDays, DEFAULT_TZ } from '../../shared/dates.mjs'

describe('FRESH-01 slate dates in the local zone', () => {
  it('is already tomorrow in Johannesburg at 23:30 UTC', () => {
    expect(new Date('2026-12-06T23:30:00Z').toISOString().slice(0, 10)).toBe('2026-12-06') // the old, UTC answer
    expect(localDate(new Date('2026-12-06T23:30:00Z'))).toBe('2026-12-07')
    expect(localDate('2026-12-06T21:59:59Z')).toBe('2026-12-06')
    expect(localDate('2026-12-06T22:00:00Z')).toBe('2026-12-07')
  })

  it('accepts another zone and rejects bad input', () => {
    expect(localDate('2026-12-07T03:00:00Z', 'America/New_York')).toBe('2026-12-06')
    expect(localDate('not a date')).toBeNull()
    expect(localDate(Date.parse('2026-12-07T10:00:00Z'))).toBe('2026-12-07')
  })

  it('reads SLATE_TZ and falls back on unset or invalid zones', () => {
    expect(slateZone({})).toBe(DEFAULT_TZ)
    expect(slateZone({ SLATE_TZ: 'Europe/London' })).toBe('Europe/London')
    expect(slateZone({ SLATE_TZ: 'Mars/Olympus' })).toBe(DEFAULT_TZ)
    expect(slateZone(undefined)).toBe(DEFAULT_TZ)
  })

  it('adds calendar days across month ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-12-01', -1)).toBe('2026-11-30')
  })
})

describe('FRESH-01 the fetch builds the local day\'s slate', () => {
  it('uses Johannesburg time, so a run at 00:30 SAST builds the new day', async () => {
    const { todayISO } = await import('../../scripts/fetch-predictions.mjs')
    expect(todayISO(new Date('2026-12-06T22:30:00Z'))).toBe('2026-12-07')
    expect(todayISO(new Date('2026-12-07T12:00:00Z'))).toBe('2026-12-07')
  })
})

describe('B-06 shared code runs where there is no `process` (the browser)', () => {
  it('B-06-1 slateZone() falls back to the default instead of throwing', () => {
    vi.stubGlobal('process', undefined)
    try {
      expect(slateZone()).toBe(DEFAULT_TZ)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
