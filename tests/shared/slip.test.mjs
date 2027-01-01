import { describe, it, expect } from 'vitest'
import { slipSummary, legOdds, gradeSlipLeg, gradeSlip, slipStatus, sanitizeSlip, selectionKey, isValidOdds, isValidStake, DOUBLE_CHANCE, MAX_LEGS, DRAW_NO_BET, csPick, parseHandicap, legFactor, settleSlip, legSpec, parseDecimal } from '../../shared/slip.mjs'
import { selectionOptions, findSelection, findSelections, autoBuild, slipText, slipGroup, rankSelections, isResultLeg, RISK_TIERS, MARKET_FILTERS, matchFitsName, teamFits } from '../../shared/selections.mjs'
import { scoreMatrix, marketOutcome } from '../../shared/models/score-matrix.mjs'
import { tip, match, slate, partial } from '../fixtures.mjs'

const D = '2026-12-04'
/**
 * n open football matches: model result 60%, model Over 2.5 (prob), optional expert backing.
 * @param {number} n @param {{ overProb?: number, expertOn?: (i: number) => boolean, resultProb?: number }} [opts]
 */
function matches(n, { overProb = 0.7, expertOn = () => false, resultProb = 0.6 } = {}) {
  return Array.from({ length: n }, (_, i) => match({
    id: `m${i}`, home: `Home${i}`, away: `Away${i}`, kickoff: `1${i % 10}:00`,
    probs: { home: resultProb, draw: 0.2, away: Math.round((0.8 - resultProb) * 100) / 100 },
    tips: [
      tip('model', 'Match Result', `Home${i} to win`, { prob: resultProb, odds: 1.6, oddsKind: 'model-fair' }),
      tip('model', 'Total Goals', 'Over 2.5', { prob: overProb, odds: 1.4, oddsKind: 'model-fair' }),
      ...(expertOn(i) ? [tip('sm', 'Match Result', `Home${i} to win`)] : []),
    ],
  }))
}
const slateOf = (ms, sports = null) => slate(D, sports ?? [{ key: 'football', name: 'Football', matches: ms }])
const leg = (over = {}) => ({ date: D, sport: 'football', matchId: 'm', home: 'A', away: 'B', market: 'Match Result', pick: 'A to win', odds: 2, oddsKind: 'model-fair', prob: 0.5, backers: ['model'], tier: 'model', ...over })

describe('validation helpers', () => {
  it('bounds odds and stakes', () => {
    expect(isValidOdds(1.01)).toBe(true)
    expect(isValidOdds(1)).toBe(false)
    expect(isValidOdds(1001)).toBe(false)
    expect(isValidOdds(NaN)).toBe(false)
    expect(isValidStake(500)).toBe(true)
    expect(isValidStake(0)).toBe(false)
    expect(isValidStake(2_000_000)).toBe(false)
  })
  it('groups Double Chance separately and labels result legs', () => {
    expect(slipGroup(DOUBLE_CHANCE)).toBe(DOUBLE_CHANCE)
    expect(slipGroup('Total Goals')).toBe('Totals')
    expect(isResultLeg({ market: DOUBLE_CHANCE })).toBe(true)
    expect(isResultLeg({ market: 'Moneyline' })).toBe(true)
    expect(isResultLeg({ market: 'Total Goals' })).toBe(false)
  })
})

describe('selectionOptions', () => {
  it('A4: totals picks take the bookmaker Over/Under price and the goal-model chance', () => {
    const m = match({
      probsSource: 'market',
      totals: { line: 2.5, over: 1.9, under: 1.95, probs: { over: 0.506, under: 0.494 }, method: 'power', bookmakers: 3 },
      goals: { model: 'dc', lambda: 1.6, mu: 1.1, rho: -0.1, totalsAssumed: false },
      tips: [
        tip('sm', 'Total Goals', 'Over 2.5'), tip('sk', 'Total Goals', 'Under 3.5', { odds: 1.4, oddsKind: 'quoted' }),
        tip('sm', 'Both Teams To Score', 'Yes'),
      ],
    })
    const by = Object.fromEntries(selectionOptions(m, 'football', D).map((o) => [`${o.market}|${o.pick}`, o]))
    expect(by['Total Goals|Over 2.5']).toMatchObject({ odds: 1.9, oddsKind: 'bookmaker', probFrom: 'market-goals' })
    expect(by['Total Goals|Over 2.5'].prob).toBeCloseTo(0.5064, 4)
    expect(by['Total Goals|Under 3.5']).toMatchObject({ odds: 1.4, oddsKind: 'quoted' }) // no bookmaker price at that line
    expect(by['Both Teams To Score|Yes']).toMatchObject({ oddsKind: 'estimate', probFrom: 'market-goals' })
    expect(sanitizeSlip({ id: 's', name: 'n', createdAt: 1, legs: [{ ...by['Total Goals|Over 2.5'] }] }).legs[0].probFrom).toBe('market-goals')
  })
  it('lists each gradable pick once with its backers, best price and estimate', () => {
    const m = match({
      probsSource: 'market',
      tips: [
        tip('sm', 'Match Result', 'Arsenal to win'),
        tip('model', 'Match Result', 'Arsenal to win', { prob: 0.5, odds: 1.8, oddsKind: 'model-fair' }),
        tip('oddsapi', 'Match Result', 'Arsenal to win', { odds: 1.95, oddsKind: 'bookmaker' }),
        tip('model', 'Total Goals', 'Over 2.5', { prob: 0.6, odds: 1.5, oddsKind: 'model-fair' }),
        tip('sk', 'Total Goals', ' over 2.5', { odds: 1.7, oddsKind: 'quoted' }),
        tip('sm', 'Both Teams To Score', 'Yes'),
        tip('sm', 'Correct Score', '2-1'),
      ],
    })
    const opts = selectionOptions(m, 'football', D)
    const by = Object.fromEntries(opts.map((o) => [`${o.market}|${o.pick}`, o]))
    expect(by['Match Result|Arsenal to win']).toMatchObject({ backers: ['sm', 'model', 'oddsapi'], tier: 'agree', odds: 1.95, oddsKind: 'bookmaker', prob: 0.5, probFrom: 'market', group: 'Result' })
    // One option however the pick is capitalised; the quoted 1.7 beats the model's fair price.
    expect(by['Total Goals|Over 2.5']).toMatchObject({ odds: 1.7, oddsKind: 'quoted', tier: 'agree', backers: ['model', 'sk'] })
    expect(by['Total Goals|over 2.5']).toBeUndefined()
    expect(by['Both Teams To Score|Yes']).toMatchObject({ prob: null, odds: null, oddsKind: null, tier: 'expert' })
    // Published correct score: offered, flagged; no price or chance without market goal rates.
    expect(by['Correct Score|2-1']).toMatchObject({ highUncertainty: true, prob: null, odds: null, tier: 'expert', group: 'Correct score' })
    expect(by[`${DOUBLE_CHANCE}|Arsenal or Draw`]).toMatchObject({ prob: 0.75, odds: 1.33, oddsKind: 'estimate', tier: 'derived', probFrom: 'market', backers: [] })
    expect(by[`${DOUBLE_CHANCE}|Draw or Chelsea`].prob).toBe(0.5)
    expect(by[`${DOUBLE_CHANCE}|Arsenal or Chelsea`].prob).toBe(0.75)
    expect(by['Match Result|Arsenal to win'].key).toBe(`${D}|football|arsenal-vs-chelsea|Match Result|Arsenal to win`)
  })
  it('derives a price from the estimate when none is published, and skips Double Chance without a draw', () => {
    const m = match({ probs: { home: 0.7, draw: null, away: 0.3 }, tips: [tip('model', 'Moneyline', 'Arsenal to win')], kickoff: undefined })
    const opts = selectionOptions(m, 'basketball', D)
    expect(opts).toHaveLength(1)
    expect(opts[0]).toMatchObject({ odds: 1.43, oddsKind: 'estimate', prob: 0.7, probFrom: 'model', kickoff: null })
    expect(selectionOptions(match({ probs: null, tips: undefined }), 'football', D)).toEqual([])
  })
})

