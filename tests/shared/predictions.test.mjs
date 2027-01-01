import { describe, it, expect } from 'vitest'
import {
  pickOutcome, pickHeadline, settleTip, normalizeTip, normalizeMatch, normalizeSlate, probsSourceOf,
  buildConsensus, sourceKind, isResultMarket, normName, questionTip,
} from '../../shared/predictions.mjs'
import { tip, match, slate } from '../fixtures.mjs'
import { selectionOptions } from '../../shared/selections.mjs'

describe('sourceKind / helpers', () => {
  it('classifies sources and never treats the market as an expert', () => {
    expect(sourceKind('model')).toBe('model')
    expect(sourceKind('oddsapi')).toBe('market')
    expect(sourceKind('sm')).toBe('expert')
    expect(sourceKind('unknown-new-source')).toBe('expert')
  })
  it('recognises result markets', () => {
    expect(isResultMarket('Match Result')).toBe(true)
    expect(isResultMarket('Moneyline')).toBe(true)
    expect(isResultMarket('Match Winner')).toBe(true)
    expect(isResultMarket('Total Goals')).toBe(false)
    expect(isResultMarket()).toBe(false)
  })
  it('normalises names to letters only', () => {
    expect(normName("St. Mirren F.C.")).toBe('stmirrenfc')
    expect(normName(null)).toBe('')
  })
})

describe('pickOutcome', () => {
  it('maps picks to home / draw / away', () => {
    expect(pickOutcome(tip('sm', 'Match Result', 'Arsenal to win'), 'Arsenal', 'Chelsea')).toBe('home')
    expect(pickOutcome(tip('sm', 'Match Result', 'Chelsea to win'), 'Arsenal', 'Chelsea')).toBe('away')
    expect(pickOutcome(tip('sm', 'Match Result', 'Draw'), 'Arsenal', 'Chelsea')).toBe('draw')
  })
  it('returns null for non-result markets and unknown names', () => {
    expect(pickOutcome(tip('sm', 'Total Goals', 'Over 2.5'), 'Arsenal', 'Chelsea')).toBeNull()
    expect(pickOutcome(tip('sm', 'Match Result', 'Spurs to win'), 'Arsenal', 'Chelsea')).toBeNull()
    expect(pickOutcome(null, 'a', 'b')).toBeNull()
  })
  it('prefers the longer name when one team name contains the other', () => {
    expect(pickOutcome(tip('sk', 'Moneyline', 'Al Ahli Jeddah to win'), 'Al Ahli', 'Al Ahli Jeddah')).toBe('away')
    expect(pickOutcome(tip('sk', 'Moneyline', 'Al Ahli Jeddah to win'), 'Al Ahli Jeddah', 'Al Ahli')).toBe('home')
  })
})

describe('pickHeadline', () => {
  it('prefers real sources over the model, result markets first, then publish order', () => {
    const tips = [
      tip('model', 'Match Result', 'Arsenal to win', { confidence: 5 }),
      tip('sm', 'Correct Score', '2-1'),
      tip('sm', 'Match Result', 'Arsenal to win'),
    ]
    expect(pickHeadline(tips)).toBe(tips[2])
  })
  it('keeps publish order between non-result external tips', () => {
    const tips = [tip('sk', 'Total Goals', 'Over 2.5'), tip('sk', 'Correct Score', '2-1')]
    expect(pickHeadline(tips)).toBe(tips[0])
  })
  it('ranks model tips by result market then confidence', () => {
    const tips = [
      tip('model', 'Both Teams To Score', 'Yes', { confidence: 5 }),
      tip('model', 'Match Result', 'Arsenal to win', { confidence: 2 }),
      tip('model', 'Match Result', 'Draw', { confidence: 3 }),
    ]
    expect(pickHeadline(tips)).toBe(tips[2])
  })
  it('handles empty and missing confidence', () => {
    expect(pickHeadline([])).toBeUndefined()
    expect(pickHeadline()).toBeUndefined()
    const tips = [tip('model', 'Total', 'Over'), tip('model', 'Total', 'Under', { confidence: 1 })]
    expect(pickHeadline(tips)).toBe(tips[1])
  })
})

