// Fingerprints of what was posted (iteration 195).
import { describe, it, expect } from 'vitest'
import { fingerprint, postings, recordPosted } from '../../scripts/lib/posted-record.mjs'

/** @typedef {import('../../scripts/lib/posted-record.mjs').PostedEntry} PostedEntry */
const leg = (/** @type {string} */ home, over = {}) => ({ matchId: home, sport: 'football', home, away: 'Away', kickoffUtc: '2026-12-05T15:00:00Z', link: 'https://source.test/x', market: 'Match Result', pick: `${home} to win`, backers: ['sm', 'sk'], tier: 'expert', prob: 0.6, odds: 1.8, result: undefined, ...over })
const ticket = (/** @type {object[]} */ ...legs) => ({ status: 'built', size: legs.length, ticket: 1, combinedProb: 0.36, legs })
const day = (/** @type {object} */ over = {}) => ({ slateDate: '2026-12-05', accumulators: [ticket(leg('Ants'), leg('Bees')), { status: 'short', size: 4 }], accumulatorsMeta: { builtAt: '2026-12-05T00:01:00.000Z' }, ...over })
const NOW = new Date('2026-12-05T00:02:00Z')
function memory() {
  /** @type {PostedEntry[]} */
  const log = []
  /** @type {Map<string, string>} */
  const files = new Map()
  return { log, files, listPosted: async () => [...log], appendPosted: async (/** @type {PostedEntry} */ e, /** @type {string} */ text) => { if (e.n !== log.length + 1) return false; log.push(e); files.set(e.hash, text); return true } }
}

describe('the record of posted accumulators', () => {
  it('writes the selections to a file whose SHA-256 is its fingerprint, with nothing of the sources behind them', async () => {
    const store = memory()
    const [e] = await recordPosted(store, day(), { now: NOW })
    const text = store.files.get(e.hash) ?? ''
    expect(fingerprint(text)).toBe(e.hash)
    expect(JSON.parse(text)).toMatchObject({
      n: 1, previous: null, date: '2026-12-05', kind: 'daily', version: 1, postedAt: '2026-12-05T00:01:00.000Z', recordedAt: NOW.toISOString(), firstKickOff: '2026-12-05T15:00:00.000Z',
      accumulators: [{ size: 2, number: 1, estimatedChance: 0.36, selections: [{ match: 'Ants v Away', sport: 'football', date: '2026-12-05', kickOff: '2026-12-05T15:00:00.000Z', market: 'Match Result', pick: 'Ants to win' }, {}] }],
    })
    expect(text).not.toMatch(/source\.test|backers|expert|"sm"|1\.8|"prob"/)
    expect(e).toMatchObject({ accumulators: 1, unknownKickOffs: 0 })
  })

  it('adds nothing while the selections stay the same, whatever results, summaries and kick-offs do', async () => {
    const store = memory()
    await recordPosted(store, day(), { now: NOW })
    const later = day({ accumulators: [{ ...ticket(leg('Ants', { result: 'won', kickoffUtc: '2026-12-05T16:00:00Z' }), leg('Bees')), ai: { summary: 'x' } }] })
    expect(await recordPosted(store, later, { now: new Date('2026-12-05T20:00:00Z') })).toEqual([])
    expect(store.log).toHaveLength(1)
  })

  it('a changed or withdrawn set is a new version beside the old one, each naming the fingerprint before it', async () => {
    const store = memory()
    const [first] = await recordPosted(store, day(), { now: NOW })
    const [second] = await recordPosted(store, day({ accumulators: [ticket(leg('Ants'), leg('Cats'))] }), { now: NOW })
    const [gone] = await recordPosted(store, day({ accumulators: [] }), { now: NOW })
    expect([first, second, gone].map((e) => [e.n, e.version, e.accumulators, e.previous])).toEqual([[1, 1, 1, null], [2, 2, 1, first.hash], [3, 3, 0, second.hash]])
    expect(store.files.has(first.hash)).toBe(true)
  })

  it('records combos and each mixed batch on their own, and nothing provisional or never posted', async () => {
    const mixed = { batches: [1, 2].map((batch) => ({ id: `b${batch}`, batch, builtAt: '2026-12-05T00:01:00.000Z', tickets: [ticket(leg(`Dogs${batch}`, { date: '2026-12-06' }), leg('Bees', { kickoffUtc: null }))] })) }
    const store = memory()
    await recordPosted(store, day({ combos: { builtAt: '2026-12-05T00:01:00.000Z', tickets: [] }, mixed }), { now: NOW })
    expect(store.log.map((e) => [e.kind, e.batch, e.unknownKickOffs])).toEqual([['daily', undefined, 0], ['mixed', 1, 1], ['mixed', 2, 1]])
    expect(JSON.parse(store.files.get(store.log[1].hash) ?? '').accumulators[0].selections[0].date).toBe('2026-12-06')
    expect(postings(day({ accumulatorsMeta: { provisional: true } })).some((p) => p.kind === 'daily')).toBe(false)
  })

  it('looks again when another run added one first, and gives up rather than loop', async () => {
    const store = memory()
    const real = store.appendPosted
    let raced = false
    store.appendPosted = async (e, t) => {
      if (!raced) { raced = true; await real({ ...e, date: '2026-12-04', hash: 'other' }, 'x') }
      return real(e, t)
    }
    const [e] = await recordPosted(store, day(), { now: NOW })
    expect(e).toMatchObject({ n: 2, previous: 'other' })
    await expect(recordPosted({ listPosted: async () => [], appendPosted: async () => false }, day())).rejects.toThrow('keeps changing')
  })
})