describe('finding selections', () => {
  const s = slateOf(matches(4, { expertOn: (i) => i === 2 }), null)
  it('finds a selection by key on the right slate only', () => {
    const key = `${D}|football|m1|Total Goals|Over 2.5`
    expect(findSelection(s, key)).toMatchObject({ home: 'Home1', pick: 'Over 2.5' })
    expect(findSelection(s, key.replace(D, '2026-12-03'))).toBeNull()
    expect(findSelection(s, `${D}|football|nope|Total Goals|Over 2.5`)).toBeNull()
    expect(findSelection(s, `${D}|football|m1|Total Goals|Over 9.5`)).toBeNull()
    expect(findSelection(null, key)).toBeNull()
    expect(findSelection(s, 42)).toBeNull()
  })
  it('filters by sport, team, market, chance, agreement and odds, best first', () => {
    expect(findSelections(s)[0]).toMatchObject({ matchId: 'm2', tier: 'agree' })
    expect(findSelections(s, { sport: 'basketball' })).toEqual([])
    const named = slateOf([...matches(2), match({ id: 'ars', home: 'Arsenal', away: 'Everton', tips: [tip('model', 'Match Result', 'Arsenal to win', { prob: 0.6 })] })])
    expect(new Set(findSelections(named, { team: 'everton' }).map((o) => o.matchId))).toEqual(new Set(['ars']))
    expect(findSelections(s, { market: 'totals' }).every((o) => o.group === 'Totals')).toBe(true)
    expect(findSelections(s, { market: 'double_chance' })).toHaveLength(12)
    expect(findSelections(s, { minProb: 0.75 }).every((o) => o.prob >= 0.75)).toBe(true)
    expect(findSelections(s, { agreement: 'agree' }).map((o) => o.matchId)).toEqual(['m2'])
    expect(findSelections(s, { agreement: 'expert' }).map((o) => o.matchId)).toEqual(['m2'])
    expect(findSelections(s, { minOdds: 1.5, maxOdds: 1.7 }).every((o) => o.odds >= 1.5 && o.odds <= 1.7)).toBe(true)
  })
  it('never offers settled matches', () => {
    const ms = matches(2)
    ms[0].result = { status: 'won', score: '1-0' }
    expect(new Set(findSelections(slateOf(ms)).map((o) => o.matchId))).toEqual(new Set(['m1']))
  })
  it('ranks ties by key so results are stable', () => {
    const a = { tier: 'model', prob: 0.5, key: 'a' }
    const b = { tier: 'model', prob: 0.5, key: 'b' }
    expect([b, a].sort(rankSelections)).toEqual([a, b])
    expect(rankSelections(partial({ tier: 'model', prob: null, key: 'a' }), partial({ tier: 'model', prob: null, key: 'a' }))).toBe(0)
  })
})

