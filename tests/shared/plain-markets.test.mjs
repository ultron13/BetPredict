// Iteration 215 (release audit 2027-01-02, F1): totals, both teams to score, correct score and the market's own name are
// read like result picks (plain-picks.test.mjs): graded only when every word is known to add nothing.
import { describe, it, expect } from 'vitest'
import { gradeTip, settleTip, pickOutcome, plainTotal } from '../../shared/predictions.mjs'
import { isGradable } from '../../shared/accumulators.mjs'
import { gradeSlipLeg } from '../../shared/slip.mjs'
import { selectionOptions } from '../../shared/selections.mjs'
import { extractTipLines } from '../../scripts/lib/providers.mjs'

const H = 'Arsenal', A = 'Chelsea'
/** @param {string} market @param {string} pick @param {number} hg @param {number} ag */
const grade = (market, pick, hg, ag) => {
  const tip = { market, pick }
  const g = gradeTip(tip, hg, ag, H, A)
  expect([market, pick, settleTip(tip, hg, ag, H, A)]).toEqual([market, pick, g])
  return g
}
/** An article's line as stored. @param {string} line */
const read = (line) => extractTipLines(`<p>Tip 1 - ${line}</p>`).map((t) => [t.market, t.pick])[0]

describe('a condition makes a pick void in every market', () => {
  it.each([
    ['Both teams to score twice', 'Yes'], ['Both teams to score at least two goals', 'Yes'], ['Both teams to not score', 'Yes'],
    ['Both Teams To Score', 'Yes with Saka scoring'], ['Both Teams To Score', 'Yes (after extra time)'], ['Both Teams To Score (both halves)', 'Yes'],
    ['Total Goals', 'Over 2.5 goals with Saka scoring'], ['Total Goals', 'Over 2.5 after extra time'], ['Total Goals', 'Over 2.5 (AET)'],
    ['Total Goals', 'Over 1.5 Goals Late'], ['Total Goals after extra time', 'Over 2.5'], ['Player points', 'Over 2.5'], ['LeBron James points', 'Over 2.5'],
    ['Correct Score', '2-1 after extra time'], ['Correct Score', '2-1 or 3-1'], ['Correct Score after extra time', '2-1'], ['Correct Score', '2-1 Saka first'],
    ['Result after extra time', 'Arsenal to win'], ['Penalty shootout winner', 'Arsenal'], ['Tournament winner', 'Arsenal to win'],
  ])('%s: %s', (market, pick) => {
    expect(grade(market, pick, 2, 1)).toBe('void')
    expect(isGradable({ market, pick }, H, A)).toBe(false) // nor joins an accumulator
    expect(pickOutcome({ market, pick }, H, A)).toBeNull() // nor counts as a vote
  })

  it('a player not to score is not graded as its opposite', () => {
    expect(grade('Saka not to score for Arsenal', 'Yes', 0, 1)).toBe('void')
    expect(grade('Saka to score for Arsenal', 'Yes', 0, 1)).toBe('lost')
  })
})

describe('plain picks are graded as before', () => {
  it.each([
    ['Total Goals', 'Over 2.5'], ['Total Goals', 'over 2.5 goals.'], ['Goals - Over/Under 2.5 Goals', 'Over 2.5'], ['Over/Under', 'Over 2.5 total goals'],
    ['Total Points (incl. overtime)', 'Over 2.5'], ['Total Goals', 'Over 2.5 goals in the match'], ['Match Goals', 'Under 3.5'],
    ['Both Teams To Score', 'Yes'], ['Both Teams To Score', 'Yes, both teams to score'], ['Both sides to score', 'Yes'], ['Both teams to score in regular time', 'Yes'],
    ['Match Result', 'Arsenal'], ['Result', 'Arsenal to win'], ['Full Time Result', 'Arsenal'], ['Match Winner', 'Arsenal'], ['1X2 result', 'Arsenal'],
    ['Correct Score', '2-1'], ['Correct Score', 'Arsenal 2-1'], ['Correct Score', 'Arsenal to win 2-1'], ['Correct Score', 'Arsenal 2-1 Chelsea'], ['Correct Score', '2:1 to Arsenal'],
  ])('%s: %s is won at 2-1', (market, pick) => expect(grade(market, pick, 2, 1)).toBe('won'))

  it('a correct score gives the named side its goals', () => {
    expect([grade('Correct Score', '2-1 to Chelsea', 1, 2), grade('Correct Score', '2-1 to Chelsea', 2, 1)]).toEqual(['won', 'lost'])
    expect([grade('Correct Score', 'Chelsea 2-1 Arsenal', 1, 2), grade('Correct Score', 'Draw 1-1', 1, 1)]).toEqual(['won', 'won'])
    // Whose goals come first is not said, or the words and the score do not agree.
    for (const pick of ['1-2 Chelsea', 'Chelsea 1-2', 'Chelsea to win 1-2', 'Draw 2-1', 'Arsenal 2-1 Spurs']) expect([pick, grade('Correct Score', pick, 1, 2)]).toEqual([pick, 'void'])
  })

  it('a line is read whole', () => {
    expect(plainTotal('Over 2.25 goals')).toEqual({ side: 'Over', line: '2.25' })
    expect(plainTotal('Over 2.5 corners')).toBeNull()
  })
})

