// Iteration 86 (code review F2): a market that names part of the game, a count other than the
// score, or one team's total cannot be settled from the final score, and is void; "X or draw"
// in a result market is a double chance. Cases from docs/research/2026-12-22-code-review-repro/grade.mjs.
import { describe, it, expect } from 'vitest'
import { gradeTip, settleTip } from '../../shared/predictions.mjs'
import { isGradable } from '../../shared/accumulators.mjs'
import { extractTipLines } from '../../scripts/lib/providers.mjs'

const H = 'Arsenal'
const A = 'Chelsea'
/** @param {string} market @param {string} pick @param {number} hg @param {number} ag */
const both = (market, pick, hg, ag) => [gradeTip({ market, pick }, hg, ag, H, A), settleTip({ market, pick }, hg, ag, H, A)]

describe('a market the final score cannot settle is void', () => {
  it.each([
    ['Half Time Result', 'Draw', 2, 1],
    ['First Half Winner', 'Arsenal', 2, 1],
    ['1st half goals', 'Over 0.5', 0, 1],
    ['Second half - total goals', 'Under 1.5', 3, 1],
    ['Total Goals', 'Over 0.5 in the first half', 0, 1],
    ['Total Corners', 'Over 9.5', 2, 1],
    ['Total cards', 'Under 3.5', 2, 1],
    ['Over/Under', 'Over 2.5 corners', 1, 1],
    ['Total Bookings', 'Over 40.5', 2, 1],
    ['Arsenal total goals', 'Over 1.5', 2, 1],
    ['Team Goals', 'Arsenal Over 1.5', 2, 1],
    ['Total Goals', 'Arsenal Over 1.5', 2, 1],
    ['1st Quarter Winner', 'Arsenal', 2, 1],
  ])('%s: %s at %i-%i', (market, pick, hg, ag) => {
    expect(both(market, pick, hg, ag)).toEqual(['void', 'void'])
    expect(isGradable({ market, pick }, H, A)).toBe(false)
  })

  it('match totals, results and BTTS are still graded', () => {
    expect(both('Total Goals', 'Over 2.5', 2, 1)).toEqual(['won', 'won'])
    expect(both('Over/Under', 'Under 2.5', 3, 1)).toEqual(['lost', 'lost'])
    expect(both('Total Points', 'Over 210.5', 110, 105)).toEqual(['won', 'won'])
    expect(both('Match Result', 'Arsenal to win', 2, 1)).toEqual(['won', 'won'])
    expect(both('Full Time Result', 'Draw', 1, 1)).toEqual(['won', 'won'])
    expect(both('Both Teams To Score', 'Yes', 2, 1)).toEqual(['won', 'won'])
    expect(both('Game to feature more than 2.5 goals', 'Yes', 0, 3)).toEqual(['won', 'won'])
    expect(isGradable({ market: 'Total Goals', pick: 'Over 2.5' }, H, A)).toBe(true)
  })
})

describe('"X or draw" in a result market is a double chance', () => {
  it.each([
    ['Arsenal to win or draw', 1, 1, 'won'],
    ['Arsenal to win or draw', 2, 1, 'won'],
    ['Arsenal to win or draw', 0, 1, 'lost'],
    ['Draw or Arsenal', 2, 1, 'won'],
    ['Draw or Chelsea', 2, 1, 'lost'],
    ['Arsenal or Chelsea', 1, 1, 'lost'],
  ])('%s at %i-%i is %s', (pick, hg, ag, want) => {
    expect(both('Match Result', pick, hg, ag)).toEqual([want, want])
  })
})

describe('Sports Mole tip lines keep a half or a team in the market', () => {
  it('only a bare goals market becomes Total Goals', () => {
    const html = '<p>Tip 1: First half goals: Over 1.5</p><p>Tip 2: Arsenal goals - Over 1.5</p><p>Tip 3: Goals - Over/Under 2.5 - Over 2.5 goals</p>'
    const tips = extractTipLines(html)
    expect(tips.map((t) => [t.market, t.pick])).toEqual([['First half goals', 'Over 1.5'], ['Arsenal goals', 'Over 1.5'], ['Total Goals', 'Over 2.5']])
    expect(tips.map((t) => gradeTip(t, 2, 0, H, A))).toEqual(['void', 'void', 'lost'])
  })
})