describe('settleTip', () => {
  const H = 'Arsenal'
  const A = 'Chelsea'
  const g = (market, pick, hg, ag) => settleTip(tip('sm', market, pick), hg, ag, H, A)

  it('grades result markets', () => {
    expect(g('Match Result', 'Arsenal to win', 2, 1)).toBe('won')
    expect(g('Match Result', 'Arsenal to win', 1, 1)).toBe('lost')
    expect(g('Moneyline', 'Chelsea to win', 0, 3)).toBe('won')
    expect(g('Match Result', 'Draw', 1, 1)).toBe('won')
    expect(g('Match Result', 'Draw', 2, 1)).toBe('lost')
    expect(g('Match Result', 'Someone to win', 2, 1)).toBe('void')
  })
  it('grades correct score', () => {
    expect(g('Correct Score', '2-1', 2, 1)).toBe('won')
    expect(g('Correct Score', '2-1', 1, 2)).toBe('lost')
    expect(g('Correct Score', 'any', 1, 2)).toBe('void')
  })
  it('grades totals, with a push on whole lines', () => {
    expect(g('Total Goals', 'Over 2.5', 2, 1)).toBe('won')
    expect(g('Total Goals', 'Under 2.5', 2, 1)).toBe('lost')
    expect(g('Total Goals', 'Over 2.0', 1, 1)).toBe('void')
    expect(g('Total Goals', 'Under 2.0', 1, 1)).toBe('void')
    expect(g('Total Points', 'Under 210.5', 100, 100)).toBe('won')
    expect(g('Total Goals', 'Over (line)', 2, 1)).toBe('void')
    expect(g('Total Goals', '2.5', 2, 1)).toBe('void')
    expect(g('Total Goals', 'Over 1.5', 1, 0)).toBe('lost')
    expect(g('Total Goals', 'Under 1.5', 0, 0)).toBe('won')
  })
  it('never grades team-specific goal lines from the total', () => {
    expect(g('Team Goals', 'Hungary Over 2.5', 3, 0)).toBe('void')
  })
  it('grades both teams to score', () => {
    expect(g('Both Teams To Score', 'Yes', 1, 1)).toBe('won')
    expect(g('Both Teams To Score', 'Yes', 1, 0)).toBe('lost')
    expect(g('Both Teams To Score', 'No', 1, 0)).toBe('won')
    expect(g('Both Teams To Score', 'No', 2, 2)).toBe('lost')
    expect(g('Both Teams To Score', 'Maybe', 2, 2)).toBe('void')
  })
  it('voids ungradable markets and missing scores', () => {
    expect(g('Handicap', 'Azerbaijan -1.5', 0, 3)).toBe('void')
    expect(g('Match Result', 'Arsenal to win', null, 1)).toBe('void')
    expect(settleTip(null, 1, 1, H, A)).toBe('void')
    expect(settleTip({ source: 'x' }, 1, 0, H, A)).toBe('void')
  })
})

describe('normalizeTip (provenance)', () => {
  it('drops placeholder odds/confidence from legacy scraped tips', () => {
    const t = normalizeTip({ source: 'sm', market: 'Match Result', pick: 'Arsenal to win', odds: 1.72, confidence: 5 })
    expect(t).toMatchObject({ odds: null, oddsKind: null, confidence: null, kind: 'expert' })
  })
  it('keeps odds whose provenance is known', () => {
    expect(normalizeTip({ source: 'oddsapi', market: 'Moneyline', pick: 'x', odds: 1.5, confidence: 4 })).toMatchObject({ odds: 1.5, oddsKind: 'bookmaker', confidence: null, kind: 'market' })
    expect(normalizeTip({ source: 'sk', market: 'Moneyline', pick: 'x', odds: 1.6 })).toMatchObject({ odds: 1.6, oddsKind: 'quoted' })
    expect(normalizeTip({ source: 'sk', market: 'Total', pick: 'x', odds: 1.83 })).toMatchObject({ odds: null })
    expect(normalizeTip({ source: 'fw', market: 'BTTS', pick: 'Yes', odds: 2.07, confidence: 4 })).toMatchObject({ odds: 2.07, oddsKind: 'quoted', confidence: null })
    expect(normalizeTip({ source: 'model', market: 'Match Result', pick: 'x', odds: 1.9, confidence: 3 })).toMatchObject({ odds: 1.9, oddsKind: 'model-fair', confidence: 3 })
  })
  it('trusts explicit v2 provenance', () => {
    expect(normalizeTip({ source: 'sm', market: 'M', pick: 'p', odds: 2, oddsKind: 'quoted' })).toMatchObject({ odds: 2, oddsKind: 'quoted' })
    expect(normalizeTip({ source: 'sm', market: 'M', pick: 'p', odds: null, oddsKind: 'quoted' })).toMatchObject({ odds: null, oddsKind: null })
  })
})

