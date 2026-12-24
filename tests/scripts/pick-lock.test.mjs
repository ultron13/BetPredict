// Iteration 123: picks are locked at kick-off. Before, a source's pick changed or added after the
// start, but before the result was read, was graded like any other.
import { describe, it, expect } from 'vitest'
import { carryForward } from '../../scripts/lib/slate.mjs'
import { settleMatch } from '../../scripts/lib/settlement.mjs'
import { setAsideLate } from '../../scripts/lib/pick-lock.mjs'
import { slate, match, tip } from '../fixtures.mjs'

const KO = '2026-12-05T15:00:00.000Z'
const EARLY = '2026-12-05T12:01:00.000Z'
const LATE = '2026-12-05T15:01:00.000Z'
const at = (t, retrievedAt, over = {}) => ({ ...t, retrievedAt, ...over })
const day = (runAt, tips, over = {}) => ({
  ...slate('2026-12-05', [{ key: 'football', name: 'Football', matches: [match({ id: 'm', home: 'Arsenal', away: 'Chelsea', kickoffUtc: KO, tips, ...over })] }]),
  generatedAt: runAt, ingest: { startedAt: runAt },
})
const only = (s) => s.sports[0].matches[0]
const picks = (m) => m.tips.map((t) => [t.source, t.market, t.pick])
const late = (m) => (m.tipHistory ?? []).filter((t) => t.lateAt).map((t) => [t.source, t.pick, t.lateAt])

describe('a match that has started keeps the picks it had', () => {
  it('a pick changed, added or repriced after kick-off does not reach the record', () => {
    const before = day(EARLY, [at(tip('sm', 'Match Result', 'Chelsea to win', { odds: 3, oddsKind: 'quoted' }), EARLY), at(tip('sk', 'Match Result', 'Draw', { odds: 3.4, oddsKind: 'quoted' }), EARLY)])
    const m = only(carryForward(before, day(LATE, [
      at(tip('sm', 'Match Result', 'Arsenal to win'), LATE),
      at(tip('sk', 'Match Result', 'Draw', { odds: 8, oddsKind: 'quoted' }), LATE),
      at(tip('sv', 'Match Result', 'Arsenal to win'), LATE),
    ])))
    expect(picks(m)).toEqual([['sm', 'Match Result', 'Chelsea to win'], ['sk', 'Match Result', 'Draw']])
    expect(m.tips[1].odds).toBe(3.4) // not the in-play price
    expect(late(m)).toEqual([['sm', 'Arsenal to win', LATE], ['sv', 'Arsenal to win', LATE]])
    settleMatch(m, { hg: 1, ag: 0 })
    expect(m.result.tipResults).toEqual(['lost', 'lost'])
  })

  it('a pick its source takes down after kick-off stays, and is graded', () => {
    const before = day(EARLY, [at(tip('sm', 'Match Result', 'Chelsea to win'), EARLY), at(tip('sm', 'Total Goals', 'Over 2.5'), EARLY)])
    const m = only(carryForward(before, day(LATE, [at(tip('sm', 'Total Goals', 'Over 2.5'), LATE)])))
    expect(picks(m)).toHaveLength(2)
    expect(m.tipHistory).toBeUndefined()
  })

  it('later runs list a late pick once, with the time it was first seen', () => {
    const before = day(EARLY, [at(tip('sm', 'Match Result', 'Draw'), EARLY)])
    const second = carryForward(before, day(LATE, [at(tip('sm', 'Match Result', 'Arsenal to win'), LATE)]))
    const third = '2026-12-05T16:01:00.000Z'
    const m = only(carryForward(second, day(third, [at(tip('sm', 'Match Result', 'Arsenal to win'), third)])))
    expect(late(m)).toEqual([['sm', 'Arsenal to win', LATE]])
  })

  it('locked picks take the names this run gives the teams, so they are still graded', () => {
    const before = day(EARLY, [at(tip('sm', 'Match Result', 'Aris to win'), EARLY)], { home: 'Aris', away: 'Chelsea' })
    const m = only(carryForward(before, day(LATE, [at(tip('sm', 'Match Result', 'Aris Limassol to win'), LATE)], { home: 'Aris Limassol', away: 'Chelsea' })))
    expect(picks(m)).toEqual([['sm', 'Match Result', 'Aris Limassol to win']])
    expect(late(m)).toEqual([])
  })
})

describe('a match first listed after its kick-off', () => {
  it('has no graded picks, with or without an earlier slate, and is counted so', () => {
    for (const prev of [null, day(EARLY, [], { id: 'other', home: 'Leeds', away: 'Hull' })]) {
      const next = carryForward(prev, day(LATE, [at(tip('sm', 'Match Result', 'Arsenal to win'), LATE)]))
      const m = next.sports[0].matches.find((x) => x.id === 'm')
      expect(m.tips).toEqual([])
      expect(m.hasExpert).toBe(false)
      expect(late(m)).toEqual([['sm', 'Arsenal to win', LATE]])
      expect(next.totals.tips).toBe(0)
      expect(settleMatch(m, { hg: 1, ag: 0 })).toBe(false)
    }
  })
})

describe('before kick-off, and without a stated one, nothing changes', () => {
  it('a changed pick replaces the old one', () => {
    for (const over of [{}, { kickoffUtc: null }]) {
      const run = over.kickoffUtc === null ? LATE : '2026-12-05T14:59:00.000Z'
      const before = day(EARLY, [at(tip('sm', 'Match Result', 'Draw'), EARLY)], over)
      const m = only(carryForward(before, day(run, [at(tip('sm', 'Match Result', 'Arsenal to win'), run)], over)))
      expect(picks(m)).toEqual([['sm', 'Match Result', 'Arsenal to win']])
      expect(m.tipHistory[0]).toMatchObject({ pick: 'Draw', replacedAt: run })
    }
  })
  it('a match moved to a later start takes picks again', () => {
    const before = day(EARLY, [at(tip('sm', 'Match Result', 'Draw'), EARLY)])
    const m = only(carryForward(before, day(LATE, [at(tip('sm', 'Match Result', 'Arsenal to win'), LATE)], { kickoffUtc: '2026-12-05T19:00:00.000Z' })))
    expect(picks(m)).toEqual([['sm', 'Match Result', 'Arsenal to win']])
  })
})

describe('settlement', () => {
  it('does not grade a late pick an earlier version stored, and takes the next one as the headline', () => {
    const m = match({ kickoffUtc: KO, tips: [at(tip('sm', 'Match Result', 'Arsenal to win'), LATE), at(tip('sk', 'Match Result', 'Draw'), LATE, { firstSeenAt: EARLY })] })
    expect(settleMatch(m, { hg: 1, ag: 0 })).toBe(true)
    expect(m.result).toMatchObject({ status: 'lost', tip: { source: 'sk' }, tipResults: ['lost'] })
    expect(late(m)).toEqual([['sm', 'Arsenal to win', LATE]])
  })
  it('keeps a pick whose time is only a day, or not known', () => {
    const m = { kickoffUtc: '2026-12-05T00:00:00.000Z', tips: [at(tip('fw', 'Match Result', 'Draw'), '2026-12-05'), tip('jb', 'Match Result', 'Draw')] }
    expect(setAsideLate(m)).toBe(0)
  })
})
