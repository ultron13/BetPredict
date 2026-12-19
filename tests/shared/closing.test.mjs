// Phase 3: the closing line and closing-line value (shared/closing.mjs, iteration 51).
import { describe, it, expect } from 'vitest'
import { closingOf, laterClosing, stampClosing, closingValue, totalsPick } from '../../shared/closing.mjs'
import { carryForward } from '../../scripts/lib/slate.mjs'
import { match, tip, slate } from '../fixtures.mjs'

const KICK = '2026-12-05T15:00:00.000Z'
const priced = (snapshotAt, probs = { home: 0.5, draw: 0.3, away: 0.2 }, extra = {}) => match({
  probs, probsSource: 'market',
  market: { snapshotAt, commenceAt: KICK, best: { home: { price: 2.1, book: 'Bet A' }, away: { price: 0, book: 'Broken' } } },
  ...extra,
})

describe('closingOf', () => {
  it('takes a market snapshot made before kick-off, with its best prices', () => {
    expect(closingOf(priced('2026-12-05T14:00:00Z'))).toEqual({
      probs: { home: 0.5, draw: 0.3, away: 0.2 },
      best: { home: { price: 2.1, book: 'Bet A' } }, // an unusable price is left out
      snapshotAt: '2026-12-05T14:00:00.000Z',
      commenceAt: KICK,
    })
    expect(closingOf(priced('2026-12-05T14:00:00Z', { home: 0.6, draw: 0, away: 0.4 })).probs).toEqual({ home: 0.6, away: 0.4 }) // no draw
  })

  it('takes nothing once the match has started, from the model, or without both sides', () => {
    expect(closingOf(priced(KICK))).toBeNull()
    expect(closingOf(priced('2026-12-05T15:30:00Z'))).toBeNull()
    expect(closingOf(priced('2026-12-05T14:00:00Z', undefined, { probsSource: 'model' }))).toBeNull()
    // @ts-expect-error: no away probability, on purpose
    expect(closingOf(priced('2026-12-05T14:00:00Z', { home: 0.5, draw: 0.5 }))).toBeNull()
    expect(closingOf(match({ probsSource: 'market', market: { snapshotAt: '2026-12-05T14:00:00Z' } }))).toBeNull() // no kick-off
    expect(closingOf(null)).toBeNull()
  })
})

describe('laterClosing and stampClosing', () => {
  const at = (t) => ({ probs: { home: 0.5, away: 0.5 }, snapshotAt: t, commenceAt: KICK })
  it('keeps the later snapshot', () => {
    expect(laterClosing(at('2026-12-05T10:00:00Z'), at('2026-12-05T12:00:00Z')).snapshotAt).toBe('2026-12-05T12:00:00Z')
    expect(laterClosing(at('2026-12-05T12:00:00Z'), at('2026-12-05T10:00:00Z')).snapshotAt).toBe('2026-12-05T12:00:00Z')
    expect(laterClosing(null, at('2026-12-05T10:00:00Z')).snapshotAt).toBe('2026-12-05T10:00:00Z')
    expect(laterClosing(at('2026-12-05T10:00:00Z'), undefined).snapshotAt).toBe('2026-12-05T10:00:00Z')
    expect(laterClosing(null, null)).toBeNull()
  })

  it('updates a match only with a newer pre-kick-off snapshot', () => {
    const s = slate('2026-12-05', [{ key: 'football', matches: [priced('2026-12-05T14:00:00Z')] }])
    expect(stampClosing(s)).toBe(1)
    expect(stampClosing(s)).toBe(0) // same snapshot: unchanged
    const m = s.sports[0].matches[0]
    m.market.snapshotAt = '2026-12-05T15:20:00Z' // in-play odds
    m.probs = { home: 0.9, draw: 0.05, away: 0.05 }
    expect(stampClosing(s)).toBe(0)
    expect(m.closing.probs.home).toBe(0.5)
  })
})

describe('closingValue', () => {
  const m = { ...priced('2026-12-05T14:00:00Z'), closing: closingOf(priced('2026-12-05T14:00:00Z')) }
  it('is the price taken times the closing probability, less one', () => {
    expect(closingValue(tip('sm', 'Match Result', 'Arsenal to win', { odds: 2.2, oddsKind: 'quoted' }), m)).toBe(0.1)
    expect(closingValue(tip('oddsapi', 'Match Result', 'Draw', { odds: 3, oddsKind: 'bookmaker' }), m)).toBe(-0.1)
    expect(closingValue(tip('sm', 'Match Result', 'Chelsea to win', { odds: 4.5, oddsKind: 'quoted' }), m)).toBe(-0.1)
  })
  it('is null without a real price, a result pick or a close', () => {
    expect(closingValue(tip('model', 'Match Result', 'Arsenal to win', { odds: 1.9, oddsKind: 'model-fair' }), m)).toBeNull()
    expect(closingValue(tip('sm', 'Match Result', 'Arsenal to win'), m)).toBeNull()
    expect(closingValue(tip('sm', 'Total Goals', 'Over 2.5', { odds: 1.9, oddsKind: 'quoted' }), m)).toBeNull()
    expect(closingValue(tip('sm', 'Match Result', 'Arsenal to win', { odds: 2.2, oddsKind: 'quoted' }), { ...m, closing: null })).toBeNull()
    const noDraw = { ...m, closing: { ...m.closing, probs: { home: 0.6, away: 0.4 } } }
    expect(closingValue(tip('sm', 'Match Result', 'Draw', { odds: 3, oddsKind: 'quoted' }), noDraw)).toBeNull()
  })
})

