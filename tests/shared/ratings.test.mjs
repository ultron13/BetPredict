// A11: rating engines against the research's worked values (docs/research/ALGORITHMS_RESEARCH.md,
// "Glicko-2" and "Elo and rating constants"), each checked by hand before the code.
import { describe, it, expect } from 'vitest'
import { expectedScore, eloUpdate, carryover, worldFootballG, WORLD_FOOTBALL, NBA, nbaMovMult, NHL, nhlMovMult, nhlAutocorr, nhlOvertimeProb } from '../../shared/ratings/elo.mjs'
import { glicko2Update, glicko2Expected } from '../../shared/ratings/glicko2.mjs'
import { piExpectedGoals, piUpdate, PI_DEFAULTS } from '../../shared/ratings/pi.mjs'
import { normalCdf, marginProb, marginSigma } from '../../shared/models/margin.mjs'
import { ratingMethod, RATING_METHODS } from '../../shared/ratings/index.mjs'
import { modelPredict, SPORTS } from '../../scripts/lib/providers.mjs'

describe('ALG-ELO-01 World Football Elo', () => {
  it('W_e: dr 0 → 0.5, dr 120 → 0.6661; G for 0..5 goals', () => {
    expect(expectedScore(0)).toBe(0.5)
    expect(expectedScore(120)).toBeCloseTo(0.6661, 4) // 1 / (10^-0.3 + 1) = 1 / 1.50119
    expect(expectedScore(120) + expectedScore(-120)).toBeCloseTo(1, 12)
    expect([0, 1, 2, 3, 4, 5].map(worldFootballG)).toEqual([1, 1, 1.5, 1.75, 1.875, 2])
    expect(worldFootballG(-3)).toBe(1.75)
    expect(() => worldFootballG(1.5)).toThrow(RangeError)
    expect(WORLD_FOOTBALL).toMatchObject({ hfa: 100, kMin: 20, kMax: 60 })
  })
  it('an update is zero-sum and moves by K · G · (S − W_e)', () => {
    // Equal teams, home +100, K 40, home wins by 3: W_e = 0.6401, shift = 40 · 1.75 · 0.3599 = 25.19.
    const u = eloUpdate({ ra: 1500, rb: 1500, score: 1, k: 40, hfa: WORLD_FOOTBALL.hfa, mult: worldFootballG(3) })
    expect(u.shift).toBeCloseTo(40 * 1.75 * (1 - 1 / (10 ** -0.25 + 1)), 10)
    expect(u.shift).toBeCloseTo(25.195, 3)
    expect(u.ra + u.rb).toBeCloseTo(3000, 10)
    expect(eloUpdate({ ra: 1600, rb: 1400, score: 0.5, k: 20 }).shift).toBeLessThan(0) // the favourite drawing loses points
    expect(() => eloUpdate({ ra: 1500, rb: 1500, score: 2, k: 20 })).toThrow(RangeError)
  })
})

describe('ALG-ELO-02 / 03 538 NBA and Paine NHL', () => {
  it('NBA carryover 0.75 · 1754 + 0.25 · 1505 = 1691.75; MOV multiplier', () => {
    expect(carryover(1754, NBA.keep, NBA.mean)).toBe(1691.75)
    expect(NBA).toMatchObject({ k: 20, hfa: 100 })
    expect(nbaMovMult(10, 0)).toBeCloseTo(13 ** 0.8 / 7.5, 12) // 7.791 / 7.5 = 1.0388
    expect(nbaMovMult(10, 100)).toBeLessThan(nbaMovMult(10, 0)) // a favourite's win counts for less
  })
  it('NHL: MOVmult(1) = 0.8048; P(OT | EloDiff 0) = 0.2438, symmetric; autocorrelation', () => {
    expect(nhlMovMult(1)).toBe(0.8048)
    expect(nhlMovMult(3)).toBeCloseTo(0.6686 * Math.log(3) + 0.8048, 12)
    expect(() => nhlMovMult(0)).toThrow(RangeError)
    expect(nhlOvertimeProb(0)).toBeCloseTo(0.2438, 4)
    expect(nhlOvertimeProb(150)).toBe(nhlOvertimeProb(-150))
    expect(nhlOvertimeProb(150)).toBeLessThan(nhlOvertimeProb(0))
    expect(nhlAutocorr(0)).toBe(1)
    expect(nhlAutocorr(205)).toBeCloseTo(2.05 / 2.255, 12)
    expect(NHL).toMatchObject({ k: 6, hfa: 50, keep: 0.7, mean: 1505, playoffMult: 1.25 })
  })
})

