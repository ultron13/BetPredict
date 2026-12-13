// A10 (TEST.md ALG-AGG-*): forecast pooling, effective sources, naive Bayes, κ and dependence.
import { describe, it, expect } from 'vitest'
import { linearPool, logPool, nEff, naiveBayes, symmetricConfusion, cohenKappa, favCopyRate, confusionPosterior, sourceDependence, MIN_PAIR_MATCHES } from '../../shared/aggregate.mjs'

const v = (h, d, a) => ({ home: h, draw: d, away: a })
const r3 = (p) => Object.fromEntries(Object.entries(p).map(([k, x]) => [k, Math.round(x * 1000) / 1000]))

describe('nEff', () => {
  it('ALG-AGG-01 nEff(5, 0.6) = 5 / 3.4 = 1.4706', () => {
    expect(nEff(5, 0.6)).toBeCloseTo(1.4706, 4)
  })
  it('limits: ρ = 0 → m, ρ = 1 → 1, m = 1 → 1; large m approaches 1/ρ', () => {
    expect([nEff(5, 0), nEff(5, 1), nEff(1, 0.6)]).toEqual([5, 1, 1])
    expect(nEff(100_000, 0.25)).toBeCloseTo(4, 3)
  })
  it('rejects nonsense', () => {
    for (const [m, r] of [[0, 0.5], [2.5, 0.5], [3, -0.1], [3, 1.1], [3, NaN]]) expect(() => nEff(m, r)).toThrow(RangeError)
  })
})

describe('naive Bayes', () => {
  it('ALG-AGG-02 market (0.45, 0.28, 0.27) and one tipster (accuracy 0.5) picking home → (0.620, 0.193, 0.186)', () => {
    const post = naiveBayes(v(0.45, 0.28, 0.27), [{ outcome: 'home', accuracy: 0.5 }])
    expect(r3(post)).toEqual({ home: 0.621, draw: 0.193, away: 0.186 }) // 0.225 : 0.07 : 0.0675; TEST.md truncates 0.6207 to 0.620
    expect(post.home).toBeCloseTo(0.620, 2)
    expect(post.home + post.draw + post.away).toBeCloseTo(1, 12)
  })
  it('a pick at chance accuracy (1/3) changes nothing; tempering moves the posterior back toward the prior', () => {
    const prior = v(0.45, 0.28, 0.27)
    const flat = naiveBayes(prior, [{ outcome: 'away', accuracy: 1 / 3 }])
    for (const k of ['home', 'draw', 'away']) expect(flat[k]).toBeCloseTo(prior[k], 12)
    const full = naiveBayes(prior, [{ outcome: 'home', accuracy: 0.6 }, { outcome: 'home', accuracy: 0.6 }])
    const half = naiveBayes(prior, [{ outcome: 'home', accuracy: 0.6 }, { outcome: 'home', accuracy: 0.6 }], { temper: 0.5 })
    expect(full.home).toBeGreaterThan(half.home)
    expect(half.home).toBeGreaterThan(prior.home)
  })
  it('two-way sports and an explicit confusion matrix', () => {
    const post = naiveBayes({ home: 0.6, away: 0.4 }, [{ outcome: 'away', confusion: symmetricConfusion(0.7, ['home', 'away']) }])
    expect(post.away).toBeCloseTo((0.4 * 0.7) / (0.4 * 0.7 + 0.6 * 0.3), 12)
    expect(() => naiveBayes({ home: 0.6, away: 0.4 }, [{ outcome: 'draw', accuracy: 0.5 }])).toThrow(RangeError)
    expect(() => naiveBayes(v(0.4, 0.3, 0.3), [], { temper: 0 })).toThrow(RangeError)
  })
})