describe('carryForward keeps the closing line across runs', () => {
  const run = (snapshotAt, probs) => slate('2026-12-05', [{ key: 'football', matches: [priced(snapshotAt, probs)] }])
  it('stamps a fresh slate, keeps the pre-kick-off close over in-play odds, and moves to a newer one', () => {
    const first = carryForward(null, run('2026-12-05T10:00:00Z'))
    expect(first.sports[0].matches[0].closing.snapshotAt).toBe('2026-12-05T10:00:00.000Z')
    const later = carryForward(first, run('2026-12-05T14:50:00Z', { home: 0.55, draw: 0.27, away: 0.18 }))
    expect(later.sports[0].matches[0].closing).toMatchObject({ snapshotAt: '2026-12-05T14:50:00.000Z', probs: { home: 0.55 } })
    const inPlay = carryForward(later, run('2026-12-05T15:40:00Z', { home: 0.9, draw: 0.07, away: 0.03 }))
    expect(inPlay.sports[0].matches[0].closing).toMatchObject({ snapshotAt: '2026-12-05T14:50:00.000Z', probs: { home: 0.55 } })
    const gone = carryForward(inPlay, slate('2026-12-05', [{ key: 'football', matches: [match()] }])) // odds no longer listed
    expect(gone.sports[0].matches[0].closing.snapshotAt).toBe('2026-12-05T14:50:00.000Z')
  })
})

describe('the closing totals line (iteration 52)', () => {
  const withTotals = (totals) => priced('2026-12-05T14:00:00Z', undefined, { totals })
  const t25 = { line: 2.5, over: 1.9, under: 1.95, probs: { over: 0.52, under: 0.48 }, method: 'power', bookmakers: 12 }

  it('keeps the totals line and its margin-free probabilities with the close', () => {
    expect(closingOf(withTotals(t25)).totals).toEqual({ line: 2.5, probs: { over: 0.52, under: 0.48 } })
    for (const bad of [null, { line: 2.5 }, { line: 'x', probs: { over: 0.5, under: 0.5 } }, { line: 2.5, probs: { over: 1.2, under: 0.5 } }, { line: 0, probs: { over: 0.5, under: 0.5 } }]) {
      expect(closingOf(withTotals(bad)).totals, JSON.stringify(bad)).toBeUndefined()
    }
  })

  it('reads over/under picks as settlement does', () => {
    expect(totalsPick(tip('sm', 'Total Goals', 'Over 2.5'))).toEqual({ side: 'over', line: 2.5 })
    expect(totalsPick(tip('sk', 'Over/Under', 'Under 3.5 goals'))).toEqual({ side: 'under', line: 3.5 })
    for (const [market, pick] of [['Team Goals', 'Arsenal Over 1.5'], ['Both Teams To Score', 'Yes'], ['Total Goals', 'Overs'], ['Match Result', 'Arsenal to win']]) {
      expect(totalsPick(tip('sm', market, pick)), `${market} ${pick}`).toBeNull()
    }
  })

  it('prices an over/under pick on the closing line only', () => {
    const m = withTotals(t25)
    m.closing = closingOf(m)
    expect(closingValue(tip('sm', 'Total Goals', 'Over 2.5', { odds: 2.1, oddsKind: 'quoted' }), m)).toBe(0.092)
    expect(closingValue(tip('oddsapi', 'Total Goals', 'Under 2.5', { odds: 1.95, oddsKind: 'bookmaker' }), m)).toBe(-0.064)
    expect(closingValue(tip('sm', 'Total Goals', 'Over 3.5', { odds: 3, oddsKind: 'quoted' }), m)).toBeNull() // another line
    expect(closingValue(tip('sm', 'Total Goals', 'Over 2.5', { odds: 1.9, oddsKind: 'model-fair' }), m)).toBeNull()
    expect(closingValue(tip('sm', 'Total Goals', 'Over 2.5', { odds: 2.1, oddsKind: 'quoted' }), priced('2026-12-05T14:00:00Z', undefined, { closing: closingOf(priced('2026-12-05T14:00:00Z')) }))).toBeNull() // no totals at the close
  })
})
