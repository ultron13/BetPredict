// I-20 (user, 2026-12-08: "there should be a section for predictions generated, e.g. today and
// tomorrow, once it generated new bets"). I-19 dropped games a preview dated another day; the
// ones dated tomorrow now go to tomorrow's slate, stored outside the dated index (stats,
// settlement and the midnight build still see today as the newest day) with provisional
// tickets that the 00:01 build replaces.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dropOtherDayMatches, nextDaySlate } from '../../scripts/lib/exclusions.mjs'
import { carryForward } from '../../scripts/lib/slate.mjs'
import { buildAccumulators } from '../../shared/accumulators.mjs'
import { slate, match, tip } from '../fixtures.mjs'

const m = (id, kickoffUtc, p = 0.6) => match({
  id, home: `H${id}`, away: `A${id}`, kickoffUtc, probs: { home: p, draw: (1 - p) / 2, away: (1 - p) / 2 },
  tips: [tip('model', 'Match Result', `H${id} to win`, { prob: p }), tip('model', 'Total Goals', 'Over 2.5', { prob: 0.7 })],
})

afterEach(() => { vi.restoreAllMocks() })

describe('IMP-20 games dated tomorrow make tomorrow\'s slate', () => {
  it('IMP-20-1 dropOtherDayMatches hands back what it removed; nextDaySlate keeps only tomorrow\'s, by sport', () => {
    const s = slate('2026-12-08', [{ key: 'football', name: 'Football', matches: [
      m('today', '2026-12-08T19:45:00.000Z'),
      m('late', '2026-12-08T22:45:00.000Z'), // 00:45 on 9 Dec in Johannesburg
      m('ahead', '2027-01-04T20:00:00.000Z'),
    ] }, { key: 'basketball', name: 'Basketball', matches: [m('nba', '2026-12-09T17:00:00.000Z')] }])
    s.generatedAt = '2026-12-08T13:00:00.000Z'
    const out = dropOtherDayMatches(s, '2026-12-08')
    expect(out.taken.map((t) => `${t.sport.key}|${t.match.id}`).sort()).toEqual(['basketball|nba', 'football|ahead', 'football|late'])
    const next = nextDaySlate(s, out.taken, '2026-12-09')
    expect(next.slateDate).toBe('2026-12-09')
    expect(next.generatedAt).toBe('2026-12-08T13:00:00.000Z')
    expect(next.sports.map((sp) => [sp.key, sp.matches.map((x) => x.id), sp.count])).toEqual([['football', ['late'], 1], ['basketball', ['nba'], 1]])
    expect(next.totals).toEqual({ sports: 2, matches: 2, tips: 4 })
    expect(next.accumulators).toBeUndefined()
    // Nothing dated tomorrow: no slate.
    expect(nextDaySlate(s, [], '2026-12-09')).toBeNull()
  })

  it('IMP-20-2 provisional tickets are never carried forward: the next run rebuilds them', () => {
    const games = Array.from({ length: 8 }, (_, i) => m(`g${i}`, '2026-12-09T18:00:00.000Z'))
    const prev = slate('2026-12-09', [{ key: 'football', name: 'Football', matches: games }])
    prev.accumulators = buildAccumulators(prev)
    prev.accumulatorsMeta = { builtAt: '2026-12-08T13:00:00.000Z', provisional: true }
    const next = carryForward(prev, slate('2026-12-09', [{ key: 'football', name: 'Football', matches: [] }]))
    expect(next.accumulators).toBeUndefined()
    expect(next.sports[0].matches).toHaveLength(8) // the games themselves are kept
    // Final tickets still are.
    prev.accumulatorsMeta = { builtAt: '2026-12-09T00:01:00.000Z' }
    expect(carryForward(prev, slate('2026-12-09', [{ key: 'football', name: 'Football', matches: [] }])).accumulators).toBe(prev.accumulators)
  })
})

