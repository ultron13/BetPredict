// I-01 (PROMPT_IMPROVE.md): a fixture published on several slates (preview sites write days
// ahead) is one fixture: counted once in every statistic, on the slate whose date is its
// kick-off date when that is known. Stored history is never rewritten (dedupe on read).
import { describe, it, expect } from 'vitest'
import { fixtureIdentities, dedupeSlates, kickoffDate } from '../../shared/identity.mjs'
import { computeStats, summariseSlate, summariseSlates, accumulatorStats } from '../../scripts/lib/stats.mjs'
import { tip, match, slate } from '../fixtures.mjs'

const NOW = new Date('2026-12-07T08:00:00.000Z')
const cvl = (extra = {}) => match({
  id: 'chelsea-vs-liverpool', home: 'Chelsea', away: 'Liverpool', kickoff: 'TBD', kickoffUtc: null,
  tips: [tip('sm', 'Match Result', 'Chelsea to win')],
  result: { status: 'lost', score: '0-3', tip: { source: 'sm', market: 'Match Result', pick: 'Chelsea to win' }, tipResults: ['lost'] },
  ...extra,
})
const other = (id, home, away, status = 'won') => match({
  id, home, away, tips: [tip('sm', 'Match Result', `${home} to win`)],
  result: { status, score: '1-0', tip: { source: 'sm', market: 'Match Result', pick: `${home} to win` }, tipResults: [status] },
})
const acca = (date, legs) => ({ status: 'built', size: legs.length, ticket: 1, id: `${date}-${legs.length}-1`, legs })
const leg = (matchId, pick) => ({ sport: 'football', matchId, market: 'Match Result', pick, prob: 0.5 })

function twoSlates() {
  const d4 = slate('2026-12-04', [{ key: 'football', matches: [cvl(), other('a-vs-b', 'Arsenal', 'Brentford')] }])
  // "Chelsea" written differently on the second slate: the same team key
  const d5 = slate('2026-12-05', [{ key: 'football', matches: [cvl({ id: 'chelsea-fc-vs-liverpool', home: 'Chelsea FC' }), other('c-vs-d', 'Everton', 'Fulham', 'lost')] }])
  d4.accumulators = [acca('2026-12-04', [leg('chelsea-vs-liverpool', 'Chelsea to win'), leg('a-vs-b', 'Arsenal to win')])]
  d5.accumulators = [acca('2026-12-05', [leg('chelsea-fc-vs-liverpool', 'Chelsea to win'), leg('c-vs-d', 'Everton to win')])]
  return [d5, d4]
}

