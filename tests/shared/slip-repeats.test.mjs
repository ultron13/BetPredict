// Iteration 177 (code review G10): a slip received from a browser or storage holds each selection once.
import { describe, it, expect } from 'vitest'
import { sanitizeSlip } from '../../shared/slip.mjs'

const leg = (over = {}) => ({ date: '2026-12-28', sport: 'football', matchId: 'm1', home: 'Chelsea', away: 'Derby', market: 'Total Goals', pick: 'Over 2.5', odds: 1.8, ...over })

describe('a slip holding one selection twice', () => {
  it('keeps the first, and other selections of the match', () => {
    const { legs } = sanitizeSlip({ legs: [leg({ userOdds: 1.9 }), leg(), leg({ pick: 'Over 1.5' })] })
    expect(legs.map((l) => [l.pick, l.userOdds])).toEqual([['Over 2.5', 1.9], ['Over 1.5', null]])
  })
  it('leaves a bet already placed as it was recorded', () => {
    expect(sanitizeSlip({ placedAt: '2026-12-28T10:00:00.000Z', legs: [leg(), leg()] }).legs).toHaveLength(2)
  })
})
