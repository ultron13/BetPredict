import { describe, it, expect } from 'vitest'
import { msToNextDay } from '../../src/hooks/useSlateToday.js'

describe('msToNextDay', () => {
  it('counts to one second after the next midnight in the slate zone', () => {
    // 23:59 in Johannesburg (UTC+2) is 21:59 UTC: one minute and a second to go.
    expect(msToNextDay(new Date('2026-12-04T21:59:00Z'), 'Africa/Johannesburg')).toBe(61_000)
    // Just after midnight there, a whole day.
    expect(msToNextDay(new Date('2026-12-04T22:00:00Z'), 'Africa/Johannesburg')).toBe(86_401_000)
    expect(msToNextDay(new Date('2026-12-04T23:30:00Z'), 'UTC')).toBe(30 * 60_000 + 1000)
  })
})
