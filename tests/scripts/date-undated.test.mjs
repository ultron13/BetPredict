// B-14 (user 2026-12-17: "repair script"): 8 Dec's history still lists 9 Dec games with no
// date (stored before I-22 dated bettingexpert's fixtures). The repair copies each one's
// kick-off from the later slate that dates it. A dry run unless --apply; the slate keeps its
// expiry, so a repair never extends retention.
import { describe, it, expect, vi } from 'vitest'
import { match, tip, slate } from '../fixtures.mjs'
import { dateUndatedFrom, parseArgs, run } from '../../scripts/date-undated.mjs'

const AT = new Date('2026-12-17T17:00:00Z')
const g = (id, home, away, kickoffUtc) => match({ id, home, away, ...(kickoffUtc ? { kickoffUtc } : { kickoffUtc: null }), tips: [tip('be', 'Match Result', `${home} to win`)] })

function pair() {
  const eight = slate('2026-12-08', [
    { key: 'football', matches: [
      g('a', 'Arsenal', 'Brentford'), // undated; 9 Dec's slate dates it
      g('b', 'Chelsea', 'Fulham', '2026-12-08T20:00:00.000Z'), // dated: left alone
      g('c', 'Everton', 'Wolves'), // undated; not on 9 Dec's slate: left alone
      g('d', 'Spurs', 'Leeds'), // undated; on 9 Dec's slate but undated there too: left alone
    ] },
    { key: 'basketball', matches: [g('e', 'Lakers', 'Celtics')] },
  ])
  const nine = slate('2026-12-09', [
    { key: 'football', matches: [g('a9', 'Arsenal FC', 'Brentford', '2026-12-09T19:45:00.000Z'), g('d9', 'Spurs', 'Leeds')] },
    { key: 'basketball', matches: [g('e9', 'Lakers', 'Celtics', '2026-12-10T00:30:00.000Z')] },
    { key: 'ice-hockey', matches: [g('x', 'Arsenal', 'Brentford', '2026-12-09T18:00:00.000Z')] }, // another sport: never matched
  ])
  return { eight, nine }
}

describe('B-14 dateUndatedFrom', () => {
  it('dates only undated games that the later slate dates, by sport and teams, and records where from', () => {
    const { eight, nine } = pair()
    const changes = dateUndatedFrom(eight, nine, { now: AT })
    expect(changes).toEqual([
      { sport: 'football', id: 'a', home: 'Arsenal', away: 'Brentford', kickoffUtc: '2026-12-09T19:45:00.000Z' },
      { sport: 'basketball', id: 'e', home: 'Lakers', away: 'Celtics', kickoffUtc: '2026-12-10T00:30:00.000Z' },
    ])
    const [a, b, c, d] = eight.sports[0].matches
    expect(a.kickoffUtc).toBe('2026-12-09T19:45:00.000Z')
    expect(a.datedFrom).toEqual({ slate: '2026-12-09', id: 'a9', at: AT.toISOString(), reason: 'B-14' })
    expect(b.kickoffUtc).toBe('2026-12-08T20:00:00.000Z')
    expect(b.datedFrom).toBeUndefined()
    expect([c.kickoffUtc, d.kickoffUtc]).toEqual([null, null])
  })
  it('a second run changes nothing', () => {
    const { eight, nine } = pair()
    dateUndatedFrom(eight, nine, { now: AT })
    expect(dateUndatedFrom(eight, nine, { now: AT })).toEqual([])
  })
  it('never takes a kick-off earlier than the slate it repairs', () => {
    const eight = slate('2026-12-08', [{ key: 'football', matches: [g('a', 'Arsenal', 'Brentford')] }])
    const seven = slate('2026-12-09', [{ key: 'football', matches: [g('a9', 'Arsenal', 'Brentford', '2026-12-07T19:45:00.000Z')] }])
    expect(dateUndatedFrom(eight, seven, { now: AT })).toEqual([])
  })
})

describe('B-14 parseArgs', () => {
  it('needs --date and --from as dates, --from after --date; --apply is opt-in', () => {
    expect(parseArgs(['--date', '2026-12-08', '--from=2026-12-09'])).toEqual({ date: '2026-12-08', from: '2026-12-09', apply: false })
    expect(parseArgs(['--date', '2026-12-08', '--from', '2026-12-09', '--apply']).apply).toBe(true)
    expect(() => parseArgs(['--date', '2026-12-08'])).toThrow('--from is required')
    expect(() => parseArgs(['--date', '8 Dec', '--from', '2026-12-09'])).toThrow('YYYY-MM-DD')
    expect(() => parseArgs(['--date', '2026-12-09', '--from', '2026-12-08'])).toThrow('--from must be after --date')
  })
})

describe('B-14 run', () => {
  const storeWith = (slates) => ({
    getClient: vi.fn(async () => {}),
    getSlate: vi.fn(async (d) => slates[d] ?? null),
    replaceSlate: vi.fn(async () => true),
    closeStore: vi.fn(async () => {}),
  })
  const quiet = { log: () => {} }

  it('a dry run reports and saves nothing', async () => {
    const { eight, nine } = pair()
    const store = storeWith({ '2026-12-08': eight, '2026-12-09': nine })
    const out = await run({ date: '2026-12-08', from: '2026-12-09', apply: false }, { store, now: () => AT, log: quiet })
    expect(out).toEqual({ changed: 2, saved: false })
    expect(store.replaceSlate).not.toHaveBeenCalled()
    expect(store.closeStore).toHaveBeenCalled()
  })
  it('--apply rewrites the slate keeping its expiry', async () => {
    const { eight, nine } = pair()
    const store = storeWith({ '2026-12-08': eight, '2026-12-09': nine })
    const out = await run({ date: '2026-12-08', from: '2026-12-09', apply: true }, { store, now: () => AT, log: quiet })
    expect(out).toEqual({ changed: 2, saved: true })
    expect(store.replaceSlate).toHaveBeenCalledWith('2026-12-08', eight)
  })
  it('fails when either slate is gone, and saves nothing', async () => {
    const { eight } = pair()
    const store = storeWith({ '2026-12-08': eight })
    await expect(run({ date: '2026-12-08', from: '2026-12-09', apply: true }, { store, log: quiet })).rejects.toThrow('no slate for 2026-12-09')
    expect(store.replaceSlate).not.toHaveBeenCalled()
    expect(store.closeStore).toHaveBeenCalled()
  })
  it('fails rather than recreate a slate that expired between the read and the write', async () => {
    const { eight, nine } = pair()
    const store = { ...storeWith({ '2026-12-08': eight, '2026-12-09': nine }), replaceSlate: vi.fn(async () => false) }
    await expect(run({ date: '2026-12-08', from: '2026-12-09', apply: true }, { store, now: () => AT, log: quiet })).rejects.toThrow('expired')
  })
})