describe('normalizeMatch', () => {
  it('flips a legacy correct score that contradicts the same source’s result pick', () => {
    const m = normalizeMatch(match({
      home: 'Senegal', away: 'Saudi Arabia',
      tips: [tip('sm', 'Match Result', 'Senegal to win'), tip('sm', 'Correct Score', '0-2')],
    }))
    expect(m.tips[1].pick).toBe('2-0')
  })
  it('leaves consistent, drawn and unparseable scores alone', () => {
    const m = normalizeMatch(match({
      tips: [
        tip('sm', 'Match Result', 'Arsenal to win'), tip('sm', 'Correct Score', '2-0'),
        tip('sk', 'Match Result', 'Draw'), tip('sk', 'Correct Score', '1-1'),
        tip('fw', 'Correct Score', '1-0'), tip('ds', 'Match Result', 'Arsenal to win'), tip('ds', 'Correct Score', 'n/a'),
        tip('jb', 'Match Result', 'Chelsea to win'), tip('jb', 'Correct Score', '1-1'),
      ],
    }))
    expect(m.tips.map((t) => t.pick)).toEqual(['Arsenal to win', '2-0', 'Draw', '1-1', '1-0', 'Arsenal to win', 'n/a', 'Chelsea to win', '1-1'])
  })
  it('hides the legacy "Live fixture" placeholder league', () => {
    expect(normalizeMatch(match({ league: 'Live fixture' })).league).toBeNull()
    expect(normalizeMatch(match({ league: 'Premier League' })).league).toBe('Premier League')
    expect(normalizeMatch({ home: 'a', away: 'b' }).tips).toEqual([])
  })
})

describe('probsSourceOf', () => {
  it('uses explicit provenance first', () => {
    expect(probsSourceOf({ probsSource: 'market', probs: {} })).toBe('market')
    expect(probsSourceOf({ tips: [] })).toBeNull()
  })
  it('infers market prices for legacy slates', () => {
    expect(probsSourceOf({ probs: {}, tips: [tip('oddsapi', 'Moneyline', 'x')] })).toBe('market')
    expect(probsSourceOf({ probs: {}, link: 'https://www.sportskeeda.com/x', tips: [tip('sk', 'Moneyline', 'x')] })).toBe('market')
    expect(probsSourceOf({ probs: {}, link: 'https://www.bettingexpert.com/x', tips: [tip('sk', 'Moneyline', 'x')] })).toBe('model')
    expect(probsSourceOf({ probs: {} })).toBe('model')
  })
})

describe('normalizeSlate', () => {
  it('normalises every match and passes through null', () => {
    expect(normalizeSlate(null)).toBeNull()
    const s = normalizeSlate(slate())
    expect(s.sports[0].matches[0].tips[0]).toMatchObject({ kind: 'model' })
    expect(normalizeSlate(/** @type {{ slateDate: string, sports?: unknown[] }} */ ({ slateDate: 'x' })).sports).toEqual([])
  })
})

