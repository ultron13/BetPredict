// Iteration 200 (release audit F1): a result pick is graded only when nothing but a team (or "draw") and a
// plain "to win" is left of it. A list of known conditions let every unknown one through as a plain win.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { gradeTip, settleTip, pickOutcome, normalizeMatch } from '../../shared/predictions.mjs'
import { isGradable } from '../../shared/accumulators.mjs'
import { extractTipLines } from '../../scripts/lib/providers.mjs'

const H = 'Arsenal', A = 'Chelsea'
/** @param {string} pick @param {number} hg @param {number} ag */
const grade = (pick, hg, ag, h = H, a = A, market = 'Match Result') => {
  const tip = { market, pick }
  const g = gradeTip(tip, hg, ag, h, a)
  expect([pick, settleTip(tip, hg, ag, h, a)]).toEqual([pick, g])
  return g
}

describe('result picks with a condition', () => {
  it.each([
    ['No draw', 1, 1], ['Arsenal to win without conceding', 2, 1], ['Arsenal to win in extra time', 2, 1],
    ['Arsenal to win after extra time', 0, 0], ['Arsenal to come from behind and win', 2, 0], ['Arsenal to win with Saka scoring', 2, 1],
    ['Arsenal to win and Saka to assist', 2, 1], ['Arsenal to win on penalties', 1, 1], ['Chelsea to avoid defeat', 1, 1],
    ['Arsenal (ET)', 1, 1], ['Arsenal On Penalties', 1, 1], ['Arsenal Without Conceding', 2, 1], ['Arsenal 2-1', 2, 1],
    ['Arsenal U21 to win', 2, 0], ['Arsenal Women to win', 2, 0], ['Arsenal to beat Chelsea on penalties', 2, 1], ['Arsenal to beat Spurs', 2, 1],
    ['Arsenal to win or draw on penalties', 1, 1], ['Arsenal, Saka anytime', 2, 1], ['Draw and Arsenal on penalties', 1, 1], ['Chelsea to hold Arsenal to a draw', 1, 1],
    ['Arsenal to win easily', 2, 1], ['x', 2, 1],
    // Conditions written as a title (iteration 204): capitals alone made them part of the name.
    ['Arsenal Avoid Defeat', 1, 0], ['Arsenal Loses', 1, 0], ['Arsenal Undefeated', 1, 0], ['Arsenal Late Win', 2, 1], ['Arsenal Narrow Win', 3, 0], ['Arsenal GG', 1, 0],
    ['Arsenal FT', 1, 0], ['Q1 Arsenal', 1, 0], ['Arsenal Saka', 2, 1], ['Arsenal 10', 1, 0], ['Arsenal Champions', 1, 0], ['Arsenal (Shutout) to win', 2, 1], ['Arsenal + Saka to win', 2, 1], ['Arsenal Twice To Win', 2, 1], ['Arsenal Youth to win', 2, 1], ['Avoid Defeat Arsenal or Draw', 1, 0],
  ])('%s is void', (pick, hg, ag) => {
    expect(grade(pick, hg, ag)).toBe('void')
    expect(pickOutcome({ market: 'Match Result', pick }, H, A)).toBeNull() // nor does it count as a vote
    expect(isGradable({ market: 'Match Result', pick }, H, A)).toBe(false) // nor join an accumulator
  })

  it('is void in the markets beside the result too', () => {
    for (const [market, pick] of [['Double Chance', 'Arsenal or draw without conceding'], ['Draw No Bet', 'Arsenal on penalties'], ['Total Goals', 'Over 2.5 - Chelsea'], ['Total Goals', 'Over 2.5 Chelsea goals'], ['First to score', 'Arsenal on penalties']]) {
      expect([pick, grade(pick, 3, 0, H, A, market)]).toEqual([pick, 'void'])
    }
  })

  it('from a Sportskeeda article is void', () => {
    const [tip] = extractTipLines('<p>Tip 1 - Result: Arsenal to win on penalties</p>')
    const m = normalizeMatch({ home: H, away: A, tips: [{ source: 'sk', ...tip }] })
    expect(gradeTip(m.tips[0], 1, 1, H, A)).toBe('void')
  })
})

describe('plain result picks are graded as before', () => {
  it.each([
    ['Arsenal to win', H, A], ['Arsenal win', H, A], ['Arsenal wins', H, A], ['Arsenal', H, A], ['Arsenal victory', H, A], ['Arsenal to win.', H, A],
    ['arsenal to win', H, A], ['Arsenal to beat Chelsea', H, A], ['Arsenal or Draw', H, A], ['Arsenal to win or draw', H, A], ['Arsenal/Draw', H, A],
    ['West Ham United to win', 'West Ham', 'Bristol City'], ['Manchester City to win', 'Man City', 'Chelsea'], ['Man City to win', 'Manchester City', 'Chelsea'],
    ['QPR to win', 'Queens Park Rangers', 'Hull'], ['Ajax to win', 'AFC Ajax Amsterdam', 'St Truiden'], ['Thunder to win', 'OKC Thunder', 'Brooklyn Nets'],
    ['Bodo/Glimt to win', 'Bodo Glimt', 'Lens'], ['Brighton & Hove Albion to win', 'Brighton', 'Hull'], ['Schalke 04 to win', 'Schalke', 'Mainz'],
    ['Borussia Mönchengladbach to win', 'Borussia Monchengladbach', 'Mainz'], ['Deportivo de La Coruña to win', 'La Coruna', 'Lugo'],
    ['Al Ahli Jeddah to win', 'Al Ahli Jeddah', 'Al Ahli'], ['Bayern Munich II to win', 'Bayern Munich II', 'Ulm'], ['Lazio Women to win', 'Lazio (w)', 'Roma (w)'],
    ['Leeds United', 'Leeds', 'Hull'], ['FC Porto', 'Porto', 'Braga'], ['Partizan Belgrade to win', 'FK Partizan', 'Vojvodina'], ['1899 Hoffenheim to win', 'Hoffenheim', 'Mainz'],
    ['National Bank of Egypt to win', 'National Bank', 'Zamalek'], ['Unisport Bafang to beat Stade Renard', 'Unisport', 'Stade Renard'],
    ['England Under 21 to win', 'England Under 21', 'Wales Under 21'], ['Boston Celtics (incl. overtime)', 'Boston Celtics', 'New York Knicks'],
  ])('%s is won', (pick, h, a) => expect(grade(pick, 2, 0, h, a)).toBe('won'))

  it('a draw, in the ways it is written', () => {
    for (const pick of ['Draw', 'A draw', 'The draw', 'draw', 'Match to end in a draw']) expect([pick, grade(pick, 1, 1), grade(pick, 2, 1)]).toEqual([pick, 'won', 'lost'])
  })

  it('every result pick in the stored sample days names an outcome', () => {
    const dir = new URL('../../public/data/', import.meta.url)
    const days = ['predictions.json', ...readdirSync(new URL('upcoming/', dir)).map((f) => `upcoming/${f}`)].map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')))
    /** @type {string[]} */
    const unread = []
    let n = 0
    for (const d of days) for (const s of d.sports) for (const m of s.matches) for (const t of m.tips ?? []) {
      if (!['Match Result', 'Moneyline'].includes(t.market)) continue
      n++
      if (!pickOutcome(t, m.home, m.away)) unread.push(`${t.pick} | ${m.home} v ${m.away}`)
    }
    expect(n).toBeGreaterThan(200)
    expect(unread).toEqual([])
  })
})
