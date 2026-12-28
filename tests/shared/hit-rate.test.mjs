// Iteration 90 (UX review O-2, AN-1, X-1): hit rates carry what the prices implied, and claim no
// more precision than the sample has.
import { describe, it, expect } from 'vitest'
import { computeStats } from '../../scripts/lib/stats.mjs'
import { ratePct, rateValue, rateTone, pricedText } from '../../src/lib/analytics.js'
import { match, slate, tip } from '../fixtures.mjs'

const D = '2026-12-05'
/** A settled match whose only tip has these odds. @param {string} id @param {string} status @param {object} price */
const settled = (id, status, price) => match({
  id, home: `Home${id}`, away: `Away${id}`,
  tips: [{ ...tip('sm', 'Match Result', `Home${id} to win`), ...price }],
  result: { status, score: status === 'won' ? '1-0' : '0-1', tip: { source: 'sm', market: 'Match Result', pick: `Home${id} to win` }, tipResults: [status] },
})
const quoted = (/** @type {number} */ odds) => ({ odds, oddsKind: 'quoted' })

describe('what the prices implied', () => {
  it('compares the same picks: only those with a real price count, on both sides', () => {
    const st = computeStats([slate(D, [{ key: 'football', name: 'Football', matches: [
      settled('a', 'won', quoted(1.25)), settled('b', 'lost', quoted(2.5)),
      settled('c', 'won', { odds: null, oddsKind: null }), settled('d', 'won', { odds: 1.5, oddsKind: 'model-fair' }),
    ] }])], new Date(`${D}T23:00:00Z`))
    for (const row of [st.overall, st.bySource.sm, st.bySport.football, st.byMarket['Match Result'], st.predictions.overall, st.predictions.bySource.sm]) {
      expect(row).toMatchObject({ won: 3, lost: 1, priced: { n: 2, won: 1 } })
      expect(row?.priced?.implied).toBeCloseTo(0.8 + 0.4, 10)
    }
    expect(pricedText(st.overall)).toBe('Priced picks: 1 of 2 won, odds implied 60%')
  })

  it('leaves out void picks and half wins, and says nothing without prices', () => {
    const half = settled('h', 'won', quoted(1.9))
    half.result.tipResults = ['half-won']
    const st = computeStats([slate(D, [{ key: 'football', name: 'Football', matches: [half, settled('v', 'void', quoted(2))] }])], new Date(`${D}T23:00:00Z`))
    expect(st.overall.priced).toBeUndefined()
    expect(st.predictions.overall.priced).toBeUndefined()
    expect(pricedText(st.overall)).toBe('')
    expect(pricedText(null)).toBe('')
  })
})

describe('how a hit rate is written', () => {
  it('a small sample leads with the count, not a highlighted percentage', () => {
    const row = { won: 5, lost: 1, settled: 6, accuracy: 83.3 }
    expect([rateValue(row), ratePct(row), rateTone(row)]).toEqual(['5 of 6', '83%', undefined])
  })
  it('whole percentages under 100 picks, one decimal from there', () => {
    expect(rateValue({ won: 28, lost: 23, settled: 51 })).toBe('55%')
    // Void picks are in "settled" but are neither won nor lost (live, 10 December: 53% for 31 of 56).
    expect([rateValue({ won: 31, lost: 25, settled: 58 }), rateValue({ won: 1, lost: 1, settled: 3 }), ratePct({ won: 0, lost: 0, settled: 2 })]).toEqual(['55%', '1 of 2', '—'])
    expect([rateValue({ won: 279, lost: 238 }), rateTone({ won: 279, lost: 238 })]).toEqual(['54%', 'lead'])
    expect(ratePct({ won: 280, lost: 237 })).toBe('54.2%')
    expect(ratePct({ settled: 4, accuracy: 75 })).toBe('75%')
  })
  it('nothing graded is a dash', () => {
    expect([rateValue(null), rateValue({ won: 0, lost: 0 }), ratePct({ settled: 0, accuracy: null })]).toEqual(['—', '—', '—'])
  })
})