describe('IMP-20 the daily fetch saves tomorrow\'s slate', () => {
  it('IMP-20-3 run() stores tomorrow unindexed with provisional tickets and writes upcoming.json', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { stubNetwork } = await import('./net.mjs')
    stubNetwork([])
    const { run } = await import('../../scripts/fetch-predictions.mjs')
    const { createDb, memoryKv } = await import('../../scripts/lib/db.mjs')
    const db = createDb(memoryKv(), { log: { warn: () => {} } })
    const stored = new Map()
    const tomorrowGames = Array.from({ length: 8 }, (_, i) => m(`n${i}`, '2026-12-09T18:00:00.000Z'))
    // Today's stored slate (from an earlier run) holds games a preview dated tomorrow.
    stored.set('2026-12-08', slate('2026-12-08', [{ key: 'football', name: 'Football', matches: [m('t0', '2026-12-08T18:00:00.000Z'), ...tomorrowGames] }]))
    const save = vi.fn(async (d, p, opts) => { stored.set(d, structuredClone(p)); return opts })
    const dir = await mkdtemp(join(tmpdir(), 'bp-next-'))
    const out = join(dir, 'predictions.json')
    const today = await run({ dateISO: '2026-12-08', out, save, load: async (d) => structuredClone(stored.get(d) ?? null), aiKey: '', db: async () => db, env: {}, clock: () => new Date('2026-12-08T10:00:00Z') })
    expect(today.sports.flatMap((s) => s.matches).some((x) => x.id.startsWith('n'))).toBe(false)
    const call = save.mock.calls.find(([d]) => d === '2026-12-09')
    expect(call?.[2]).toEqual({ index: false })
    const next = call[1]
    expect(next.slateDate).toBe('2026-12-09')
    expect(next.sports.flatMap((s) => s.matches).map((x) => x.id).sort()).toEqual(tomorrowGames.map((g) => g.id).sort())
    expect(next.accumulatorsMeta.provisional).toBe(true)
    expect(next.accumulators.some((a) => a.status === 'built')).toBe(true)
    expect(JSON.parse(await readFile(join(dir, 'upcoming', '2026-12-09.json'), 'utf8')).slateDate).toBe('2026-12-09')
    // I-21: a mixed batch over today's and tomorrow's games is posted on today's slate.
    const [batch] = today.mixed.batches
    expect(batch).toMatchObject({ id: '2026-12-08-mix1', days: ['2026-12-08', '2026-12-09'] })
    expect(batch.tickets.some((t) => t.status === 'built' && Object.keys(t.days).length === 2)).toBe(true)
    // The day after has no games: no slate, no file.
    expect(save.mock.calls.some(([d]) => d === '2026-12-10')).toBe(false)
    // Today's save is the ordinary, indexed one.
    expect(save.mock.calls.find(([d]) => d === '2026-12-08')[2]).toBeUndefined()
  })
})

describe('games dated another day that no slate keeps', async () => {
  const { gamesOnNoSlate } = await import('../../scripts/lib/exclusions.mjs')
  // Live 2026-12-15: two Sportskeeda basketball verdicts reached no slate and the log said nothing.
  it('names those dated before today or after the last day saved ahead', () => {
    const sport = { key: 'basketball', name: 'Basketball', icon: 'b' }
    const taken = [
      { sport, match: { id: 'jazz', home: 'Utah Jazz', away: 'Minnesota Timberwolves', matchDate: '2026-12-14' } },
      { sport, match: { id: 'heat', home: 'Miami Heat', away: 'Orlando Magic', kickoffUtc: '2026-12-16T00:30:00Z' } }, // 16 Dec 02:30 in Johannesburg
      { sport, match: { id: 'lakers', home: 'LA Lakers', away: 'Phoenix Suns', matchDate: '2026-12-20' } },
    ]
    expect(gamesOnNoSlate(taken, ['2026-12-16', '2026-12-17'], 'Africa/Johannesburg')).toEqual([
      'basketball: Utah Jazz v Minnesota Timberwolves (2026-12-14)',
      'basketball: LA Lakers v Phoenix Suns (2026-12-20)',
    ])
    expect(gamesOnNoSlate([], ['2026-12-16'])).toEqual([])
  })
})