describe('ALG-G2-01 Glicko-2, Glickman\'s worked example', () => {
  const player = { rating: 1500, rd: 200, vol: 0.06 }
  const games = [{ rating: 1400, rd: 30, score: 1 }, { rating: 1550, rd: 100, score: 0 }, { rating: 1700, rd: 300, score: 0 }]
  // The paper works from intermediates rounded to 3–4 places (g = 0.9955, 0.9531, 0.7242;
  // E = 0.639, 0.432, 0.303), which is where its v = 1.7785 and Δ = −0.4834 come from; at full
  // precision v = 1.77898. So its figures are matched to the paper's own rounding.
  it('the paper\'s rounded intermediates give exactly v 1.7785, Δ −0.4834', () => {
    const g = [0.9955, 0.9531, 0.7242]
    const e = [0.639, 0.432, 0.303]
    const v = 1 / g.reduce((t, gi, i) => t + gi * gi * e[i] * (1 - e[i]), 0)
    expect(v).toBeCloseTo(1.7785, 4)
    expect(v * g.reduce((t, gi, i) => t + gi * ([1, 0, 0][i] - e[i]), 0)).toBeCloseTo(-0.4834, 4)
  })
  it('full precision: v 1.7785, Δ −0.4834, r′ 1464.06, RD′ 151.52, σ′ 0.05999 within the paper\'s rounding', () => {
    const r = glicko2Update(player, games, { tau: 0.5 })
    expect(Math.abs(r.v - 1.7785)).toBeLessThan(1e-3)
    expect(Math.abs(r.delta - -0.4834)).toBeLessThan(1e-3)
    expect(Math.abs(r.rating - 1464.06)).toBeLessThan(0.02)
    expect(Math.abs(r.rd - 151.52)).toBeLessThan(0.01)
    expect(Math.abs(r.vol - 0.05999)).toBeLessThan(1e-5)
  })
  it('an inactive player keeps the rating and the deviation grows: √(φ² + σ²)', () => {
    const r = glicko2Update(player, [])
    expect(r.rating).toBe(1500)
    expect(r.rd).toBeCloseTo(Math.sqrt((200 / 173.7178) ** 2 + 0.06 ** 2) * 173.7178, 10)
    expect(r.rd).toBeGreaterThan(200)
  })
  it('a large win against expectation takes the other volatility bracket and still converges', () => {
    const r = glicko2Update({ rating: 1500, rd: 350, vol: 0.06 }, [{ rating: 2200, rd: 50, score: 1 }], { tau: 1.2 })
    expect(r.rating).toBeGreaterThan(1500)
    expect(Number.isFinite(r.vol) && r.vol > 0).toBe(true)
    const small = glicko2Update({ rating: 1500, rd: 50, vol: 0.06 }, [{ rating: 1500, rd: 50, score: 0.5 }], { tau: 0.3 })
    expect(small.rating).toBeCloseTo(1500, 8)
    expect(small.vol).toBeLessThanOrEqual(0.06)
  })
  it('expected score is 0.5 between equals and favours the higher rating', () => {
    expect(glicko2Expected({ rating: 1500, rd: 100 }, { rating: 1500, rd: 300 })).toBe(0.5)
    expect(glicko2Expected({ rating: 1700, rd: 50 }, { rating: 1500, rd: 50 })).toBeGreaterThan(0.7)
  })
})