describe('slipSummary', () => {
  it('multiplies odds, prefers the user price, and calculates returns', () => {
    const legs = [leg({ matchId: 'a', odds: 2 }), leg({ matchId: 'b', odds: 1.5, userOdds: 1.6, prob: 0.6 })]
    const s = slipSummary({ legs, stake: 500 })
    expect(legOdds(legs[1])).toBe(1.6)
    expect(legOdds(leg({ userOdds: 0.5 }))).toBe(2)
    expect(s).toMatchObject({ legs: 2, combinedOdds: 3.2, stake: 500, returns: 1600, profit: 1100, userPriced: 1 })
    expect(s.chance).toBeCloseTo(0.3, 10)
    expect(s.warnings.map((w) => w.code)).toEqual(['estimated_prices'])
    expect(s.warnings[0].text).toMatch(/^1 of 2 prices/)
  })
  it('A5 / ALG-AC-03: same-match legs take the joint chance from the score matrix, not a product', () => {
    const goals = { lambda: 1.6, mu: 1.1, rho: -0.1 }
    const home = leg({ matchId: 'g', market: 'Match Result', pick: 'Arsenal to win', home: 'Arsenal', away: 'Chelsea', prob: 0.4777, odds: 2, goals })
    const over = leg({ matchId: 'g', market: 'Total Goals', pick: 'Over 2.5', home: 'Arsenal', away: 'Chelsea', prob: 0.5064, odds: 1.9, goals })
    const other = leg({ matchId: 'h', prob: 0.5, odds: 2 })
    const s = slipSummary({ legs: [home, over, other] })
    expect(s.chance).toBeCloseTo(0.2960 * 0.5, 4) // joint within the match, independent across matches
    expect(s.chanceMethod).toBe('joint')
    expect(s.warnings.find((w) => w.code === 'same_match').text).toMatch(/jointly/)
    // Double chance and BTTS legs map onto the matrix too.
    const dc = leg({ matchId: 'g', market: 'Double Chance', pick: 'Arsenal or Draw', home: 'Arsenal', away: 'Chelsea', prob: 0.75, goals })
    const btts = leg({ matchId: 'g', market: 'Both Teams To Score', pick: 'No', home: 'Arsenal', away: 'Chelsea', prob: 0.46, goals })
    expect(slipSummary({ legs: [dc, btts] }).chance).toBeGreaterThan(0)
    // Without a goal model for the match there is no honest joint chance: none is shown.
    const bare = slipSummary({ legs: [{ ...home, goals: undefined }, { ...over, goals: undefined }, other] })
    expect(bare.chance).toBeNull()
    expect(bare.warnings.find((w) => w.code === 'same_match').text).toMatch(/no estimated chance/i)
    // A leg the matrix cannot express (a whole line) also blocks the joint chance.
    expect(slipSummary({ legs: [home, { ...over, pick: 'Over 2' }] }).chance).toBeNull()
    // Different legs' goal snapshots must agree.
    expect(slipSummary({ legs: [home, { ...over, goals: { ...goals, lambda: 1.2 } }] }).chance).toBeNull()
  })
  it('A5: legs carry and keep an admissible goal-rate snapshot', () => {
    const m = match({ probsSource: 'market', goals: { model: 'dc', lambda: 1.6, mu: 1.1, rho: -0.1, totalsAssumed: false, sse: 0 }, tips: [tip('sm', 'Total Goals', 'Over 2.5')] })
    const [o] = selectionOptions(m, 'football', D)
    expect(o.goals).toEqual({ lambda: 1.6, mu: 1.1, rho: -0.1 })
    expect(selectionOptions(match({ ...m, goals: { ...m.goals, totalsAssumed: true } }), 'football', D)[0].goals).toBeUndefined()
    const clean = (goals) => sanitizeSlip({ legs: [{ ...leg(), goals }] }).legs[0].goals
    expect(clean({ lambda: 1.6, mu: 1.1, rho: -0.1 })).toEqual({ lambda: 1.6, mu: 1.1, rho: -0.1 })
    expect(clean({ lambda: 1.6, mu: 1.1 })).toEqual({ lambda: 1.6, mu: 1.1, rho: 0 })
    for (const bad of [{ lambda: -1, mu: 1 }, { lambda: 1.6, mu: 1.1, rho: 5 }, { lambda: 99, mu: 1 }, 'x', { lambda: 1, mu: 1, rho: 'a' }]) expect(clean(bad)).toBeUndefined()
  })
  it('A5: implied chance, risk band, 1 in N and the compounded margin', () => {
    const s = slipSummary({ legs: [leg({ matchId: 'a', odds: 2, prob: 0.6, oddsKind: 'bookmaker' }), leg({ matchId: 'b', odds: 2, prob: 0.5, oddsKind: 'quoted' })] })
    expect(s.chanceMethod).toBe('independent')
    expect(s.impliedChance).toBeCloseTo(0.25, 12)
    expect(s.riskBand).toBe('25–50%')
    expect(s.oneInN).toBe(3)
    expect(s.compoundedMargin).toBeCloseTo(1 - 0.95 ** 2, 12) // at the stated 5 % per leg
    expect(s.marginPerLeg).toBe(0.05)
    const e = slipSummary({ legs: [leg({ matchId: 'a', odds: null, prob: null })] })
    expect(e).toMatchObject({ impliedChance: null, riskBand: null, oneInN: null })
  })
  it('legs of one match have no price-implied chance, unless the bookmaker gave one price for the bet (iteration 179)', () => {
    const legs = [leg({ matchId: 'a', userOdds: 2 }), leg({ matchId: 'a', market: 'Total Goals', pick: 'Over 2.5', userOdds: 2 }), leg({ matchId: 'b', userOdds: 2 })]
    expect(slipSummary({ legs }).impliedChance).toBeNull()
    expect(slipSummary({ legs, totalOdds: 5 }).impliedChance).toBeCloseTo(0.2, 12)
    expect(slipSummary({ legs: legs.slice(1) }).impliedChance).toBeCloseTo(0.25, 12)
  })
  it('B-1: fair prices carry no bookmaker margin and imply nothing of their own', () => {
    const fair = [leg({ matchId: 'a' }), leg({ matchId: 'b', oddsKind: 'estimate' })]
    expect(slipSummary({ legs: fair })).toMatchObject({ bookPriced: 0, impliedChance: null, compoundedMargin: null })
    const mixed = slipSummary({ legs: [{ ...fair[0], userOdds: 1.9 }, fair[1]] })
    expect(mixed.bookPriced).toBe(1)
    expect(mixed.compoundedMargin).toBeCloseTo(0.05, 12)
    expect(mixed.impliedChance).toBeCloseTo(1 / (1.9 * 2), 12)
  })
  it('rounds returns from the unrounded product', () => {
    const s = slipSummary({ legs: [leg({ matchId: 'a', odds: 1.33 }), leg({ matchId: 'b', odds: 1.33 }), leg({ matchId: 'c', odds: 1.33 })], stake: 10 })
    expect(s.combinedOdds).toBe(2.35)
    expect(s.returns).toBe(23.53)
  })
  it('warns about unpriced legs and same-match legs, and has no return without a valid stake', () => {
    // A to win and Over 2.5 can both win, but there is no goal model to price them jointly.
    const s = slipSummary({ legs: [leg({ odds: null, oddsKind: null }), leg({ market: 'Total Goals', pick: 'Over 2.5', oddsKind: 'bookmaker', prob: null })], stake: -1 })
    expect(s).toMatchObject({ combinedOdds: null, returns: null, profit: null, stake: null, chance: null })
    expect(s.warnings.map((w) => w.code)).toEqual(['same_match', 'unpriced'])
    expect(s.warnings[0].text).toMatch(/^1 match has/)
    expect(slipSummary().legs).toBe(0)
    const two = slipSummary({ legs: [leg(), leg({ pick: 'x' }), leg({ matchId: 'n' }), leg({ matchId: 'n', pick: 'y' }), leg({ matchId: 'z', odds: null }), leg({ matchId: 'q', odds: null })] })
    expect(two.warnings[0].text).toMatch(/^2 matches have/)
    expect(two.warnings[1].text).toMatch(/^2 selections have/)
  })

  it('legs of one match that cannot all win give a chance of 0 and a contradiction warning, with or without a model', () => {
    const clash = slipSummary({ legs: [leg(), leg({ pick: 'Draw', prob: 0.3 }), leg({ matchId: 'n', prob: 0.6 })] })
    expect(clash.chance).toBe(0)
    expect(clash.warnings.map((w) => w.code)).toEqual(['contradiction', 'estimated_prices'])
    expect(clash.warnings[0].text).toBe('A v B: A to win and Draw cannot all win on any final score, so this accumulator cannot win.')
    // Under 1.5 with Over 2.5; Double Chance "A or draw" with B to win.
    expect(slipSummary({ legs: [leg({ market: 'Total Goals', pick: 'Under 1.5' }), leg({ market: 'Total Goals', pick: 'Over 2.5' })] }).chance).toBe(0)
    expect(slipSummary({ legs: [leg({ market: DOUBLE_CHANCE, pick: 'A or Draw' }), leg({ pick: 'B to win' })] }).chance).toBe(0)
    // Compatible legs on one match are not called a contradiction.
    const ok = slipSummary({ legs: [leg(), leg({ market: 'Total Goals', pick: 'Over 1.5' })] })
    expect(ok.warnings.map((w) => w.code)).toEqual(['same_match', 'estimated_prices'])
    expect(ok.chance).toBeNull()
  })
})

