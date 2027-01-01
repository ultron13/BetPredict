// Iteration 89: a leg only the bookmaker market backs was labelled "Model only".
import { describe, it, expect } from 'vitest'
import { legCandidates, legTier, shownTier } from '../../shared/accumulators.mjs'
import { sanitizeSlip } from '../../shared/slip.mjs'
import { selectionOptions } from '../../shared/selections.mjs'
import { match, tip } from '../fixtures.mjs'

describe('who backs a leg', () => {
  it('names experts, the model, both, or the bookmaker market alone', () => {
    expect(legTier(['sm', 'model'])).toBe('agree')
    expect(legTier(['sm', 'oddsapi'])).toBe('expert')
    expect(legTier(['model', 'oddsapi'])).toBe('model')
    expect(legTier(['oddsapi'])).toBe('market')
  })

  it('ticket legs and builder options backed only by the market say so', () => {
    const m = match({ id: 'c', home: 'Celtics', away: 'Knicks', probs: { home: 0.62, away: 0.38 }, tips: [tip('oddsapi', 'Moneyline', 'Celtics to win')] })
    expect(legCandidates(m, 'basketball').map((l) => l.tier)).toEqual(['market'])
    expect(selectionOptions(m, 'basketball', '2026-12-05').find((o) => o.market === 'Moneyline')?.tier).toBe('market')
  })

  it('tickets and slips saved before are shown correctly too', () => {
    expect(shownTier('model', ['oddsapi'])).toBe('market')
    expect(shownTier('model', ['model'])).toBe('model')
    expect(shownTier('model', [])).toBe('model')
    expect(shownTier('derived', [])).toBe('derived')
    const legs = [{ matchId: 'c', market: 'Moneyline', pick: 'Celtics to win', tier: 'model', backers: ['oddsapi'] }]
    expect(sanitizeSlip({ legs }).legs[0].tier).toBe('market')
  })
})
