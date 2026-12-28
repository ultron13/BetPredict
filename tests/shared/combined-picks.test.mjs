// Iteration 170 (code review G1, G5): a pick that asks for more than its market's plain answer is not
// graded on one part of it, cannot be a ticket leg, and has no closing-line value.
import { describe, it, expect } from 'vitest'
import { gradeTip, settleTip, unsettleable } from '../../shared/predictions.mjs'
import { isGradable } from '../../shared/accumulators.mjs'
import { closingValue } from '../../shared/closing.mjs'
import { partial } from '../fixtures.mjs'

const H = 'Arsenal', A = 'Chelsea'
describe('combined and qualified picks', () => {
  it.each([
    ['Match Result', 'Arsenal to win and both teams to score', 2, 0],
    ['Result', 'Arsenal to win to nil', 2, 1],
    ['Result', 'Arsenal to win and over 2.5 goals', 1, 0],
    ['Match Result', 'Arsenal to win by 2+ goals', 1, 0],
    ['Match Result', 'Arsenal by two', 1, 0],
    ['Match Result', 'Arsenal not to win', 2, 0],
    ['Match Result', 'Arsenal to lose', 0, 1],
    ['Match Result', 'Arsenal -1', 1, 0],
    ['Result', 'Arsenal draw no bet', 2, 0],
    ['Winner', 'Arsenal to qualify', 1, 1],
    ['Match Result and Both Teams To Score', 'Arsenal and Yes', 2, 0],
    ['Match Result & Over 2.5 goals', 'Arsenal', 1, 0],
    ['Double Chance', 'Arsenal or draw & under 3.5', 3, 1],
    ['Both teams to score and over 2.5 goals', 'Yes', 1, 1],
    ['Both Teams To Score', 'Yes and over 2.5 goals', 1, 1],
    ['BTTS and Over 2.5', 'Yes', 1, 1],
    ['Total Goals', 'Over 2.5 and BTTS', 3, 0],
    ['Total Goals', 'Over 1.5 and under 4.5', 5, 0],
  ])('%s: %s is void', (market, pick, hg, ag) => {
    const tip = { market, pick }
    expect(unsettleable(tip, H, A)).toBe('combined')
    expect([gradeTip(tip, hg, ag, H, A), settleTip(tip, hg, ag, H, A), isGradable(tip, H, A)]).toEqual(['void', 'void', false])
  })
  it('plain picks are still graded, club names with telling words included', () => {
    const won = [
      ['Match Result', 'Brighton & Hove Albion to win', 'Brighton & Hove Albion', 'Hull'],
      ['Match Result', 'England Under 21 to win', 'England Under 21', 'Wales Under 21'],
      ['Match Result', 'Schalke 04 to win', 'Schalke 04', 'Mainz 05'],
      ['Moneyline (incl. overtime)', 'Boston Celtics', 'Boston Celtics', 'New York Knicks'],
      ['Match Result', 'Arsenal or Draw', H, A], ['Double Chance', '1X', H, A],
      ['Total Goals', 'Over 1.5 goals', H, A], ['Over 1.5 goals', 'Yes', H, A], ['Both Teams To Score', 'No', H, A],
    ]
    for (const [market, pick, h, a] of won) expect([pick, gradeTip({ market, pick }, 2, 0, h, a)]).toEqual([pick, 'won'])
  })
  it('a correct score that names the away side gives its goals first; more than one score is void', () => {
    const grade = (pick, hg, ag) => gradeTip({ market: 'Correct Score', pick }, hg, ag, H, A)
    expect([grade('Chelsea 2-1', 1, 2), grade('Chelsea 2-1', 2, 1), grade('Arsenal 2-1', 2, 1), grade('2-1', 2, 1), grade('Draw 1-1', 1, 1), grade('2-1 or 3-1', 3, 1)]).toEqual(['won', 'lost', 'won', 'won', 'won', 'void'])
  })
  it('a pick the grader refuses has no closing-line value', () => {
    const match = { home: H, away: A, closing: { snapshotAt: '2026-12-28T10:00:00Z', probs: { home: 0.5, draw: 0.3, away: 0.2 }, totals: { line: 2.5, probs: { over: 0.5, under: 0.5 } } } }
    const value = (market, pick) => closingValue({ market, pick, odds: 2.6, oddsKind: 'bookmaker' }, partial(match))
    expect([value('Match Result', 'Arsenal to win'), value('Half Time Result', 'Arsenal to win'), value('First half goals', 'Over 2.5'), value('Result', 'Arsenal to win to nil')]).toEqual([0.3, null, null, null])
  })
})