describe('grading', () => {
  /** @type {(score?: string, over?: object) => import('../../shared/slip.mjs').SlipMatch} */
  const m = (score, over = {}) => partial({ home: 'A', away: 'B', result: { status: 'settled', score }, ...over })
  it('grades result, totals, BTTS and Double Chance legs from the score', () => {
    expect(gradeSlipLeg(leg(), m('2-1'))).toBe('won')
    expect(gradeSlipLeg(leg(), m('0-1'))).toBe('lost')
    expect(gradeSlipLeg(leg({ market: 'Total Goals', pick: 'Over 2.5' }), m('2-1'))).toBe('won')
    expect(gradeSlipLeg(leg({ market: 'Both Teams To Score', pick: 'No' }), m('2-1'))).toBe('lost')
    expect(gradeSlipLeg(leg({ market: DOUBLE_CHANCE, pick: 'A or Draw' }), m('1-1'))).toBe('won')
    expect(gradeSlipLeg(leg({ market: DOUBLE_CHANCE, pick: 'Draw or B' }), m('2-0'))).toBe('lost')
    expect(gradeSlipLeg(leg({ market: DOUBLE_CHANCE, pick: 'A or B' }), m('0-3'))).toBe('won')
    expect(gradeSlipLeg(leg({ market: DOUBLE_CHANCE, pick: 'A or C' }), m('0-3'))).toBe('void')
  })
  it('is pending without a result or score, and void for a void match', () => {
    expect(gradeSlipLeg(leg(), undefined)).toBe('pending')
    expect(gradeSlipLeg(leg(), partial({ home: 'A', away: 'B' }))).toBe('pending')
    expect(gradeSlipLeg(leg(), m(undefined, { result: { status: 'void' } }))).toBe('void')
    expect(gradeSlipLeg(leg(), m('postponed'))).toBe('pending')
  })
  it('combines leg grades into a slip status', () => {
    expect(slipStatus([])).toBe('pending')
    expect(slipStatus(['won', 'pending'])).toBe('pending')
    expect(slipStatus(['won', 'lost', 'pending'])).toBe('lost')
    expect(slipStatus(['won', 'void'])).toBe('won')
    expect(slipStatus(['void', 'void'])).toBe('void')
  })
  it('grades a slip against the slates it was built from', () => {
    const ms = matches(2)
    ms[0].result = { status: 'won', score: '2-0' }
    const s = slateOf(ms)
    const legs = [findSelection(s, `${D}|football|m0|Match Result|Home0 to win`), leg({ date: '2026-01-01' })]
    expect(gradeSlip({ legs }, new Map([[D, s]]))).toEqual({ status: 'pending', grades: ['won', 'pending'] })
    expect(gradeSlip({}, new Map())).toEqual({ status: 'pending', grades: [] })
  })
})

