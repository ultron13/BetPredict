// A1 de-margining (TEST.md §3.11, ALG-DM-01..08). Vectors from
// docs/research/ALGORITHMS_RESEARCH.md "Margin removal, odds 1.80 / 3.60 / 4.50".
import { describe, it, expect } from 'vitest'
import { impliedRaw, booksum, demargin, shinTwoWay, DEMARGIN_METHODS } from '../../shared/odds.mjs'
import { eventToEntry } from '../../scripts/lib/odds-api.mjs'

const ODDS = [1.8, 3.6, 4.5]
const close5 = (got, want) => want.forEach((w, i) => expect(got[i]).toBeCloseTo(w, 5))

describe('impliedRaw and booksum', () => {
  it('inverts decimal odds and sums them', () => {
    close5(impliedRaw(ODDS), [0.55556, 0.27778, 0.22222])
    expect(booksum(ODDS)).toBeCloseTo(1.05556, 5)
  })
  it('rejects prices that are not decimal odds above 1', () => {
    for (const bad of [[1.8, 1], [1.8, 0.5], [1.8, NaN], [1.8], [], [2, Infinity]]) {
      expect(() => impliedRaw(bad)).toThrow(RangeError)
    }
  })
})

describe('demargin (ALG-DM-01..05)', () => {
  it('ALG-DM-01 proportional', () => {
    const r = demargin(ODDS, 'proportional')
    close5(r.probs, [0.52632, 0.26316, 0.21053])
    expect(r.param).toBeNull()
  })
  it('ALG-DM-02 additive, M/n = 0.018519', () => {
    const r = demargin(ODDS, 'additive')
    close5(r.probs, [0.53704, 0.25926, 0.2037])
    expect(r.param).toBeCloseTo(0.018519, 6)
  })
  it('ALG-DM-03 power is the default, k = 1.056407', () => {
    const r = demargin(ODDS)
    expect(r.method).toBe('power')
    close5(r.probs, [0.53744, 0.25842, 0.20415])
    expect(r.param).toBeCloseTo(1.056407, 6)
  })
  it('ALG-DM-04 shin, z = 0.027923', () => {
    const r = demargin(ODDS, 'shin')
    close5(r.probs, [0.53427, 0.26024, 0.20549])
    expect(r.param).toBeCloseTo(0.027923, 6)
  })
  it('ALG-DM-05 odds ratio, OR = 1.094863', () => {
    const r = demargin(ODDS, 'oddsRatio')
    close5(r.probs, [0.53308, 0.25997, 0.20695])
    expect(r.param).toBeCloseTo(1.094863, 6)
  })
  it('reports the booksum and rejects an unknown method', () => {
    expect(demargin(ODDS, 'shin').booksum).toBeCloseTo(1.05556, 5)
    expect(() => demargin(ODDS, 'magic')).toThrow(/unknown/i)
  })
})

describe('properties of every method (ALG-DM-06)', () => {
  const books = [ODDS, [1.25, 6.5, 11], [2.1, 3.3, 3.6], [1.04, 15, 34], [1.9, 1.95], [1.5, 2.6], [3.1, 3.4, 2.45, 9]]
  for (const method of DEMARGIN_METHODS) {
    it(`${method}: sums to 1, stays in (0, 1) and keeps the price order`, () => {
      for (const o of books) {
        const { probs } = demargin(o, method)
        expect(Math.abs(probs.reduce((a, b) => a + b, 0) - 1)).toBeLessThan(1e-9)
        for (const p of probs) { expect(p).toBeGreaterThan(0); expect(p).toBeLessThan(1) }
        for (let i = 0; i < o.length; i++) for (let j = 0; j < o.length; j++) {
          if (o[i] < o[j]) expect(probs[i]).toBeGreaterThan(probs[j])
        }
      }
    })
    it(`${method}: already-fair odds come back unchanged`, () => {
      const fair = [2, 4, 4]
      close5(demargin(fair, method).probs, [0.5, 0.25, 0.25])
    })
  }
  it('every non-proportional method moves probability from longshots to the favourite here', () => {
    const prop = demargin(ODDS, 'proportional').probs
    for (const m of ['additive', 'power', 'shin', 'oddsRatio']) {
      const p = demargin(ODDS, m).probs
      expect(p[0]).toBeGreaterThan(prop[0])
      expect(p[2]).toBeLessThan(prop[2])
    }
  })
  it('additive refuses a book where it would give a longshot a negative probability', () => {
    // π = 0.990, 0.005, 0.25; B = 1.245, so M/n = 0.082 exceeds the longshot's 0.005.
    expect(() => demargin([1.01, 200, 4], 'additive')).toThrow(RangeError)
  })
})