describe('pools', () => {
  const ps = [v(0.5, 0.3, 0.2), v(0.6, 0.25, 0.15), v(0.45, 0.3, 0.25)]
  it('ALG-AGG-03 linear (0.517, 0.283, 0.200) and log (0.518, 0.285, 0.198)', () => {
    expect(r3(linearPool(ps))).toEqual({ home: 0.517, draw: 0.283, away: 0.2 })
    expect(r3(logPool(ps))).toEqual({ home: 0.518, draw: 0.285, away: 0.198 })
  })
  it('weights, arrays, zeros and validation', () => {
    const w = linearPool([[0.2, 0.8], [0.6, 0.4]], [3, 1]) // 0.75·0.2 + 0.25·0.6 = 0.3
    expect(w[0]).toBeCloseTo(0.3, 12)
    expect(w[1]).toBeCloseTo(0.7, 12)
    expect(logPool([v(0.5, 0, 0.5), v(0.4, 0.2, 0.4)])).toMatchObject({ draw: 0, home: 0.5 }) // ruled out by one forecaster
    expect(() => logPool([v(0.5, 0.3, 0.2), { home: 0.6, away: 0.4 }])).toThrow(RangeError)
    expect(() => linearPool([v(0.5, 0.3, 0.2)], [-1])).toThrow(RangeError)
    expect(() => linearPool([v(0.5, 0.3, 0.2)], [0])).toThrow(RangeError)
    expect(() => linearPool([])).toThrow(RangeError)
  })
})

describe('agreement and copying', () => {
  it("Cohen's κ: textbook 2×2 example and the edge cases", () => {
    // 20 yes-yes, 5 yes-no, 10 no-yes, 15 no-no: p_o = 0.7, p_e = 0.5 → κ = 0.4.
    const pairs = [...Array(20).fill(['y', 'y']), ...Array(5).fill(['y', 'n']), ...Array(10).fill(['n', 'y']), ...Array(15).fill(['n', 'n'])]
    expect(cohenKappa(pairs)).toBeCloseTo(0.4, 12)
    expect(cohenKappa([['h', 'h'], ['a', 'a']])).toBe(1)
    expect(cohenKappa([['h', 'h'], ['h', 'h']])).toBeNull() // chance agreement is already 1
    expect(cohenKappa([['h', 'a']])).toBeNull()
  })
  it('favourite-copy rate', () => {
    expect(favCopyRate([{ pick: 'home', favourite: 'home' }, { pick: 'away', favourite: 'home' }, { pick: 'home', favourite: null }])).toEqual({ n: 2, rate: 0.5 })
    expect(favCopyRate([])).toEqual({ n: 0, rate: null })
  })
  it('a confusion matrix shrinks toward the prior: rows sum to 1, no data = prior, much data = the record', () => {
    const none = confusionPosterior({}, { priorAccuracy: 0.5 })
    expect(none.home).toEqual({ home: 0.5, draw: 0.25, away: 0.25 })
    const much = confusionPosterior({ home: { home: 8000, draw: 1000, away: 1000 } }, { priorAccuracy: 0.5 })
    expect(much.home.home).toBeCloseTo(0.8, 2)
    const some = confusionPosterior({ home: { home: 8, draw: 1, away: 1 } }, { priorAccuracy: 0.5, strength: 10 })
    expect(some.home.home).toBeCloseTo((8 + 5) / 20, 12)
    for (const row of Object.values(some)) expect(Object.values(row).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12)
    expect(() => confusionPosterior({}, { priorAccuracy: 0.5, strength: 0 })).toThrow(RangeError)
  })
})