describe('autoBuild', () => {
  it('builds one leg per match, mixing markets, at the risk level', () => {
    const s = slateOf(matches(10, { expertOn: (i) => i < 2 }))
    const { legs } = autoBuild(s, { legs: 4, risk: 'balanced' })
    expect(legs).toHaveLength(4)
    expect(new Set(legs.map((l) => l.matchId)).size).toBe(4)
    expect(legs.slice(0, 2).every((l) => l.tier === 'agree')).toBe(true)
    const groups = [...legs].reduce((/** @type {Record<string, number>} */ g, l) => ({ ...g, [l.group]: (g[l.group] || 0) + 1 }), {})
    expect(Math.max(...Object.values(groups))).toBeLessThanOrEqual(2)
    const p = [...legs].reduce((/** @type {number} */ x, l) => x * l.prob, 1)
    expect(p >= RISK_TIERS.balanced.min && p <= RISK_TIERS.balanced.max).toBe(true)
  })
  it('honours a market filter without the mixing cap, and clamps the size', () => {
    const s = slateOf(matches(3))
    expect(autoBuild(s, { legs: 3, market: 'totals' }).legs.every((l) => l.group === 'Totals')).toBe(true)
    expect(autoBuild(s, { legs: 0, market: 'totals' }).legs).toHaveLength(1)
    expect(autoBuild(s, { legs: 99 }).error).toMatch(/^Only \d+ matches/)
  })
  // Live 2026-12-14: no leg had an estimated chance (model off, no bookmaker prices), so
  // every build the assistant tried failed with "Only 0 matches have a selection that fits".
  it('with no estimated chances, builds from the picks most expert sources back, chance unknown', () => {
    const tips = (srcs, pick) => srcs.map((src) => tip(src, 'Match Result', pick))
    const s = slate('2026-12-14', [{ key: 'football', name: 'Football', matches: [
      match({ id: 'one', home: 'Onetown', away: 'Twotown', kickoff: '12:00', probs: null, tips: tips(['sa'], 'Onetown to win') }),
      // Four sources, two spellings of one team: one outcome backed by four.
      match({ id: 'juv', home: 'Juventus', away: 'Monza', kickoff: '19:45', probs: null, tips: [...tips(['sm', 'sk'], 'Juventus to win'), ...tips(['sa', 'sv'], 'Juventus FC to win')] }),
      match({ id: 'ben', home: 'Benfica', away: 'Braga', kickoff: '20:15', probs: null, tips: [...tips(['sm', 'sk', 'sa'], 'Benfica to win'), tip('sm', 'Total Goals', 'Over 2.5'), tip('sk', 'Total Goals', 'Over 2.5')] }),
      match({ id: 'cs', home: 'Csville', away: 'Dstown', kickoff: '10:00', probs: null, tips: [tip('sm', 'Correct Score', '1-0'), tip('sk', 'Correct Score', '1-0'), tip('sa', 'Correct Score', '1-0')] }),
    ] }])
    const out = autoBuild(s, { legs: 2 })
    expect(out.unestimated).toBe(true)
    // Juventus first (four sources over two spellings); markets mixed as usual (two legs: at
    // most one result pick), so Benfica's leg is its two-source Over 2.5.
    expect(out.legs.map((l) => l.matchId)).toEqual(['juv', 'ben'])
    expect(out.legs[0].pick).toMatch(/^Juventus/)
    expect(out.legs[1].pick).toBe('Over 2.5')
    // One market asked for: no mixing cap, best-backed first.
    const three = autoBuild(s, { legs: 3, market: 'result' })
    expect(three.legs.map((l) => l.matchId)).toEqual(['juv', 'ben', 'one'])
    expect(three.legs.some((l) => l.market === 'Correct Score')).toBe(false) // never chosen automatically
    // A risk band or an odds or chance limit needs real numbers: still refused.
    expect(autoBuild(s, { legs: 2, risk: 'balanced' }).error).toMatch(/^Only 0 matches/)
    expect(autoBuild(s, { legs: 2, minTotalOdds: 3 }).error).toMatch(/^Only 0 matches/)
    expect(autoBuild(s, { legs: 2, minProb: 0.5 }).error).toMatch(/^Only 0 matches/)
    expect(autoBuild(s, { legs: 5 }).error).toMatch(/^Only 0 matches/)
  })
  it('explains when not enough matches qualify', () => {
    const out = autoBuild(slateOf(matches(3)), { legs: 5, risk: 'conservative', market: 'result', sport: 'football' })
    expect(out.legs).toEqual([])
    expect(out.available).toBe(3)
    expect(out.error).toBe('Only 3 matches have a selection that fits (an estimated chance, market result, sport football).')
    expect(autoBuild(slateOf(matches(3)), { legs: 2, minProb: 0.9 }).error).toBe('Only 0 matches have a selection that fits (estimated chance at least 90%).')
  })
  // Each match offers double chance 0.8 (two), draw no bet 0.75 / 0.25, Over 2.5 0.7, the
  // result 0.6 and the outsider's double chance 0.4. Expected values are worked by hand.
  it('ALG-AC-07 risk levels are bands of the combined estimated chance, not per-leg minima', () => {
    const s = slateOf(matches(12))
    const prob = (o) => o.legs.reduce((x, l) => x * l.prob, 1)
    expect(RISK_TIERS).toEqual({ conservative: { min: 0.25, max: 1, label: '≥ 25%' }, balanced: { min: 0.1, max: 0.25, label: '10–25%' }, bold: { min: 0.02, max: 0.1, label: '2–10%' } })
    // Conservative, 3 legs: the likeliest legs, 0.8 · 0.8 · 0.75 = 0.48, already in the band.
    const c = autoBuild(s, { legs: 3, risk: 'conservative' })
    expect(prob(c)).toBeCloseTo(0.48, 12)
    expect(c).toMatchObject({ band: '25–50%' })
    expect(c.combinedProb).toBeCloseTo(0.48, 12)
    // Balanced, 4 legs: likeliest 0.8² · 0.75² = 0.36 is above 25 %; one 0.8 leg becomes 0.4 → 0.18.
    const b = autoBuild(s, { legs: 4, risk: 'balanced' })
    expect(prob(b)).toBeCloseTo(0.18, 12)
    expect(b.legs.map((l) => l.prob).sort()).toEqual([0.4, 0.75, 0.75, 0.8])
    // Bold, 6 legs: lands in 2–10 %.
    const bo = prob(autoBuild(s, { legs: 6, risk: 'bold' }))
    expect(bo >= 0.02 && bo <= 0.1).toBe(true)
    // Without a level: the likeliest legs, no band.
    expect(prob(autoBuild(s, { legs: 3 }))).toBeCloseTo(0.48, 12)
  })
  it('says how near the nearest combination came, and which way to move', () => {
    const s = slateOf(matches(12))
    // Twelve legs, at most six per market: 0.8^6 · 0.75^6 = 0.0467 is the most likely possible.
    expect(autoBuild(s, { legs: 12, risk: 'conservative' })).toEqual({ legs: [], available: 12, error: 'No 12-selection combination has an estimated combined chance in the conservative band (≥ 25%); the nearest is 4.7%, less likely than the band. Fewer selections, or a bolder level, would fit.' })
    // One leg can be no less likely than 0.25, above the bold band.
    expect(autoBuild(s, { legs: 1, risk: 'bold' }).error).toBe('No 1-selection combination has an estimated combined chance in the bold band (2–10%); the nearest is 25%, more likely than the band. More selections, or a more conservative level, would fit.')
  })
  it('legs without a probability estimate are never chosen automatically', () => {
    const ms = matches(2)
    const unpriced = match({ id: 'u', home: 'U', away: 'V', probs: null, tips: [tip('sm', 'Match Result', 'U to win')] })
    const s = slateOf([...ms, unpriced])
    expect(findSelections(s, {}).some((o) => o.matchId === 'u')).toBe(true)
    expect(autoBuild(s, { legs: 3 }).error).toBe('Only 2 matches have a selection that fits (an estimated chance).')
  })
  it('swaps legs to reach an odds window, or says how close it got', () => {
    // Each match offers Over 2.5 @1.4 (70%) and the result @1.6 (60%); DC @ ~1.25.
    const s = slateOf(matches(6))
    const low = autoBuild(s, { legs: 3, market: 'any', maxTotalOdds: 2.2 })
    expect(low.error).toBeUndefined()
    // Odds ≤ 2.2 imply a chance far above the bold band's 10 %: the band is reported, not ignored.
    expect(autoBuild(s, { legs: 3, risk: 'bold', maxTotalOdds: 2.2 }).error).toMatch(/^No 3-selection combination has an estimated combined chance in the bold band/)
    expect([...low.legs].reduce((/** @type {number} */ p, l) => p * l.odds, 1)).toBeLessThanOrEqual(2.2)
    const high = autoBuild(s, { legs: 3, risk: 'bold', minTotalOdds: 4 })
    expect([...high.legs].reduce((/** @type {number} */ p, l) => p * l.odds, 1)).toBeGreaterThanOrEqual(4)
    const impossible = autoBuild(s, { legs: 2, risk: 'bold', minTotalOdds: 100 })
    expect(impossible.error).toMatch(/^No 2-selection combination found with combined odds 100–… in the bold band; the closest was [\d.]+\.$/)
    expect(autoBuild(s, { legs: 2, maxTotalOdds: 1.01 }).error).toMatch(/…–1.01/)
  })
})