describe('buildConsensus', () => {
  const T = (src, pick) => tip(src, 'Match Result', pick)
  it('reports no consensus when only the model has a view', () => {
    const c = buildConsensus(match())
    expect(c).toMatchObject({ status: 'none', n: 0, outcome: null, model: 'home', agreement: null, modelDisagrees: false })
  })
  it('counts one vote per provider and ignores repeats', () => {
    const c = buildConsensus(match({ tips: [T('sm', 'Arsenal to win'), T('sm', 'Arsenal to win'), T('sk', 'Arsenal to win')] }))
    expect(c).toMatchObject({ status: 'unanimous', n: 2, outcome: 'home', agreement: 1 })
    expect(c.counts).toEqual({ home: 2, draw: 0, away: 0 })
  })
  it('flags a provider that published conflicting result tips', () => {
    const c = buildConsensus(match({ tips: [T('sm', 'Arsenal to win'), T('sm', 'Chelsea to win')] }))
    expect(c.conflicted).toEqual(['sm'])
    expect(c.counts.home).toBe(1)
  })
  it('detects splits and majorities', () => {
    expect(buildConsensus(match({ tips: [T('sm', 'Arsenal to win'), T('sk', 'Chelsea to win')] })).status).toBe('split')
    const maj = buildConsensus(match({ tips: [T('sm', 'Arsenal to win'), T('sk', 'Arsenal to win'), T('fw', 'Draw')] }))
    expect(maj).toMatchObject({ status: 'majority', outcome: 'home' })
    expect(maj.agreement).toBeCloseTo(2 / 3)
    expect(buildConsensus(match({ tips: [T('sm', 'Draw')] })).status).toBe('single')
  })
  it('keeps market and model outside the expert vote and flags disagreement', () => {
    const c = buildConsensus(match({
      tips: [T('sm', 'Chelsea to win'), tip('oddsapi', 'Moneyline', 'Arsenal to win'), T('model', 'Arsenal to win')],
    }))
    expect(c).toMatchObject({ n: 1, outcome: 'away', market: 'home', model: 'home', marketDisagrees: true, modelDisagrees: true })
  })
  it('derives the market favourite from market-implied probabilities', () => {
    const base = { tips: [T('sm', 'Arsenal to win')], probsSource: 'market' }
    expect(buildConsensus(match({ ...base, probs: { home: 0.6, draw: 0.1, away: 0.3 } })).market).toBe('home')
    expect(buildConsensus(match({ ...base, probs: { home: 0.2, draw: 0.1, away: 0.7 } })).market).toBe('away')
    expect(buildConsensus(match({ ...base, probs: { home: 0.3, draw: 0.4, away: 0.3 } })).market).toBe('draw')
    expect(buildConsensus(match({ ...base, probs: { home: 0.3, away: 0.7 } })).market).toBe('away')
    expect(buildConsensus(match({ ...base, probsSource: 'model' })).market).toBeNull()
  })
  it('compares the model to the market when there is no expert view', () => {
    const c = buildConsensus(match({ tips: [tip('oddsapi', 'Moneyline', 'Chelsea to win'), T('model', 'Arsenal to win')] }))
    expect(c.modelDisagrees).toBe(true)
    expect(buildConsensus({ home: 'a', away: 'b' }).status).toBe('none')
  })
})