describe('sourceDependence', () => {
  const copy = (n, a, b) => Array.from({ length: n }, (_, i) => ({ [a]: ['home', 'away', 'draw'][i % 3], [b]: ['home', 'away', 'draw'][i % 3] }))
  it('identical pickers give ρ = 1; pairs under the minimum are listed but not used', () => {
    const d = sourceDependence([...copy(MIN_PAIR_MATCHES, 'sm', 'sk'), ...copy(5, 'sm', 'be')])
    expect(d).toMatchObject({ rho: 1, pairsUsed: 1, matchesUsed: MIN_PAIR_MATCHES })
    expect(d.pairs.map((p) => `${p.a}|${p.b}:${p.n}`)).toEqual(['sk|sm:20', 'be|sm:5'])
  })
  it('independent pickers give ρ ≈ 0 (negative κ is clipped); no qualifying pair gives null', () => {
    const cycle = ['home', 'away', 'draw']
    const indep = Array.from({ length: 90 }, (_, i) => ({ sm: cycle[i % 3], sk: cycle[Math.floor(i / 3) % 3] }))
    expect(sourceDependence(indep).rho).toBeCloseTo(0, 12)
    const opposite = Array.from({ length: 30 }, (_, i) => ({ sm: i % 2 ? 'home' : 'away', sk: i % 2 ? 'away' : 'home' }))
    expect(sourceDependence(opposite).rho).toBe(0)
    expect(sourceDependence(copy(3, 'sm', 'sk')).rho).toBeNull()
    expect(sourceDependence([]).rho).toBeNull()
  })
  it('ρ is the n-weighted mean κ', () => {
    const half = Array.from({ length: 40 }, (_, i) => ({ a: i % 2 ? 'home' : 'away', b: i % 4 < 2 ? 'home' : 'away' })) // κ = 0 (independent halves)
    const d = sourceDependence([...copy(20, 'x', 'y'), ...half])
    expect(d.rho).toBeCloseTo((20 * 1 + 40 * 0) / 60, 12)
  })
})

describe('buildConsensus and the stats run (A10 wiring)', () => {
  it('buildConsensus keeps the counts and adds nEff / independentSources only when ρ is given', async () => {
    const { buildConsensus } = await import('../../shared/predictions.mjs')
    const { match, tip } = await import('../fixtures.mjs')
    // bettingexpert supplies fixtures, not expert verdicts, so its pick is not a vote.
    const m = match({ tips: [tip('sm', 'Match Result', 'Arsenal to win'), tip('sk', 'Match Result', 'Arsenal to win'), tip('bettingexpert', 'Match Result', 'Chelsea to win')] })
    const plain = buildConsensus(m)
    expect(plain).toMatchObject({ n: 2, counts: { home: 2, draw: 0, away: 0 }, outcome: 'home', rho: null, nEff: null, independentSources: null })
    const measured = buildConsensus(m, { rho: 0.5 })
    expect(measured.counts).toEqual(plain.counts)
    expect(measured.nEff).toBeCloseTo(2 / 1.5, 12)
    expect(measured.independentSources).toBe(1.3)
  })
  it('computeStats measures ρ from matches with two or more expert picks', async () => {
    const { computeStats } = await import('../../scripts/lib/stats.mjs')
    const { slate, match, tip } = await import('../fixtures.mjs')
    const picks = (i) => ['Arsenal to win', `Chelsea ${i} to win`, 'Draw'][i % 3]
    // 30 matches (each its own away side) where SportsMole and Sportskeeda always pick the same: ρ = 1.
    const ms = Array.from({ length: 30 }, (_, i) => match({ id: `m${i}`, away: `Chelsea ${i}`, tips: [tip('sm', 'Match Result', picks(i)), tip('sk', 'Match Result', picks(i))] }))
    const d = computeStats([slate('2026-12-04', [{ key: 'football', name: 'Football', matches: ms }])]).dependence
    expect(d).toMatchObject({ rho: 1, pairsUsed: 1, matchesUsed: 30 })
    expect(d.pairs[0]).toMatchObject({ a: 'sk', b: 'sm', n: 30, kappa: 1 })
  })
})