describe('slipText and sanitizeSlip', () => {
  it('writes a plain-text slip with prices and returns', () => {
    const text = slipText({ legs: [leg({ userOdds: 2.5 }), leg({ matchId: 'x', odds: null })], stake: 10 }, { currency: 'R' })
    expect(text).toBe('BetPredict accumulator — 2 selections\n1. A v B: Match Result — A to win @ 2.50\n2. A v B: Match Result — A to win\nAn estimate, not a guarantee. 18+.')
    expect(slipText({ legs: [leg()], stake: 10 }, { currency: 'R' })).toBe('BetPredict accumulator — 1 selection, combined odds 2.00\n1. A v B: Match Result — A to win @ 2.00\nStake R10.00 → potential return R20.00\nCombined odds multiply the prices as if the selections were independent. An estimate, not a guarantee. 18+.')
    expect(slipText({ legs: [leg()] })).not.toContain('Stake')
    expect(slipText({ legs: [leg({ odds: null })] }).split('\n').at(-1)).toBe('An estimate, not a guarantee. 18+.') // no combined odds: still the warning (iteration 179)
  })
  it('keeps known fields with bounded values only', () => {
    const raw = {
      stake: 50, currency: 'R', extra: 'x',
      legs: [
        { ...leg({ userOdds: 3, prob: 0.4, probFrom: 'market', backers: ['sm', 5], tier: 'agree' }), injected: true },
        { ...leg({ matchId: 'y'.repeat(300), odds: 0.5, oddsKind: 'made-up', prob: 1.5, tier: 'nope', probFrom: 'x', userOdds: 'a' }), backers: 'sm' },
        null, { market: 'x' }, 'junk',
      ],
    }
    const out = sanitizeSlip(raw)
    expect(out.stake).toBe(50)
    expect(out.currency).toBe('R')
    expect(out).not.toHaveProperty('extra')
    expect(out.legs).toHaveLength(2)
    expect(out.legs[0]).not.toHaveProperty('injected')
    expect(out.legs[0]).toMatchObject({ userOdds: 3, prob: 0.4, probFrom: 'market', backers: ['sm'], tier: 'agree', key: selectionKey(out.legs[0]) })
    expect(out.legs[1]).toMatchObject({ odds: null, oddsKind: null, prob: null, tier: 'model', probFrom: null, userOdds: null, backers: [] })
    expect(out.legs[1].matchId).toHaveLength(200)
    expect(sanitizeSlip({ legs: Array.from({ length: 40 }, (_, i) => leg({ matchId: `m${i}` })), stake: 0, currency: '¥' })).toMatchObject({ stake: null, currency: '' })
    expect(sanitizeSlip({ legs: Array.from({ length: 40 }, (_, i) => leg({ matchId: `m${i}` })) }).legs).toHaveLength(MAX_LEGS)
    expect(sanitizeSlip(undefined)).toEqual({ legs: [], stake: null, currency: '' })
  })
})

describe('B13 markets', () => {
  const GOALS = { lambda: 1.6, mu: 1.1, rho: -0.05, totalsAssumed: false }
  const settled = (score) => match({ result: { status: 'won', score } })

  it('MKT-01 Draw No Bet is derived from the strip, labelled estimate, and graded with a draw void', () => {
    const m = match({ probsSource: 'market', probs: { home: 0.5, draw: 0.25, away: 0.25 }, tips: [] })
    const by = Object.fromEntries(selectionOptions(m, 'football', D).map((o) => [`${o.market}|${o.pick}`, o]))
    // 0.5 / (0.5 + 0.25) = 0.667: the chance Arsenal win if the match is not drawn; fair price 1.5.
    expect(by[`${DRAW_NO_BET}|Arsenal`]).toMatchObject({ prob: 0.67, odds: 1.49, oddsKind: 'estimate', tier: 'derived', probFrom: 'market', group: DRAW_NO_BET })
    expect(by[`${DRAW_NO_BET}|Chelsea`]).toMatchObject({ prob: 0.33, odds: 3.03 })
    expect(selectionOptions(match({ probs: { home: 0.7, draw: null, away: 0.3 }, tips: [] }), 'basketball', D).filter((o) => o.market === DRAW_NO_BET)).toEqual([])
    const leg = { ...by[`${DRAW_NO_BET}|Arsenal`] }
    expect(['2-1', '1-1', '0-1'].map((sc) => gradeSlipLeg(leg, settled(sc)))).toEqual(['won', 'void', 'lost'])
    expect(gradeSlipLeg({ ...leg, pick: 'Somebody' }, settled('1-0'))).toBe('void')
    expect(isResultLeg(leg)).toBe(true)
    expect(MARKET_FILTERS.draw_no_bet).toBe(DRAW_NO_BET)
    // A drawn DNB leg counts as 1.00 in the slip.
    expect(settleSlip({ stake: 10, legs: [leg, { odds: 2 }] }, ['void', 'won'])).toEqual({ status: 'won', returns: 20, profit: 10 })
  })

  it('MKT-02 correct score: only when published, flagged high uncertainty, priced from the goal model when it exists, never auto-built', () => {
    expect(['2-1', '2 - 1', '2:1', ' 10-0 '].map(csPick)).toEqual(['2-1', '2-1', '2-1', '10-0'])
    expect([csPick('Arsenal 2-1'), csPick(''), csPick(null)]).toEqual([null, null, null])
    const m = match({ goals: GOALS, tips: [tip('sm', 'Correct Score', '2-1'), tip('sm', 'Correct Score', 'Arsenal win')] })
    const opts = selectionOptions(m, 'football', D).filter((o) => o.group === 'Correct score')
    expect(opts).toHaveLength(1) // only a parseable published score; none is invented
    const want = marketOutcome(scoreMatrix(1.6, 1.1, -0.05), { market: 'cs', pick: '2-1' })
    expect(opts[0]).toMatchObject({ highUncertainty: true, probFrom: 'market-goals', oddsKind: 'estimate', prob: Math.round(want.win * 1000) / 1000, odds: Math.round(want.fairOdds * 100) / 100 })
    expect(['2-1', '1-2', '0-0'].map((sc) => gradeSlipLeg(opts[0], settled(sc)))).toEqual(['won', 'lost', 'lost'])
    // The automatic builder never picks it, even when it is the only selection.
    const only = slate(D, [{ key: 'football', name: 'Football', matches: [match({ id: 'x', probs: null, goals: GOALS, tips: [tip('sm', 'Correct Score', '1-1')] })] }])
    expect(findSelections(only, { market: 'correct_score' })).toHaveLength(1)
    expect(autoBuild(only, { legs: 1, risk: 'bold', minProb: 0 }).legs).toEqual([])
  })

  it('MKT-03 Asian handicap: only with a published line, priced from the goal model, graded with half and quarter lines', () => {
    expect(parseHandicap('Arsenal -1.5', 'Arsenal', 'Chelsea')).toEqual({ side: 'home', line: -1.5 })
    expect(parseHandicap('Chelsea +0.25', 'Arsenal', 'Chelsea')).toEqual({ side: 'away', line: 0.25 })
    expect(parseHandicap('Arsenal 0', 'Arsenal', 'Chelsea')).toEqual({ side: 'home', line: 0 })
    expect(parseHandicap('Arsenal -0.5, -1', 'Arsenal', 'Chelsea')).toEqual({ side: 'home', line: -0.75 })
    for (const bad of ['Arsenal', 'Arsenal -1.3', 'Leeds -1', 'Arsenal -0.5, -2', 'Arsenal -12']) expect([bad, parseHandicap(bad, 'Arsenal', 'Chelsea')]).toEqual([bad, null])

    const m = match({ goals: GOALS, tips: [tip('sk', 'Asian Handicap', 'Arsenal -0.75', { odds: 2.05, oddsKind: 'quoted' }), tip('sk', 'Asian Handicap', 'Chelsea +1')] })
    const opts = Object.fromEntries(selectionOptions(m, 'football', D).filter((o) => o.group === 'Asian handicap').map((o) => [o.pick, o]))
    expect(opts['Arsenal -0.75']).toMatchObject({ odds: 2.05, oddsKind: 'quoted', probFrom: 'market-goals' })
    expect(opts['Arsenal -0.75'].highUncertainty).toBeUndefined()
    const o = marketOutcome(scoreMatrix(1.6, 1.1, -0.05), { market: 'ah', pick: 'away', line: 1 })
    expect(opts['Chelsea +1']).toMatchObject({ oddsKind: 'estimate', odds: Math.round(o.fairOdds * 100) / 100, prob: Math.round((o.win / (o.win + o.lose)) * 1000) / 1000 })
    // Without goal rates: offered at the published price only, with no chance.
    const bare = selectionOptions(match({ tips: [tip('sk', 'Asian Handicap', 'Arsenal -1')] }), 'football', D).find((x) => x.group === 'Asian handicap')
    expect(bare).toMatchObject({ prob: null, odds: null })
    expect(selectionOptions(match({ tips: [tip('sk', 'Handicap', 'Arsenal -1')] }), 'football', D).some((x) => x.market === 'Handicap')).toBe(false)

    // Grading, home −0.75 (= half on −0.5, half on −1): win by 2 → won; by 1 → half won; draw → lost.
    const leg = { ...opts['Arsenal -0.75'] }
    expect(['3-1', '2-1', '1-1', '0-2'].map((sc) => gradeSlipLeg(leg, settled(sc)))).toEqual(['won', 'half-won', 'lost', 'lost'])
    // Away +0.25 (half on 0, half on +0.5): draw → half won; lose by 1 → lost. Away −0.25: draw → half lost.
    const away = (line) => ({ market: 'Asian Handicap', pick: `Chelsea ${line}`, home: 'Arsenal', away: 'Chelsea' })
    expect(['1-1', '1-0', '0-1'].map((sc) => gradeSlipLeg(away('+0.25'), settled(sc)))).toEqual(['half-won', 'lost', 'won'])
    expect(gradeSlipLeg(away('-0.25'), settled('2-2'))).toBe('half-lost')
    expect(gradeSlipLeg(away('-1'), settled('0-1'))).toBe('void') // whole line, exact margin: push
    expect(gradeSlipLeg(away('nonsense'), settled('0-1'))).toBe('void')
    expect(legSpec(away('+1.5'))).toEqual({ market: 'ah', pick: 'away', line: 1.5 })
  })

  it('half results pay as bookmakers do: a half win pays (odds + 1) / 2, a half loss refunds half', () => {
    expect([legFactor('won', 2), legFactor('half-won', 2), legFactor('void', 2), legFactor('half-lost', 2), legFactor('lost', 2)]).toEqual([2, 1.5, 1, 0.5, 0])
    const legs = [{ odds: 2 }, { odds: 1.9 }]
    expect(settleSlip({ stake: 10, legs }, ['half-won', 'won'])).toEqual({ status: 'won', returns: 28.5, profit: 18.5 })
    expect(settleSlip({ stake: 10, legs }, ['half-lost', 'won'])).toEqual({ status: 'won', returns: 9.5, profit: -0.5 })
    expect(settleSlip({ stake: 10, legs }, ['half-lost', 'void'])).toEqual({ status: 'lost', returns: 5, profit: -5 })
    expect(settleSlip({ stake: 10, legs }, ['half-won', 'lost'])).toEqual({ status: 'lost', returns: 0, profit: -10 })
    expect(slipStatus(['half-won', 'pending'])).toBe('pending')
    expect(settleSlip({ stake: 10, legs: [{ odds: null }] }, ['half-won'])).toEqual({ status: 'won', returns: null, profit: null })
  })
})

