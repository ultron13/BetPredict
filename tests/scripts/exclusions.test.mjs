import { describe, it, expect } from 'vitest'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadExcludedMatches, dropExcludedMatches, EXCLUDED_FILE } from '../../scripts/lib/exclusions.mjs'
import { slate, match, tip } from '../fixtures.mjs'

const usc = () => match({ id: 'usc-vs-pennstate', sport: 'basketball', home: 'USC', away: 'Penn State', tips: [tip('sk', 'Moneyline', 'USC to win')] })
const other = (id) => match({ id, sport: 'basketball', home: id, away: 'B', tips: [tip('sk', 'Moneyline', `${id} to win`), tip('sk', 'Total Points', 'Over 150')] })
const foot = () => match({ id: 'arsenal-vs-chelsea', tips: [tip('sm', 'Match Result', 'Arsenal to win')] })

function day() {
  return slate('2026-12-07', [
    { key: 'football', name: 'Football', count: 1, matches: [foot()] },
    { key: 'basketball', name: 'Basketball', count: 2, matches: [usc(), other('lakers')] },
  ], {
    totals: { sports: 2, matches: 3, tips: 4 },
    ingest: { tipsBySource: { sk: 3, sm: 1 }, providers: {} },
    accumulators: [
      { size: 2, ticket: 1, status: 'built', legs: [{ sport: 'basketball', matchId: 'usc-vs-pennstate' }, { sport: 'football', matchId: 'arsenal-vs-chelsea' }] },
      { size: 4, ticket: 1, status: 'built', legs: [{ sport: 'football', matchId: 'arsenal-vs-chelsea' }] },
      { size: 6, ticket: 2, status: 'built', legs: [{ sport: 'basketball', matchId: 'usc-vs-pennstate' }] },
    ],
  })
}

const USC = [{ id: 'usc-vs-pennstate', sport: 'basketball', reason: 'already played' }]

describe('excluded matches (EXCL-01..03)', () => {
  it('EXCL-01 drops the match from its sport and fixes the counts and the tips by source', () => {
    const s = day()
    const r = dropExcludedMatches(s, USC)
    expect(r.removed).toEqual(['basketball|usc-vs-pennstate'])
    const bb = s.sports.find((x) => x.key === 'basketball')
    expect(bb.matches.map((m) => m.id)).toEqual(['lakers'])
    expect(bb.count).toBe(1)
    expect(s.totals).toEqual({ sports: 2, matches: 2, tips: 3 })
    expect(s.ingest.tipsBySource).toEqual({ sk: 2, sm: 1 })
  })

  it('EXCL-02 reports the ticket sizes that held the match, and leaves the tickets to the caller', () => {
    const s = day()
    const r = dropExcludedMatches(s, USC)
    expect(r.sizesHit).toEqual([2, 6])
    expect(s.accumulators).toHaveLength(3)
  })

  it('EXCL-02b matches on sport and id: the same id in another sport stays; no list changes nothing', () => {
    const s = day()
    expect(dropExcludedMatches(s, [{ id: 'usc-vs-pennstate', sport: 'football' }])).toEqual({ removed: [], sizesHit: [] })
    expect(dropExcludedMatches(s, [])).toEqual({ removed: [], sizesHit: [] })
    expect(s.totals.matches).toBe(3)
  })

  it('EXCL-02c removes a sport left with no matches', () => {
    const s = slate('2026-12-07', [{ key: 'basketball', name: 'Basketball', count: 1, matches: [usc()] }, { key: 'football', name: 'Football', count: 1, matches: [foot()] }])
    dropExcludedMatches(s, USC)
    expect(s.sports.map((x) => x.key)).toEqual(['football'])
    expect(s.totals.sports).toBe(1)
  })

  it('EXCL-03 reads the list from JSON; a missing file is an empty list; a malformed one is an error', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'excl-'))
    const ok = join(dir, 'ok.json')
    await writeFile(ok, JSON.stringify({ matches: USC }))
    expect(await loadExcludedMatches(ok)).toEqual(USC)
    expect(await loadExcludedMatches(join(dir, 'none.json'))).toEqual([])
    const bad = join(dir, 'bad.json')
    await writeFile(bad, JSON.stringify({ matches: [{ id: 'x' }] }))
    await expect(loadExcludedMatches(bad)).rejects.toThrow(/sport/)
  })

  it('EXCL-03b the shipped list excludes USC v Penn State (basketball)', async () => {
    const list = await loadExcludedMatches(EXCLUDED_FILE)
    expect(list).toContainEqual(expect.objectContaining({ id: 'usc-vs-pennstate', sport: 'basketball' }))
  })
})
