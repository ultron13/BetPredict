import { describe, it, expect } from 'vitest'
import { readPastedBet, selectionFor, isFollowed, MAX_PASTE } from '../../shared/paste-bet.mjs'
import { sanitizeSlip, gradeSlipLeg } from '../../shared/slip.mjs'
import { partial } from '../fixtures.mjs'
import { slipText } from '../../shared/selections.mjs'

// No real bookmaker's text was available: these layouts are made up from how such texts are usually set out.
const D = '2027-01-03'
const game = (/** @type {string} */ home, /** @type {string} */ away, extra = {}) => ({
  id: `${home}-${away}`, home, away, kickoffUtc: `${D}T15:00:00Z`, probs: { home: 0.5, draw: 0.25, away: 0.25 }, probsSource: 'market',
  tips: [{ source: 'sm', market: 'Match Result', pick: `${home} to win` }], ...extra,
})
const SLATES = [partial({
  slateDate: D,
  sports: [
    { key: 'football', matches: [game('Arsenal', 'Chelsea'), game('Leeds United', 'Wolves'), game('Manchester United', 'Tottenham Hotspur'), game('Manchester City', 'Everton'), game('Arsenal Women', 'Chelsea Women'), game('1. FC Köln', 'Schalke 04')] },
    { key: 'basketball', matches: [game('Celtics', 'Knicks', { probs: { home: 0.6, away: 0.4 } })] },
  ],
})]
const read = (/** @type {string} */ text, slates = SLATES) => readPastedBet(text, slates)
/** Each match as "pick @ price", or "?" when it was left for the person. */
const picks = (/** @type {string} */ text) => read(text).matches.map((m) => {
  const f = m.found[0]
  const s = f ? m.bets.map((b) => selectionFor(b, f)) : []
  return s.length && s.every(Boolean) ? `${s.map((x) => `${x?.market}: ${x?.pick}`).join(' + ')}${m.price ? ` @ ${m.price}` : ''}` : '?'
})

describe('a pasted bet: layouts', () => {
  it('the match, then its market, pick and price', () => {
    const text = 'Bet Slip ID 123456\nArsenal v Chelsea\nMatch Result (1X2)\nArsenal\n1.85\nLeeds v Wolves\nTotal Goals\nOver 2.5\n1,90\nTotal Odds: 3.52\nStake: R50.00\nPotential Win: R175.75'
    expect(picks(text)).toEqual(['Match Result: Arsenal to win @ 1.85', 'Total Goals: Over 2.5 @ 1.9'])
    expect(read(text)).toMatchObject({ stake: 50, currency: 'R', totalOdds: null, notes: [] })
    expect(read(text).matches.flatMap((m) => m.unread)).toEqual([])
  })
  it('the pick above its match', () => {
    const text = 'Treble\nArsenal   1.85\nFull Time Result\nArsenal v Chelsea\nOver 2.5   2.10\nGoals Over/Under\nMan Utd v Spurs\nYes  1.70\nBoth Teams to Score\nLeeds v Wolves\nStake\nR1 000,00\nTo Return R6,604.50'
    expect(picks(text)).toEqual(['Match Result: Arsenal to win @ 1.85', 'Total Goals: Over 2.5 @ 2.1', 'Both Teams To Score: Yes @ 1.7'])
    expect(read(text)).toMatchObject({ stake: 1000, currency: 'R', notes: [] })
  })
  it('one line each, turned round or with a hyphen', () => {
    expect(picks('Arsenal vs Chelsea - Match Result - Arsenal @ 1.85\n2. Wolves v Leeds Sun 3 Jan 15:00 - Double Chance - 1X @ 1.40\nMan City - Everton: Both teams to score — Yes'))
      .toEqual(['Match Result: Arsenal to win @ 1.85', 'Double Chance: Draw or Wolves @ 1.4', 'Both Teams To Score: Yes'])
  })
  it('several picks on one match, at one price for all of them', () => {
    const text = 'Arsenal v Chelsea\nBoth Teams To Score\nYes\nTotal Goals\nOver 2.5\nOdds 6.50'
    expect(read(text).matches[0].bets).toHaveLength(2)
    expect(read(text).totalOdds).toBe(6.5)
  })
  it('the text BetPredict copies itself', () => {
    const legs = sanitizeSlip({ legs: [
      { date: D, sport: 'football', matchId: 'Arsenal-Chelsea', home: 'Arsenal', away: 'Chelsea', market: 'Match Result', pick: 'Arsenal to win', userOdds: 1.5 },
      { date: D, sport: 'football', matchId: 'Leeds United-Wolves', home: 'Leeds United', away: 'Wolves', market: 'Total Goals', pick: 'Over 2.5', userOdds: 2 },
    ], stake: 100, currency: 'R' })
    const text = slipText(legs, { currency: 'R' })
    expect(picks(text)).toEqual(['Match Result: Arsenal to win @ 1.5', 'Total Goals: Over 2.5 @ 2'])
    expect(read(text)).toMatchObject({ stake: 100, currency: 'R', notes: [] })
  })
  it.each([
    ['Asian Handicap\nChelsea (+0.5) 2.05', 'Asian Handicap: Chelsea +0.5 @ 2.05'],
    ['Draw No Bet\nChelsea', 'Draw No Bet: Chelsea'],
    ['Correct Score\nChelsea 2-1', 'Correct Score: 1-2'],
    ['Correct Score\n2 - 1', 'Correct Score: 2-1'],
    ['1X2\nX', 'Match Result: Draw'],
    ['Over/Under 2.5 Goals\nUnder', 'Total Goals: Under 2.5'],
    ['Under 2.75', 'Total Goals: Under 2.75'],
    ['Arsenal or Draw', 'Double Chance: Arsenal or Draw'],
  ])('%j', (text, want) => expect(picks(`Arsenal v Chelsea\n${text}`)).toEqual([want]))
})