describe('TRK-03 outcome history by status and category', () => {
  it('counts each status overall and per category; the win rate leaves out void, cashed and pending', async () => {
    const { outcomeHistory, accaCategories, CATEGORY_LABELS } = await import('../../shared/bet-history.mjs')
    const leg = (date) => ({ date })
    const sat = '2026-12-05' // a Saturday
    const items = [
      { status: 'won', categories: accaCategories({ legs: [leg(sat), leg(sat)] }) }, // low-leg, daily, weekend, custom
      { status: 'lost', categories: accaCategories({ legs: [leg('2026-12-03'), leg('2026-12-04')] }) }, // low-leg, custom
      { status: 'won', categories: accaCategories({ legs: Array(6).fill(leg('2026-12-04')), source: 'betpredict' }) }, // medium, daily, betpredict
      { status: 'void', categories: ['low-leg', 'custom'] },
      { status: 'cashed', categories: ['high-variance', 'custom'] },
      { status: 'pending', categories: ['high-variance', 'custom'] },
    ]
    const h = outcomeHistory(items)
    expect(h.overall).toEqual({ total: 6, won: 2, lost: 1, void: 1, cashed: 1, pending: 1, settled: 3, winRate: 66.7 })
    const by = Object.fromEntries(h.byCategory.map((r) => [r.key, r]))
    expect(h.byCategory.map((r) => r.key)).toEqual(['low-leg', 'medium', 'high-variance', 'daily', 'weekend', 'custom', 'betpredict']) // fixed order
    expect(by['low-leg']).toMatchObject({ total: 3, won: 1, lost: 1, void: 1, settled: 2, winRate: 50, label: CATEGORY_LABELS['low-leg'] })
    expect(by['high-variance']).toMatchObject({ total: 2, cashed: 1, pending: 1, settled: 0, winRate: null })
    expect(by.weekend).toMatchObject({ total: 1, won: 1, winRate: 100 })
    expect(by.custom).toMatchObject({ total: 5, won: 1, lost: 1 })
    expect(by.betpredict).toMatchObject({ total: 1, won: 1 })
    expect(outcomeHistory([])).toEqual({ overall: { total: 0, won: 0, lost: 0, void: 0, cashed: 0, pending: 0, settled: 0, winRate: null }, byCategory: [] })
  })
})