describe('I-01 each fixture counts once', () => {
  it('IMP-01-1 gives the same fixture on two slates one identity, and different fixtures their own', () => {
    const ids = fixtureIdentities(twoSlates())
    expect(ids.idOf.get('2026-12-04|football|chelsea-vs-liverpool')).toBe(ids.idOf.get('2026-12-05|football|chelsea-fc-vs-liverpool'))
    expect(ids.idOf.get('2026-12-04|football|a-vs-b')).not.toBe(ids.idOf.get('2026-12-05|football|c-vs-d'))
    expect(ids.duplicates.size).toBe(1)
  })

  it('IMP-01-2 counts it once in computeStats: overall, by source, by sport, daily, predictions, pending', () => {
    const st = computeStats(twoSlates(), NOW)
    expect(st.totalMatches).toBe(3)
    expect(st.overall).toMatchObject({ won: 1, lost: 2, n: 3 })
    expect(st.bySource.sm.n).toBe(3)
    expect(st.bySport.football.n).toBe(3)
    expect(st.predictions.overall.n).toBe(3)
    expect(st.daily.reduce((s, d) => s + d.n, 0)).toBe(3)
    expect(st.duplicates).toBe(1)
  })

  it('IMP-01-3 counts it once in the per-date summaries (Results), without changing a lone slate summary', () => {
    const slates = twoSlates()
    const rows = summariseSlates(slates)
    expect(rows.reduce((s, r) => s + r.settled, 0)).toBe(3)
    expect(rows.reduce((s, r) => s + r.total, 0)).toBe(3)
    expect(rows.find((r) => r.duplicates === 1)).toBeTruthy()
    // and names the copy left out, so the Results page can leave it out too (live 2026-12-14)
    const dup = rows.find((r) => r.duplicates === 1)
    expect(dup.duplicateIds).toHaveLength(1)
    expect(dup.duplicateIds[0]).toMatch(/^football\|chelsea-(fc-)?vs-liverpool$/)
    expect(rows.find((r) => r !== dup).duplicateIds).toEqual([])
    // one slate alone still counts everything it holds
    expect(summariseSlate(slates[0]).total).toBe(2)
  })

  it('IMP-01-4 counts a leg on that fixture once in accumulatorStats; both tickets still count and grade', () => {
    const st = accumulatorStats(twoSlates())
    expect(st[2].tickets).toBe(2)
    expect(st[2].lost).toBe(2)
    // legs: chelsea (once), arsenal, everton → 3 distinct, not 4
    expect(st[2].legs.n).toBe(3)
    expect(st[2].legs).toMatchObject({ won: 1, lost: 2 })
  })

  it('IMP-01-5 prefers the slate whose date is the kick-off date', () => {
    const early = slate('2026-12-04', [{ key: 'football', matches: [cvl({ kickoffUtc: '2026-12-05T17:30:00.000Z' })] }])
    const onDay = slate('2026-12-05', [{ key: 'football', matches: [cvl({ kickoffUtc: '2026-12-05T17:30:00.000Z' })] }])
    const later = slate('2026-12-06', [{ key: 'football', matches: [cvl()] }])
    const ids = fixtureIdentities([early, onDay, later])
    expect([...ids.duplicates].sort()).toEqual(['2026-12-04|football|chelsea-vs-liverpool', '2026-12-06|football|chelsea-vs-liverpool'])
    const rows = summariseSlates([early, onDay, later])
    expect(rows.find((r) => r.date === '2026-12-05').total).toBe(1)
    expect(rows.find((r) => r.date === '2026-12-04').total).toBe(0)
  })

  it('IMP-01-6 keeps separate fixtures apart: kick-offs on different dates, reversed teams, other sport, slates far apart', () => {
    const a = slate('2026-12-01', [{ key: 'football', matches: [cvl({ kickoffUtc: '2026-12-01T15:00:00.000Z' })] }, { key: 'basketball', matches: [cvl()] }])
    const b = slate('2026-12-03', [{ key: 'football', matches: [cvl({ kickoffUtc: '2026-12-03T15:00:00.000Z' }), cvl({ id: 'liverpool-vs-chelsea', home: 'Liverpool', away: 'Chelsea' })] }])
    const c = slate('2026-12-20', [{ key: 'football', matches: [cvl()] }])
    expect(fixtureIdentities([a, b, c]).duplicates.size).toBe(0)
  })

  it('IMP-01-7 does not rewrite stored history: the input slates are unchanged and a slate without duplicates is the same object', () => {
    const slates = twoSlates()
    const before = JSON.stringify(slates)
    const out = dedupeSlates(slates)
    expect(JSON.stringify(slates)).toBe(before)
    expect(out.some((s, i) => s === slates[i])).toBe(true)
    expect(out.flatMap((s) => s.sports.flatMap((sp) => sp.matches)).length).toBe(3)
  })

  it('IMP-01-8 a repeated entry on one slate does not make its own fixture on the next day a duplicate twice', () => {
    const a = slate('2026-12-04', [{ key: 'football', matches: [cvl(), cvl()] }])
    const b = slate('2026-12-05', [{ key: 'football', matches: [cvl()] }])
    const ids = fixtureIdentities([a, b])
    // both settled, no kick-off date: the latest slate is kept
    expect([...ids.duplicates]).toEqual(['2026-12-04|football|chelsea-vs-liverpool'])
    expect(new Set(ids.idOf.values()).size).toBe(1)
  })

  it('reads the kick-off date only from a full UTC time', () => {
    expect(kickoffDate({ kickoffUtc: '2026-12-05T17:30:00.000Z' })).toBe('2026-12-05')
    expect(kickoffDate(/** @type {object} */ ({ kickoffUtc: null, kickoff: '15:00' }))).toBeNull()
    expect(kickoffDate({ kickoffUtc: 'TBD' })).toBeNull()
  })
})