describe('a pasted bet: nothing is guessed', () => {
  it.each([
    ['a player', 'Anytime Goalscorer\nSaka'], ['a half', '1st Half Result\nArsenal'], ['a half beside a plain pick', 'Result\nArsenal\n1st Half'],
    ['a player named after the team', 'Match Result\nArsenal Saka'], ['a team with no market', 'Arsenal'], ['corners', 'Total Corners\nOver 9.5'],
    ['one team\'s goals', 'Arsenal Total Goals\nOver 1.5'], ['a condition', 'Arsenal to win to nil'], ['a margin', 'To win by 2+\nArsenal'], ['a payout-like bet', 'To win to nil\nArsenal'],
    ['two lines', 'Over/Under 2.5\nOver 3.5'], ['a market and a pick that do not fit', 'Both teams to score\nOver 2.5'], ['whose goals come first', 'Correct Score\nChelsea 1-2'],
    ['a handicap of no stated kind', 'Handicap\nArsenal -1'], ['two results', 'Result\nArsenal\nResult\nChelsea'], ['an early payout', 'Match Result - 2Up\nArsenal'], ['the other squad', 'Result\nArsenal Women'],
  ])('%s', (_, text) => expect(picks(`Arsenal v Chelsea\n${text}\n1.85`)).toEqual(['?']))

  it('a pick that could belong to either match belongs to neither', () => {
    expect(picks('Over 2.5\nArsenal v Chelsea\nUnder 3.5\nLeeds v Wolves\nOver 1.5')).toEqual(['?', '?'])
  })
  it('prices under the matches with the picks above them are left out', () => {
    const r = read('Result\nArsenal\nArsenal v Chelsea\n2.00\nResult\nWolves\nLeeds v Wolves\n3.00')
    expect(r.matches.map((m) => [m.bets.length, m.price])).toEqual([[1, null], [1, null]])
    expect(r.notes).toEqual([expect.stringMatching(/not clear which price/)])
  })
  it('a match that is not listed keeps its own picks away from the one before', () => {
    const r = read('Arsenal v Chelsea\nResult\nArsenal\nSundowns v Chiefs\nResult\nSundowns')
    expect(r.matches.map((m) => [m.fixture, m.found.length])).toEqual([['Arsenal v Chelsea', 1], ['Sundowns v Chiefs', 0]])
    expect(r.matches[0].bets).toEqual([{ kind: 'result', side: 'home' }])
  })
  it('two matches with the same teams are both offered', () => {
    const later = partial({ slateDate: '2027-01-05', sports: [{ key: 'football', matches: [game('Arsenal', 'Chelsea', { kickoffUtc: '2027-01-05T15:00:00Z' })] }] })
    expect(read('Arsenal v Chelsea', [...SLATES, later]).matches[0].found).toHaveLength(2)
    const same = partial({ slateDate: '2027-01-02', sports: [{ key: 'football', matches: [game('Arsenal', 'Chelsea')] }] })
    expect(read('Arsenal v Chelsea', [same, ...SLATES]).matches[0].found).toHaveLength(1)
  })
  it('a women\'s side is not the men\'s', () => {
    expect(read('Arsenal (W) v Chelsea (W)').matches[0].found.map((f) => f.match.id)).toEqual(['Arsenal Women-Chelsea Women'])
    expect(read('Arsenal v Chelsea').matches[0].found.map((f) => f.match.id)).toEqual(['Arsenal-Chelsea'])
  })
  it('no draw where there is none', () => {
    expect(picks('Celtics v Knicks\nResult\nDraw')).toEqual(['?'])
    expect(picks('Celtics v Knicks\nWinner\nCeltics 1.5')).toEqual(['Match Result: Celtics to win @ 1.5'])
  })
})