describe('shinTwoWay (ALG-DM-07)', () => {
  it('is the additive method in closed form', () => {
    const [a, b] = shinTwoWay(1.9, 1.95)
    expect(a).toBeCloseTo(0.50675, 5)
    expect(b).toBeCloseTo(0.49325, 5)
    close5(demargin([1.9, 1.95], 'additive').probs, [a, b])
    expect(demargin([1.9, 1.95], 'proportional').probs[0]).toBeCloseTo(0.50649, 5)
  })
  it('agrees with the general Shin root-find on two outcomes', () => {
    for (const [a, b] of [[1.9, 1.95], [1.3, 3.4], [1.05, 9]]) {
      close5(demargin([a, b], 'shin').probs, shinTwoWay(a, b))
    }
  })
})

describe('eventToEntry uses the power method (ALG-DM-08)', () => {
  const book = (prices, last = '2026-12-05T10:00:00Z') => ({
    last_update: last,
    markets: [{ key: 'h2h', outcomes: Object.entries(prices).map(([name, price]) => ({ name, price })) }],
  })
  it('keeps full precision and records booksum, method, bookmakers and snapshot time', () => {
    const e = eventToEntry({
      home_team: 'H', away_team: 'A', commence_time: '2026-12-05T15:00:00Z',
      bookmakers: [book({ H: 1.8, Draw: 3.6, A: 4.5 }, '2026-12-05T09:00:00Z'), book({ H: 1.8, Draw: 3.6, A: 4.5 })],
    })
    expect(e.probs.home).toBeCloseTo(0.53744, 5)
    expect(e.probs.draw).toBeCloseTo(0.25842, 5)
    expect(e.probs.away).toBeCloseTo(0.20415, 5)
    expect(e.probs.home).not.toBe(Math.round(e.probs.home * 100) / 100)
    expect(e.market).toEqual({
      method: 'power', param: expect.any(Number), booksum: expect.any(Number),
      bookmakers: 2, snapshotAt: '2026-12-05T10:00:00.000Z', commenceAt: '2026-12-05T15:00:00.000Z',
      // Two identical books: a zero-width interval around the consensus, and their shared price as the best.
      intervals: { home: [0.5374, 0.5374], draw: [0.2584, 0.2584], away: [0.2041, 0.2041] }, intervalBooks: 2,
      best: { home: { price: 1.8, book: 'bookmaker' }, draw: { price: 3.6, book: 'bookmaker' }, away: { price: 4.5, book: 'bookmaker' } },
    })
    expect(e.market.booksum).toBeCloseTo(1.05556, 5)
  })
  it('falls back to the fetch time when bookmakers give no update time', () => {
    const e = eventToEntry({ home_team: 'H', away_team: 'A', bookmakers: [{ markets: book({ H: 1.5, A: 2.6 }).markets }] }, { now: new Date('2026-12-05T08:00:00Z') })
    expect(e.market.snapshotAt).toBe('2026-12-05T08:00:00.000Z')
    expect(e.probs.draw).toBe(0)
    expect(e.probs.home + e.probs.away).toBeCloseTo(1, 12)
  })
})