describe('retired placeholder model in stored slates (A3 slice 2)', () => {
  const legacy = () => match({
    probs: { home: 0.5, draw: 0.25, away: 0.25 }, probsSource: 'model', modelVersion: undefined,
    tips: [
      tip('model', 'Match Result', 'Arsenal to win', { odds: 1.9, oddsKind: 'model-fair', confidence: 4, prob: 0.53, modelVersion: undefined }),
      tip('sm', 'Total Goals', 'Over 2.5'),
    ],
  })

  it('strips the seeded numbers from legacy model tips and marks them retired', () => {
    const m = normalizeMatch(legacy())
    expect(m.tips[0]).toMatchObject({ source: 'model', pick: 'Arsenal to win', retired: true, prob: null, odds: null, oddsKind: null, confidence: null })
    expect(m.tips[1].retired).toBeUndefined()
    expect(m.tips).toHaveLength(2) // kept, so per-tip grades stay aligned by index
  })
  it('hides seeded model probabilities; market probabilities are untouched', () => {
    expect(normalizeMatch(legacy())).toMatchObject({ probs: null, probsSource: 'unavailable' })
    const mk = normalizeMatch({ ...legacy(), probsSource: 'market' })
    expect(mk).toMatchObject({ probs: { home: 0.5, draw: 0.25, away: 0.25 }, probsSource: 'market' })
  })
  it('a fitted model (tips and match carry modelVersion) is not retired', () => {
    const fitted = { ...legacy(), modelVersion: 'dc-1' }
    fitted.tips = [{ ...fitted.tips[0], modelVersion: 'dc-1' }]
    const m = normalizeMatch(fitted)
    expect(m.tips[0].retired).toBeUndefined()
    expect(m.tips[0]).toMatchObject({ confidence: 4, odds: 1.9 })
    expect(m.probsSource).toBe('model')
  })
  it('is idempotent', () => {
    const once = normalizeMatch(legacy())
    expect(normalizeMatch(once)).toEqual(once)
  })
  it('retired tips are never the headline, a consensus vote or a slip selection', () => {
    const m = normalizeMatch(legacy())
    expect(pickHeadline(m.tips)).toMatchObject({ source: 'sm' })
    expect(pickHeadline([m.tips[0]])).toBeUndefined()
    expect(buildConsensus(m).model).toBeNull()
    expect(selectionOptions(m, 'football', '2026-12-04').some((o) => o.backers.includes('model'))).toBe(false)
  })
  it('flags a slate built with the retired model and its accumulators', () => {
    const s = slate('2026-12-04', [{ key: 'football', matches: [legacy()] }], {
      accumulators: [{ size: 6, status: 'built', combinedProb: 0.01, legs: [] }, { size: 8, status: 'insufficient' }],
    })
    const n = normalizeSlate(s)
    expect(n.legacyModel).toBe(true)
    expect(n.accumulators[0]).toMatchObject({ legacy: true, combinedProb: 0.01 })
    expect(n.accumulators[1].legacy).toBeUndefined()
    expect(normalizeSlate(slate()).legacyModel).toBe(false) // the shared fixture stands in for a fitted model
    expect(normalizeSlate(slate('2026-12-05', [{ key: 'football', matches: [match({ tips: [tip('sm', 'Match Result', 'Arsenal to win')] })] }])).legacyModel).toBe(false)
  })
})