describe('a pasted bet: money', () => {
  const one = 'Arsenal v Chelsea\nResult\nArsenal\n2.00\n'
  it.each([
    ['Stake: R50', 50, 'R'], ['Stake £1,250.50', 1250.5, '£'], ['Total Stake\nR 1 000,00', 1000, 'R'], ['Wager: 20', 20, ''],
    ['Stake: R1,000', null, ''], ['Stake: R10\nTotal Stake: R20', null, ''], ['Free bet\nStake: R10', null, ''], ['Stake per line: R10', null, ''], ['3 x Doubles\nStake: R10', null, ''],
  ])('%j', (text, stake, currency) => {
    const r = read(one + text)
    expect([r.stake, r.currency]).toEqual([stake, currency])
    expect(r.notes.length).toBe(stake == null ? 1 : 0)
  })
  it('a total that the prices do not reach, or a count that differs, is pointed out', () => {
    expect(read(`${one}Total odds: 5.40`)).toMatchObject({ totalOdds: 5.4, notes: [expect.stringMatching(/multiply to 2\.00.*5\.40/)] })
    expect(read(`3 selections\n${one}`).notes).toEqual([expect.stringMatching(/says 3 selections, and 1 was found/)])
  })
  it('long and hostile text is cut and read quickly', () => {
    expect(read('x'.repeat(MAX_PASTE + 1)).tooLong).toBe(true)
    const t0 = performance.now()
    for (const s of ['a v b ', 'Over 2.5 ', '1 - ', 'Mon ', '( v ', 'total odds 1 ', 'a v b\n', '1,']) read(s.repeat(MAX_PASTE / s.length))
    expect(performance.now() - t0).toBeLessThan(5000)
  })
})

it('a pick of the person\'s own survives storage and is graded from the score', () => {
  const m = read('Arsenal v Chelsea\nTotal Goals\nOver 2.5').matches[0]
  const s = selectionFor(m.bets[0], m.found[0])
  const [leg] = sanitizeSlip({ legs: [s] }).legs
  expect(leg).toMatchObject({ tier: 'own', market: 'Total Goals', pick: 'Over 2.5', odds: null, backers: [] })
  expect(gradeSlipLeg(leg, partial({ ...m.found[0].match, result: { score: '2-1' } }))).toBe('won')
  expect(isFollowed(m.found[0])).toBe(true)
  expect(isFollowed({ ...m.found[0], match: { ...m.found[0].match, tips: [] } })).toBe(false)
})