describe('CALC: the TEST.md §3.2 vectors, exactly', () => {
  const L = (matchId, odds) => leg({ matchId, odds })
  it('CALC-01 legs 1.50, 2.00, 1.80 → combined odds 5.40', () => {
    expect(slipSummary({ legs: [L('a', 1.5), L('b', 2), L('c', 1.8)] }).combinedOdds).toBe(5.4)
  })
  it('CALC-02 combined 5.40 with stake 500 → return 2700.00, profit 2200.00', () => {
    expect(slipSummary({ legs: [L('a', 1.5), L('b', 2), L('c', 1.8)], stake: 500 })).toMatchObject({ returns: 2700, profit: 2200 })
  })
  it('CALC-03 the return comes from the unrounded product: 1.33³ × 10 = 23.53 (not 2.35 × 10 = 23.50)', () => {
    const s = slipSummary({ legs: [L('a', 1.33), L('b', 1.33), L('c', 1.33)], stake: 10 })
    expect([s.combinedOdds, s.returns]).toEqual([2.35, 23.53])
    expect(Math.round(2.35 * 10 * 100) / 100).toBe(23.5) // what the rounded product would have given
  })
  it('CALC-08 copied text: R2,700.00-style money and the independence note', async () => {
    const { fmtMoney } = await import('../../shared/slip.mjs')
    const { INDEPENDENCE_NOTE } = await import('../../shared/selections.mjs')
    const text = slipText({ legs: [L('a', 1.5), L('b', 2), L('c', 1.8)], stake: 500 }, { currency: 'R' })
    expect(text).toContain('combined odds 5.40')
    expect(text).toContain('Stake R500.00 → potential return R2,700.00')
    expect(text.split('\n').at(-1)).toBe(INDEPENDENCE_NOTE)
    expect([fmtMoney(1234567.891, '£'), fmtMoney(0), fmtMoney(null, 'R'), fmtMoney(NaN)]).toEqual(['£1,234,567.89', '0.00', '—', '—'])
    expect(slipText({ legs: [] })).not.toContain(INDEPENDENCE_NOTE) // nothing to multiply
    expect(slipText({ legs: [L('a', 1.5), L('b', null)] })).not.toContain(INDEPENDENCE_NOTE) // an unpriced leg: no combined odds
  })
})

describe('unsourcedLegs (2026-12-14)', () => {
  it('lists unsettled legs whose match was checked and has no result source, also by a former id', async () => {
    const { unsourcedLegs } = await import('../../shared/selections.mjs')
    const m = (id, rs, extra = {}) => ({ id, home: id, away: 'X', ...(rs === undefined ? {} : { resultSource: rs }), ...extra })
    const s = { slateDate: '2026-12-14', sports: [{ key: 'football', matches: [m('a', { provider: null }), m('b', { provider: 'Statarea' }), m('c', undefined), m('d', { provider: null }, { result: { status: 'won' } }), m('e', { provider: null }, { formerIds: ['old-e'] })] }] }
    const leg = (matchId) => ({ date: '2026-12-14', sport: 'football', matchId })
    const out = unsourcedLegs({ legs: ['a', 'b', 'c', 'd', 'old-e', 'zz'].map(leg) }, new Map([['2026-12-14', s]]))
    expect(out.map((l) => l.matchId)).toEqual(['a', 'old-e'])
    expect(unsourcedLegs({ legs: [leg('a')] }, new Map())).toEqual([])
  })
})

describe('parseDecimal', () => {
  it('reads a decimal point or a decimal comma, and refuses anything it would have to guess', () => {
    expect(parseDecimal('1.85')).toBe(1.85)
    expect(parseDecimal(' 10,50 ')).toBe(10.5)
    expect(parseDecimal('250')).toBe(250)
    expect(parseDecimal('0')).toBe(0)
    for (const bad of ['', ' ', '1,000', '12,500', '1.000,50', '1,000.50', '1.2.3', '-5', '1e3', 'abc', '1,', ',5', null, undefined]) expect(parseDecimal(bad)).toBeNull()
  })
})

describe('matchFitsName / teamFits', () => {
  const m = { home: 'Hull City', away: 'Spurs' }
  it('takes either order and a short or full team name; a pair that is not the fixture does not fit', () => {
    for (const q of ['Hull v Spurs', 'tottenham vs hull', 'Tottenham Hotspur', 'hull', 'Hull City - Spurs']) expect(matchFitsName(m, q), q).toBe(true)
    for (const q of ['Arsenal', 'Hull v Arsenal', '']) expect(matchFitsName(m, q), q).toBe(false)
    expect(teamFits('Atlético Madrid', 'atletico')).toBe(true)
    expect(teamFits('Man City', 'manchester united')).toBe(false)
  })
})

// Live 2026-12-15: Anderlecht v Charleroi (13 Dec, kick-off "TBC") was still offered by the
// builder two days later: a match with no kick-off time never counted as started.
describe('hasStarted for a match with no kick-off time', async () => {
  const { hasStarted } = await import('../../shared/selections.mjs')
  const tbc = { id: 'anderlecht-vs-charleroi', kickoff: 'TBD' }
  it('is open on its own day and closed once that day is over in Johannesburg', () => {
    expect(hasStarted(tbc, new Date('2026-12-13T20:00:00Z'), '2026-12-13')).toBe(false) // 22:00 there
    expect(hasStarted(tbc, new Date('2026-12-13T22:00:00Z'), '2026-12-13')).toBe(true) // midnight there
    expect(hasStarted(tbc, new Date('2026-12-15T01:00:00Z'), '2026-12-13')).toBe(true)
    expect(hasStarted(tbc, new Date('2026-12-15T01:00:00Z'))).toBe(false) // no day known: as before
    expect(hasStarted({ ...tbc, date: '2026-12-13' }, new Date('2026-12-15T01:00:00Z'))).toBe(true) // a selection's own date
    expect(hasStarted(tbc, null, '2026-12-13')).toBe(false)
  })
  it('still reads a stated kick-off first', () => {
    const m = { kickoffUtc: '2026-12-13T19:00:00.000Z' }
    expect(hasStarted(m, new Date('2026-12-13T18:59:00Z'), '2026-12-13')).toBe(false)
    expect(hasStarted(m, new Date('2026-12-13T19:00:00Z'), '2026-12-13')).toBe(true)
  })
})

describe('a slip leg is graded as the ledger grades the same tip (iteration 87, code review F3)', () => {
  const m = partial({ home: 'Arsenal', away: 'Chelsea', result: { score: '2-1' } })
  it('a quarter-line total is a half win or a half loss, not a whole one', () => {
    expect(gradeSlipLeg({ market: 'Total Goals', pick: 'Over 2.75' }, m)).toBe('half-won')
    expect(gradeSlipLeg({ market: 'Total Goals', pick: 'Under 2.75' }, m)).toBe('half-lost')
    expect(gradeSlipLeg({ market: 'Total Goals', pick: 'Over 3.25' }, m)).toBe('half-lost')
    expect(gradeSlipLeg({ market: 'Total Goals', pick: 'Over 2.5' }, m)).toBe('won')
  })
  it('pays a bookmaker\'s return: 10.00 at 1.90 on Over 2.75 at 2-1 returns 14.50, not 19.00', () => {
    const g = gradeSlipLeg({ market: 'Total Goals', pick: 'Over 2.75' }, m)
    expect(settleSlip({ stake: 10, legs: [{ odds: 1.9 }] }, [g])).toEqual({ status: 'won', returns: 14.5, profit: 4.5 })
  })
  it('a European handicap is graded, not void', () => {
    expect(gradeSlipLeg({ market: 'European Handicap', pick: 'Arsenal -1' }, m)).toBe('lost')
    expect(gradeSlipLeg({ market: 'European Handicap', pick: 'Arsenal +1' }, m)).toBe('won')
  })
})