// 2026-12-13: Sportskeeda writes some tips as yes/no questions. "Over 2.5 goals: Yes" (Real
// Sociedad v Getafe), "Game to feature more than 2.5 goals: Yes" (Lyon v Marseille), "Both
// sides to score: Yes" and "Hibernian to score: Yes" were all graded void.
describe('yes/no question tips', () => {
  const H = 'Hibernian'
  const A = 'Rangers'
  const g = (market, pick, hg, ag) => settleTip(tip('sk', market, pick), hg, ag, H, A)

  it('reads goal lines, both-teams-to-score and a named team scoring', () => {
    expect(questionTip({ market: 'Over 2.5 goals', pick: 'Yes' })).toMatchObject({ market: 'Total Goals', pick: 'Over 2.5' })
    expect(questionTip({ market: 'Over 2.5 goals', pick: 'No' })).toMatchObject({ market: 'Total Goals', pick: 'Under 2.5' })
    expect(questionTip({ market: 'Game to feature more than 2.5 goals', pick: 'Yes' })).toMatchObject({ market: 'Total Goals', pick: 'Over 2.5' })
    expect(questionTip({ market: 'Under 3.5 goals', pick: 'No' })).toMatchObject({ market: 'Total Goals', pick: 'Over 3.5' })
    expect(questionTip({ market: 'Match to have fewer than 1.5 goals', pick: 'yes.' })).toMatchObject({ market: 'Total Goals', pick: 'Under 1.5' })
    expect(questionTip({ market: 'Both sides to score', pick: 'Yes' })).toMatchObject({ market: 'Both Teams To Score', pick: 'Yes' })
    expect(questionTip({ market: 'Hibernian to score', pick: 'Yes' }, H, A)).toMatchObject({ market: 'Team To Score', side: 'home', pick: 'Yes' })
    expect(questionTip({ market: 'Rangers to score', pick: 'No' }, H, A)).toMatchObject({ side: 'away', pick: 'No' })
  })

  it('leaves everything else as it was', () => {
    for (const t of [
      { market: 'Over 4.5 cards', pick: 'No' },
      { market: 'Over 10.5 corners', pick: 'Yes' },
      { market: 'First to score', pick: 'Bayern' },
      { market: 'Amine Gouiri to score or assist for Marseille', pick: 'Yes' },
      { market: 'Total Goals', pick: 'Over 2.5' },
      { market: 'Over 2.5 goals', pick: 'Maybe' },
    ]) expect(questionTip(t, H, A)).toBe(t)
    const player = { market: 'Kevin Nisbet to score', pick: 'Yes' }
    expect(questionTip(player, H, A)).toBe(player) // a player, not a side: stays void
    expect(questionTip({ market: 'Hibernian to score', pick: 'Yes' })).toMatchObject({ market: 'Hibernian to score' }) // no teams given
  })

  it('grades them from the final score', () => {
    expect(g('Over 2.5 goals', 'Yes', 2, 1)).toBe('won')
    expect(g('Over 2.5 goals', 'Yes', 1, 1)).toBe('lost')
    expect(g('Over 2.5 goals', 'No', 1, 1)).toBe('won')
    expect(g('Game to feature more than 2.5 goals', 'Yes', 0, 3)).toBe('won')
    expect(g('Both sides to score', 'Yes', 1, 1)).toBe('won')
    expect(g('Both sides to score', 'Yes', 2, 0)).toBe('lost')
    expect(g('Hibernian to score', 'Yes', 1, 2)).toBe('won')
    expect(g('Hibernian to score', 'Yes', 0, 2)).toBe('lost')
    expect(g('Rangers to score', 'No', 1, 0)).toBe('won')
    expect(g('Over 4.5 cards', 'No', 1, 0)).toBe('void')
    expect(g('Kevin Nisbet to score', 'Yes', 1, 0)).toBe('void')
  })
})

// 2026-12-13: 18 result tips on the 12 Dec slate were graded void because the pick used a
// short name the match did not contain ("West Ham to win" for West Ham United).
describe('pickOutcome with short team names', () => {
  const po = (pick, home, away) => pickOutcome(tip('sa', 'Match Result', pick), home, away)
  it('reads the side from the name in the pick', () => {
    expect(po('West Ham to win', 'West Ham United', 'Bristol City')).toBe('home')
    expect(po('QPR to win', 'Queens Park Rangers', 'Watford')).toBe('home')
    expect(po('Sheffield Utd to win', 'Sheffield United', 'Burnley')).toBe('home')
    expect(po('Swansea to win', 'Charlton Athletic', 'Swansea City')).toBe('away')
    expect(po('Dundee United to win', 'Dundee Utd', 'St Mirren')).toBe('home')
    expect(po('Alaves to win', 'Levante', 'Deportivo Alaves')).toBe('away')
    expect(po('Birmingham', 'Portsmouth', 'Birmingham City')).toBe('away')
    expect(po('PSG to win', 'Paris Saint Germain', 'Paris FC')).toBe('home') // exact key decides
  })
  it('names no side when the pick fits both or neither', () => {
    expect(po('Manchester to win', 'Manchester United', 'Manchester City')).toBeNull()
    expect(po('Liverpool to win', 'West Ham United', 'Bristol City')).toBeNull()
    expect(po('', 'West Ham United', 'Bristol City')).toBeNull()
  })
  it('grades them from the score', () => {
    expect(settleTip(tip('sa', 'Match Result', 'West Ham to win'), 2, 0, 'West Ham United', 'Bristol City')).toBe('won')
    expect(settleTip(tip('sa', 'Match Result', 'Blackburn to win'), 0, 1, 'Blackburn Rovers', 'Derby County')).toBe('lost')
  })
})