describe('consensusProbability (A10 slice 2)', async () => {
  const { consensusProbability, buildConsensus, MIN_FAVOURITE_MATCHES } = await import('../../shared/predictions.mjs')
  const { match, tip } = await import('../fixtures.mjs')
  const market = (tips) => match({ probs: { home: 0.45, draw: 0.28, away: 0.27 }, probsSource: 'market', tips })
  const model = (confusion = {}, rate = 0.5, n = MIN_FAVOURITE_MATCHES) => ({ confusion, favourite: { n, hits: Math.round(n * rate), rate } })
  const prob = (m, mod, rho) => consensusProbability(m, buildConsensus(m), mod, rho)
  const r3p = (p) => r3(p.prob)

  it('one expert without a record, favourite hit rate 0.5: the ALG-AGG-02 posterior', () => {
    const p = prob(market([tip('sm', 'Match Result', 'Arsenal to win')]), model())
    expect(r3p(p)).toEqual({ home: 0.621, draw: 0.193, away: 0.186 })
    expect(p).toMatchObject({ n: 1, nEff: 1, assumedDependent: true, favouriteRate: 0.5, settledPicks: { sm: 0 } })
  })
  it('ρ unmeasured: two agreeing experts count as one; ρ = 0: as two', () => {
    const m = market([tip('sm', 'Match Result', 'Arsenal to win'), tip('sk', 'Match Result', 'Arsenal to win')])
    expect(r3p(prob(m, model()))).toEqual({ home: 0.621, draw: 0.193, away: 0.186 })
    expect(r3p(prob(m, model(), 0))).toEqual({ home: 0.766, draw: 0.119, away: 0.115 }) // 0.1125 : 0.0175 : 0.016875
    expect(prob(m, model(), 0)).toMatchObject({ nEff: 2, assumedDependent: false })
  })
  it("a source's settled record moves its row away from the prior (10 home picks on 10 home wins → 0.667)", () => {
    const p = prob(market([tip('sm', 'Match Result', 'Arsenal to win')]), model({ sm: { home: { home: 10 } } }))
    expect(r3p(p)).toEqual({ home: 0.686, draw: 0.16, away: 0.154 }) // 0.3 : 0.07 : 0.0675
    expect(p.settledPicks).toEqual({ sm: 10 })
  })
  it('null without a market price, an expert pick, or enough settled favourites', () => {
    const tips = [tip('sm', 'Match Result', 'Arsenal to win')]
    expect(prob(match({ tips }), model())).toBeNull() // model probabilities, not the market
    expect(prob(market([]), model())).toBeNull()
    expect(prob(market(tips), model({}, 0.5, MIN_FAVOURITE_MATCHES - 1))).toBeNull()
    expect(prob(market(tips), null)).toBeNull()
    expect(prob(market(tips), model({}, 1))).toBeNull() // a degenerate rate gives no usable prior
  })
})

describe('stats: the consensus model inputs', () => {
  it('confusion counts by actual outcome and the favourite hit rate', async () => {
    const { computeStats, actualOutcome } = await import('../../scripts/lib/stats.mjs')
    const { slate, match, tip } = await import('../fixtures.mjs')
    const settled = (id, score, pick, probs) => match({ id, away: `Chelsea ${id}`, probs, probsSource: probs ? 'market' : 'model', tips: [tip('sm', 'Match Result', pick)], result: { status: 'won', score, tipResults: ['won'] } })
    const fav = { home: 0.5, draw: 0.3, away: 0.2 }
    const s = slate('2026-12-04', [{ key: 'football', name: 'Football', matches: [
      settled('a', '2-0', 'Arsenal to win', fav), // favourite (home) won; sm right
      settled('b', '1-1', 'Arsenal to win', fav), // draw: favourite lost; sm wrong
      settled('c', '0-2', 'Chelsea c to win', null), // no market price
      match({ id: 'd', away: 'Chelsea d', tips: [tip('sm', 'Match Result', 'Draw')] }), // not settled
    ] }])
    const cm = computeStats([s]).consensusModel
    expect(cm.confusion).toEqual({ sm: { home: { home: 1 }, draw: { home: 1 }, away: { away: 1 } } })
    expect(cm.favourite).toEqual({ n: 2, hits: 1, rate: 0.5 })
    expect([actualOutcome({ result: { score: '3-1' } }, 'football'), actualOutcome({ result: { score: '2-2' } }, 'basketball'), actualOutcome({ result: { score: 'P-P' } }, 'football'), actualOutcome({ result: { score: '98-101' } }, 'basketball')]).toEqual(['home', null, null, 'away'])
  })
})
