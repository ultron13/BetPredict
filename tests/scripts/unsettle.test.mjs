import { describe, it, expect, vi } from 'vitest'
import { match, tip, slate } from '../fixtures.mjs'
import { unsettleSlate, parseArgs, run } from '../../scripts/unsettle.mjs'

const graded = (over) => match({
  id: 'radnicki-vs-partizan', home: 'Radnički 1923', away: 'FK Partizan', league: 'SERBIA - SUPER LIGA',
  kickoffUtc: '2026-12-10T12:00:00.000Z',
  tips: [tip('sa', 'Match Result', 'FK Partizan to win')],
  result: { status: 'won', score: '1-2', tip: { source: 'sa', market: 'Match Result', pick: 'FK Partizan to win' }, tipResults: ['won'], settledAt: '2026-12-10T13:10:00.000Z' },
  ...over,
})
const AT = new Date('2026-12-11T08:00:00Z')

describe('I-24 slice 5: un-settle a wrongly graded match', () => {
  it('IMP-24-10 removes the result of the named fixture only, keeps an audit record, and clears mixed-ticket legs that copied it', () => {
    const other = match({ id: 'a-vs-b', home: 'Napoli', away: 'Juventus', result: { status: 'lost', score: '0-0', tipResults: ['lost', 'lost'] } })
    const s = slate('2026-12-10', [{ key: 'football', matches: [graded(), other] }])
    s.mixed = { batches: [{ tickets: [{ size: 2, legs: [
      { sport: 'football', matchId: 'radnicki-vs-partizan', date: '2026-12-10', home: 'Radnički 1923', away: 'FK Partizan', result: 'won' },
      { sport: 'football', matchId: 'a-vs-b', date: '2026-12-10', result: 'lost' },
    ] }] }] }
    const out = unsettleSlate(s, { date: '2026-12-10', home: 'Radnicki 1923', away: 'Partizan', reason: 'in-play TheSportsDB score', now: AT })
    expect(out).toEqual({ matches: 1, legs: 1 })
    const [m, o] = s.sports[0].matches
    expect(m.result).toBeUndefined()
    expect(m.resultRemoved).toEqual([{ score: '1-2', status: 'won', settledAt: '2026-12-10T13:10:00.000Z', removedAt: AT.toISOString(), reason: 'in-play TheSportsDB score' }])
    expect(o.result.score).toBe('0-0')
    expect(s.mixed.batches[0].tickets[0].legs.map((l) => l.result)).toEqual([undefined, 'lost'])
  })

  it('IMP-24-11 needs the fixture date to agree (kick-off date, or the slate date when there is none); each name given must be words of the stored name', () => {
    const s = slate('2026-12-09', [{ key: 'football', matches: [graded({ kickoffUtc: '2026-12-09T12:00:00.000Z' })] }])
    expect(unsettleSlate(s, { date: '2026-12-10', home: 'Radnicki 1923', away: 'FK Partizan', reason: 'x', now: AT })).toEqual({ matches: 0, legs: 0 })
    const n = slate('2026-12-10', [{ key: 'football', matches: [graded({ kickoffUtc: null })] }])
    expect(unsettleSlate(n, { date: '2026-12-10', home: 'radnicki', away: 'Partizan', reason: 'x', now: AT }).matches).toBe(1)
    // a different team that merely shares a word is not matched
    const d = slate('2026-12-10', [{ key: 'football', matches: [graded()] }])
    expect(unsettleSlate(d, { date: '2026-12-10', home: 'Radnicki Nis', away: 'FK Partizan', reason: 'x', now: AT }).matches).toBe(0)
  })

  it('IMP-24-12 parseArgs requires date, home, away and reason; --apply is off by default', () => {
    expect(parseArgs(['--date', '2026-12-10', '--home', 'Radnicki 1923', '--away', 'FK Partizan', '--reason', 'in-play score'])).toEqual({ date: '2026-12-10', home: 'Radnicki 1923', away: 'FK Partizan', reason: 'in-play score', apply: false })
    expect(parseArgs(['--date=2026-12-10', '--home=A', '--away=B', '--reason=r', '--apply']).apply).toBe(true)
    expect(() => parseArgs(['--date', '10-12-2026', '--home', 'A', '--away', 'B', '--reason', 'r'])).toThrow(/YYYY-MM-DD/)
    expect(() => parseArgs(['--date', '2026-12-10', '--home', 'A', '--away', 'B'])).toThrow(/--reason/)
  })

  it('IMP-24-13 run scans every retained slate, saves only with --apply, and says what it found', async () => {
    const slates = {
      '2026-12-10': slate('2026-12-10', [{ key: 'football', matches: [graded()] }]),
      '2026-12-11': slate('2026-12-11', [{ key: 'football', matches: [match()] }]),
    }
    const saveSlate = vi.fn(async (d, s) => { slates[d] = s })
    const store = { getClient: async () => {}, closeStore: vi.fn(async () => {}), listDates: async () => Object.keys(slates), getSlate: async (d) => structuredClone(slates[d]), saveSlate }
    const log = { log: vi.fn() }
    const args = { date: '2026-12-10', home: 'Radnicki 1923', away: 'FK Partizan', reason: 'r' }
    expect(await run({ ...args, apply: false }, { store, now: () => AT, log })).toEqual({ matches: 1, legs: 0, saved: [] })
    expect(saveSlate).not.toHaveBeenCalled()
    expect(log.log.mock.calls.flat().join('\n')).toMatch(/dry run.*--apply/i)
    expect(await run({ ...args, apply: true }, { store, now: () => AT, log })).toEqual({ matches: 1, legs: 0, saved: ['2026-12-10'] })
    expect(slates['2026-12-10'].sports[0].matches[0].result).toBeUndefined()
    expect(store.closeStore).toHaveBeenCalledTimes(2)
  })
})