describe('ALG-PI-01 pi-ratings', () => {
  it('ĝ(0) = 0, ĝ(3) = 9, symmetric in sign; defaults λ 0.035, γ 0.7', () => {
    expect(piExpectedGoals(0)).toBe(0)
    expect(piExpectedGoals(3)).toBeCloseTo(9, 12)
    expect(piExpectedGoals(-3)).toBeCloseTo(-9, 12)
    expect(piExpectedGoals(1.2)).toBeCloseTo(-piExpectedGoals(-1.2), 12)
    expect(PI_DEFAULTS).toEqual({ lambda: 0.035, gamma: 0.7, b: 10, c: 3 })
  })
  it('an update moves the venue played by λψ and the other by γλψ, the away side the other way', () => {
    // New teams, home wins 2-0: predicted 0, error 2, ψ = 3 · log10(3) = 1.43136.
    const z = { home: 0, away: 0 }
    const u = piUpdate(z, z, 2, 0)
    const psi = 3 * Math.log10(3)
    expect(u.predicted).toBe(0)
    expect(u.home.home).toBeCloseTo(0.035 * psi, 12)
    expect(u.home.away).toBeCloseTo(0.7 * 0.035 * psi, 12)
    expect(u.away.away).toBeCloseTo(-0.035 * psi, 12)
    expect(u.away.home).toBeCloseTo(-0.7 * 0.035 * psi, 12)
    expect(piUpdate(z, z, 1, 1).home).toEqual({ home: 0, away: 0 }) // exactly as predicted: no change
  })
})

describe('margin model', () => {
  it('Φ and P(margin > line) with a measured σ; no σ is refused', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 7)
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 4)
    expect(normalCdf(-1)).toBeCloseTo(0.158655, 5)
    expect(marginProb(0, 12)).toBeCloseTo(0.5, 7)
    expect(marginProb(5, 10, 0)).toBeCloseTo(normalCdf(0.5), 7)
    // @ts-expect-error: no σ given, on purpose
    expect(() => marginProb(5)).toThrow(/measured σ/)
    expect(marginSigma([10, -2, 4])).toBeCloseTo(6, 10) // mean 4, squares 36 + 36 + 0, / 2 = 36
    expect(marginSigma([3])).toBeNull()
  })
})

describe('ALG-ELO-04 sports without a verified method stay unavailable', () => {
  it('only sourced methods are registered; the rest say why', () => {
    expect(Object.keys(RATING_METHODS).sort()).toEqual(['basketball', 'football', 'ice-hockey', 'tennis'])
    for (const key of ['baseball', 'american-football', 'cricket', 'handball', 'volleyball']) {
      expect(ratingMethod(key)).toEqual({ status: 'unavailable', reason: `No verified rating method for ${key}: the research found no primary source for its constants.` })
    }
    expect(ratingMethod('basketball')).toMatchObject({ status: 'not-fitted', method: '538 NBA Elo' })
    expect(ratingMethod('basketball').reason).toContain('margin σ')
  })
  it('no unverified constant appears in the rating code', async () => {
    const { readFileSync } = await import('node:fs')
    const code = ['elo', 'glicko2', 'pi', 'index'].map((f) => readFileSync(new URL(`../../shared/ratings/${f}.mjs`, import.meta.url), 'utf8')).join('\n')
    expect(code).not.toMatch(/250\s*\/|EloDiff\s*\/\s*25\b|2\.2\s*\/|sigma:\s*1[1-3]\b|25\s*\/\s*3/)
  })
  it('modelPredict publishes nothing for any sport and gives the sport\'s reason', () => {
    for (const sport of SPORTS) {
      const out = modelPredict({ home: 'A', away: 'B' }, sport, '2026-12-05')
      expect(out).toMatchObject({ probs: null, tips: [], status: 'unavailable' })
      expect(out.reason).toContain(ratingMethod(sport.key).reason)
    }
  })
})
