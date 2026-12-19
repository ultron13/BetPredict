// Live 2026-12-14: the fetch merged "Al Ahly v Asyut Petrol" into "Al Ahly Cairo v Asyut
// Petroleum" (keeping the old id in formerIds). Four mixed tickets had a leg on the old id; it
// was found neither by id nor by teams ("Petrol" is not "Petroleum"), so it would stay pending.
import { describe, it, expect } from 'vitest'
import { legMatch, gradeLeg } from '../../shared/accumulators.mjs'
import { stampMixedResults } from '../../shared/mixed.mjs'
import { partial } from '../fixtures.mjs'

const D = '2026-12-14'
const merged = (result) => ({
  id: 'alahlycairo-vs-asyutpetroleum', formerIds: ['alahly-vs-asyutpetrol'], home: 'Al Ahly Cairo', away: 'Asyut Petroleum', kickoffUtc: `${D}T18:00:00.000Z`,
  tips: [{ source: 'sa', market: 'Match Result', pick: 'Al Ahly Cairo to win' }], ...(result ? { result } : {}),
})
const leg = { sport: 'football', matchId: 'alahly-vs-asyutpetrol', date: D, home: 'Al Ahly', away: 'Asyut Petrol', kickoffUtc: `${D}T18:00:00.000Z`, market: 'Match Result', pick: 'Al Ahly to win' }
const index = (...ms) => new Map(ms.map((m) => [`football|${m.id}`, m]))

describe('a ticket leg whose match was merged into another row', () => {
  it('is found by the earlier id, or by one team the same and the other akin', () => {
    expect(legMatch(leg, index(merged()))?.id).toBe('alahlycairo-vs-asyutpetroleum')
    const noFormer = { ...merged(), formerIds: undefined }
    expect(legMatch(leg, index(noFormer))?.id).toBe('alahlycairo-vs-asyutpetroleum')
    expect(legMatch({ ...leg, home: 'Zamalek', away: 'Pyramids' }, index(noFormer))).toBeUndefined()
    expect(legMatch({ ...leg, sport: 'basketball' }, index(noFormer))).toBeUndefined()
  })
  it('is graded from the merged row\'s score though its pick is worded for the old row', () => {
    const won = merged({ status: 'won', score: '3-0', tipResults: ['won'] })
    expect(gradeLeg({ ...leg, date: undefined }, index(won))).toBe('won')
    expect(gradeLeg({ ...leg, date: undefined, pick: 'Asyut Petrol to win' }, index(won))).toBe('lost')
    expect(gradeLeg({ ...leg, date: undefined }, index(merged()))).toBe('pending')
  })
  it('is stamped on a mixed ticket from its own day, though the game is also listed on another day', () => {
    const today = { slateDate: D, sports: [{ key: 'football', matches: [merged({ status: 'won', score: '2-1', tipResults: ['won'] })] }], mixed: { batches: [{ tickets: [{ legs: [{ ...leg }] }] }] } }
    const yesterday = { slateDate: '2026-12-13', sports: [{ key: 'football', matches: [{ ...merged(), id: 'al-ahly-cairo-vs-asyut-petroleum', formerIds: undefined }] }] }
    expect(stampMixedResults(partial(today), new Map([[D, partial(today)], ['2026-12-13', partial(yesterday)]]))).toBe(1)
    // stampMixedResults writes the grade onto the stored leg.
    expect(/** @type {{ result?: string }} */ (today.mixed.batches[0].tickets[0].legs[0]).result).toBe('won')
  })
})

describe('a merged row listing the teams the other way round', () => {
  it('turns the score round for the leg; without the merge it is another game', () => {
    const rev = { id: 'asyut-vs-ahly', formerIds: ['alahly-vs-asyutpetrol'], home: 'Asyut Petroleum', away: 'Al Ahly Cairo', tips: [], result: { status: 'won', score: '0-2', tipResults: [] } }
    expect(gradeLeg({ ...leg, date: undefined }, index(rev))).toBe('won') // Al Ahly won 2-0 away
    expect(gradeLeg({ ...leg, date: undefined, matchId: 'asyut-vs-ahly' }, index({ ...rev, formerIds: undefined }))).toBe('pending')
  })
})

describe('a saved bet\'s leg whose match was merged into another row', async () => {
  const { gradeSlip, asLegSaw } = await import('../../shared/slip.mjs')
  const slateWith = (m) => new Map([[D, { slateDate: D, sports: [{ key: 'football', matches: [m] }] }]])
  const slipLeg = (pick, market = 'Match Result') => ({ ...leg, key: `${D}|football|alahly-vs-asyutpetrol|${market}|${pick}`, market, pick })
  it('is graded with its own team names, so a pick worded for the old row is not void', () => {
    const won = merged({ status: 'won', score: '3-0', tipResults: ['won'] })
    expect(gradeSlip({ legs: [slipLeg('Asyut Petrol to win')] }, slateWith(won)).grades).toEqual(['lost'])
    expect(gradeSlip({ legs: [slipLeg('Al Ahly to win')] }, slateWith(won)).grades).toEqual(['won'])
  })
  it('reads a row listed the other way round in the leg\'s order (Double Chance, correct score)', () => {
    const rev = { id: 'asyut-vs-ahly', formerIds: ['alahly-vs-asyutpetrol'], home: 'Asyut Petroleum', away: 'Al Ahly Cairo', tips: [], result: { status: 'won', score: '0-2' } }
    expect(gradeSlip({ legs: [slipLeg('Al Ahly or Draw', 'Double Chance'), slipLeg('2-0', 'Correct Score')] }, slateWith(rev)).grades).toEqual(['won', 'won'])
  })
  it('leaves a match found by its own id, or not the leg\'s game, as it is', () => {
    const m = merged()
    expect(asLegSaw({ ...leg, matchId: m.id }, m)).toBe(m)
    expect(asLegSaw({ ...leg, home: 'Zamalek', away: 'Pyramids' }, m)).toBe(m)
    expect(asLegSaw(leg, null)).toBeNull()
  })
})