// 2026-12-13: "Brest to keep a clean sheet: Yes" and "First to score: Sporting CP" were graded
// void on the 12 Dec slate; the final score decides the first always and the second unless
// both sides scored.
describe('clean sheet and first to score', () => {
  const H = 'Sporting CP'
  const A = 'Brest'
  const g = (market, pick, hg, ag) => settleTip(tip('sk', market, pick), hg, ag, H, A)
  it('grades a named side keeping a clean sheet', () => {
    expect(g('Brest to keep a clean sheet', 'Yes', 0, 1)).toBe('won')
    expect(g('Brest to keep a clean sheet', 'Yes', 1, 1)).toBe('lost')
    expect(g('Brest to keep a clean sheet', 'No', 2, 0)).toBe('won')
    expect(g('Sporting CP to keep a clean sheet', 'Yes', 3, 0)).toBe('won')
    expect(g('Juventus to keep a clean sheet', 'Yes', 0, 0)).toBe('void') // not a side here
  })
  it('grades first to score when at most one side scored', () => {
    expect(g('First to score', 'Sporting CP', 2, 0)).toBe('won')
    expect(g('First to score', 'Sporting CP', 0, 1)).toBe('lost')
    expect(g('First to score', 'Brest', 0, 0)).toBe('lost') // no goal
    expect(g('First to score', 'No goal', 0, 0)).toBe('won')
    expect(g('First to score', 'No goal', 1, 0)).toBe('lost')
    expect(g('First Goal', 'Sporting Lisbon', 1, 0)).toBe('won')
    expect(g('First to score', 'Sporting CP', 2, 1)).toBe('void') // order unknown
    expect(g('First to score', 'Juventus', 1, 0)).toBe('void')
  })
})

describe('marketGroup', () => {
  it('names the market a tip is counted under', async () => {
    const { marketGroup } = await import('../../shared/predictions.mjs')
    const g = (market, pick = 'Yes') => marketGroup(tip('sk', market, pick), 'Hibernian', 'Rangers')
    expect(g('Match Result', 'Hibernian to win')).toBe('Match Result')
    expect(g('Over 2.5 goals')).toBe('Total Goals')
    expect(g('Game to feature fewer than 2.5 goals')).toBe('Total Goals')
    expect(g('Both sides to score')).toBe('Both Teams To Score')
    expect(g('btts')).toBe('Both Teams To Score')
    expect(g('Hibernian to score')).toBe('Team To Score')
    expect(g('Celtic to score')).toBe('Team To Score') // not a side here, still a team-to-score tip
    expect(g('Rangers to keep a clean sheet')).toBe('Clean Sheet')
    expect(g('First to score', 'Rangers')).toBe('First Goal')
    expect(g('Over 10.5 corners', 'No')).toBe('Corners')
    expect(g('Over 4.5 cards', 'No')).toBe('Cards')
    expect(g('Amine Gouiri to score or assist for Marseille')).toBe('Other')
    expect(g('First-half winners', 'Rangers')).toBe('Other')
  })
})

describe('player to score for a team', () => {
  const g = (market, pick, hg, ag) => settleTip(tip('sk', market, pick), hg, ag, 'Le Havre', 'Le Mans')
  it('is settled only when that team did not score', () => {
    expect(g('Louis Mafouta to score for Le Mans', 'Yes', 2, 0)).toBe('lost')
    expect(g('Louis Mafouta to score for Le Mans', 'No', 2, 0)).toBe('won')
    expect(g('Louis Mafouta to score for Le Mans', 'Yes', 2, 1)).toBe('void')
    expect(g('Amine Gouiri to score or assist for Le Havre', 'Yes', 0, 0)).toBe('lost')
    expect(g('Amine Gouiri to score or assist for Marseille', 'Yes', 0, 0)).toBe('void') // not a side
  })
})

describe('questionTip reads "Game feature …" without "to" (live 2026-12-14, Hull City v Spurs)', async () => {
  const { questionTip } = await import('../../shared/predictions.mjs')
  it('is Total Goals', () => {
    expect(questionTip({ market: 'Game feature fewer than 2.5 goals', pick: 'Yes' })).toMatchObject({ market: 'Total Goals', pick: 'Under 2.5' })
    expect(questionTip({ market: 'Match feature more than 2.5 goals', pick: 'No' })).toMatchObject({ market: 'Total Goals', pick: 'Under 2.5' })
  })
})