describe('an article\'s pick keeps its conditions', () => {
  it.each([
    ['Result: Arsenal to win (on penalties)', ['Result', 'Arsenal to win (on penalties)']],
    ['Result: Arsenal to win (-1)', ['Result', 'Arsenal to win (-1)']],
    ['Result: Arsenal to win (-150) and both teams to score', ['Result', 'Arsenal to win and both teams to score']],
    ['Goals: Over 2.5 goals with Saka scoring', ['Total Goals', 'Over 2.5 goals with Saka scoring']],
    ['Goals: Over 2.5 (after extra time)', ['Total Goals', 'Over 2.5 (after extra time)']],
    ['Both teams to score: Yes (in both halves)', ['Both teams to score', 'Yes (in both halves)']],
    ['Result: Arsenal to win (Saka has to score at least once)', ['Result', 'Arsenal to win (Saka has to score at least once)']],
    ['Result: Arsenal to win (only if Saka is in the side)', ['Result', 'Arsenal to win (only if Saka is in the side)']],
    ['Result: Arsenal to win (-1.5)', ['Result', 'Arsenal to win (-1.5)']],
  ])('%s, and is void', (line, want) => {
    const [market, pick] = read(line)
    expect([market, pick]).toEqual(want)
    expect(grade(market, pick, 3, 1)).toBe('void')
  })

  it.each([
    ['Result: Arsenal to win (-150)', ['Result', 'Arsenal to win']], ['Result: Arsenal to win (1.85 at Betway)', ['Result', 'Arsenal to win']], ['Result: Arsenal to win (odds)', ['Result', 'Arsenal to win']],
    ['Goals: Over 2.5 goals (both teams have scored in six of their last seven games)', ['Total Goals', 'Over 2.5']],
    ['Goals: Over 2.25 goals', ['Total Goals', 'Over 2.25']], ['Result: St. Pauli to win. They are at home', ['Result', 'St. Pauli to win']],
  ])('%s: a price or a comment is left out', (line, want) => expect(read(line)).toEqual(want))

  it('a pick cut for its length never reads as a plain one', () => {
    const [, pick] = read(`Goals: Over 2.5 goals in the match ${'and then some '.repeat(6)}`)
    expect(pick).toHaveLength(60)
    expect(pick.endsWith('…')).toBe(true)
  })
})

describe('a saved bet and the builder read a market as the record does (iteration 217)', () => {
  const match = (/** @type {string} */ market, /** @type {string} */ pick) => ({ id: 'm', home: H, away: A, tips: [{ source: 'sk', market, pick }] })
  it.each([
    ['Half-time correct score', '2-1'], ['Correct Score after extra time', '2-1'], ['Corners Asian Handicap', 'Arsenal -0.5'], ['First half Asian handicap', 'Arsenal -0.5'],
  ])('%s: %s is void and not offered', (market, pick) => {
    const m = match(market, pick)
    expect(grade(market, pick, 2, 1)).toBe('void')
    expect(gradeSlipLeg({ market, pick, home: H, away: A }, { ...m, result: { score: '2-1' } })).toBe('void')
    expect(selectionOptions(m, 'football', '2027-01-02').some((o) => o.market === market)).toBe(false)
  })
  it.each([['Correct Score', '2-1'], ['Asian Handicap', 'Arsenal -0.5']])('%s: %s still is', (market, pick) => {
    const m = match(market, pick)
    expect(gradeSlipLeg({ market, pick, home: H, away: A }, { ...m, result: { score: '2-1' } })).toBe('won')
    expect(selectionOptions(m, 'football', '2027-01-02').some((o) => o.market === market)).toBe(true)
  })
  it.each(['1.85 with Betway', 'Odds: 1.85, bet365', 'best odds 1.85', 'via DraftKings', '-150, FanDuel', '+120', '2/1', 'odds correct at time of writing'])('a price note (%s) is left out of the pick', (note) => {
    expect(read(`Result: Arsenal to win (${note})`)).toEqual(['Result', 'Arsenal to win'])
  })
})
