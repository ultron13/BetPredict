import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdtemp, writeFile, readFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { run, rebuild, parseSizes } from '../../scripts/rebuild-accas.mjs'
import { slate, match, tip, partial } from '../fixtures.mjs'

/** A slate whose legs are expert picks (no estimate), plus one retired-model tip per match. */
function stored(date = '2026-12-04', n = 12) {
  const ms = Array.from({ length: n }, (_, i) => match({
    id: `m${i}`, home: `H${i}`, away: `A${i}`, probs: null,
    tips: [i % 2 ? tip('sm', 'Total Goals', 'Over 2.5') : tip('sm', 'Match Result', `H${i} to win`), tip('model', 'Match Result', `A${i} to win`, { prob: 0.9 })],
  }))
  return slate(date, [{ key: 'football', name: 'Football', matches: ms }], { accumulators: [{ id: 'acca-6', size: 6, status: 'built', legs: [] }] })
}

function memoryStore(slates, { down = false } = {}) {
  /** @type {import('../../scripts/lib/posted-record.mjs').PostedEntry[]} */
  const posted = []
  const db = new Map(slates.map((s) => [s.slateDate, structuredClone(s)]))
  return {
    db,
    posted,
    listPosted: async () => [...posted],
    appendPosted: async (e) => { posted.push(e); return true },
    getClient: vi.fn(async () => { if (down) throw new Error('ECONNREFUSED') }),
    listDates: vi.fn(async () => [...db.keys()].sort().reverse()),
    getSlate: vi.fn(async (d) => structuredClone(db.get(d) ?? null)),
    saveSlate: vi.fn(async (d, s) => { db.set(d, structuredClone(s)) }),
    closeStore: vi.fn(async () => {}),
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('rebuild-accas (ACCA-T-10)', () => {
  it("never puts a game that has kicked off into today's rebuilt tickets, but rebuilds a past slate whole", () => {
    // m0–m5 kicked off at 10:00 UTC; m6–m11 start at 18:00 UTC. Rebuilt at 12:00 UTC.
    const today = () => {
      const s = stored('2026-12-14')
      s.sports[0].matches.forEach((m, i) => { m.kickoffUtc = i < 6 ? '2026-12-14T10:00:00Z' : '2026-12-14T18:00:00Z' })
      return s
    }
    const now = new Date('2026-12-14T12:00:00Z')
    const started = new Set(['m0', 'm1', 'm2', 'm3', 'm4', 'm5'])
    const legsOf = (s) => s.accumulators.filter((a) => a.status === 'built').flatMap((a) => a.legs)
    for (const s of [rebuild(today(), { now }), rebuild(today(), { now, sizes: [2, 4] })]) {
      const legs = legsOf(s)
      expect(legs.length).toBeGreaterThan(0)
      expect(legs.filter((l) => started.has(l.matchId))).toEqual([])
    }
    // The same slate rebuilt the next day keeps every game: it is rebuilt as it stood.
    const past = legsOf(rebuild(today(), { now: new Date('2026-12-15T12:00:00Z') }))
    expect(past.some((l) => started.has(l.matchId))).toBe(true)
  })

  it('rebuilds the latest Redis slate into tickets without any network call, and materialises the snapshot', async () => {
    const fetch = vi.fn(() => { throw new Error('no network in this test') })
    vi.stubGlobal('fetch', fetch)
    const dir = await mkdtemp(join(tmpdir(), 'bp-rebuild-'))
    const store = memoryStore([stored('2026-12-03'), stored('2026-12-04')])
    const log = vi.fn()
    const out = await run({ dataDir: dir, store, log, now: new Date('2026-12-05T08:00:00Z') })
    expect(fetch).not.toHaveBeenCalled()
    expect(out.from).toBe('redis')
    // The rebuilt set is recorded as posted (iteration 195).
    expect(store.posted.map((e) => [e.date, e.kind])).toEqual([[out.date, 'daily']])
    expect(out.date).toBe('2026-12-04')
    const saved = store.db.get('2026-12-04')
    const sixes = saved.accumulators.filter((a) => a.size === 6 && a.status === 'built')
    expect(sixes.length).toBe(6)
    // Legs come from real expert picks only; the retired model's 90 % is never used.
    expect(sixes.every((a) => a.legs.every((l) => l.backers.includes('sm') && l.prob === null))).toBe(true)
    expect(saved.accumulatorsMeta).toMatchObject({ rebuilt: true, builtAt: '2026-12-05T08:00:00.000Z', ai: { status: 'skipped' } })
    expect(store.db.get('2026-12-03').accumulators).toHaveLength(1) // other dates untouched
    const snap = JSON.parse(await readFile(join(dir, 'predictions.json'), 'utf8'))
    expect(snap.accumulators.filter((a) => a.size === 6)).toHaveLength(6)
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/tickets per size 2×\d, 4×\d, 5×\d, 6×6/))
    expect(store.closeStore).toHaveBeenCalled()
  })

  it('rebuilds a named Redis date, and summarises only with --ai', async () => {
    const store = memoryStore([stored('2026-12-03'), stored('2026-12-04')])
    const dir = await mkdtemp(join(tmpdir(), 'bp-rebuild-'))
    const summarise = vi.fn(async () => ({ status: 'ok', count: 1 }))
    await run({ date: '2026-12-03', dataDir: dir, store, summarise: partial(summarise), log: () => {} })
    expect(summarise).not.toHaveBeenCalled()
    await run({ date: '2026-12-03', ai: true, aiKey: 'k', dataDir: dir, store, summarise: partial(summarise), log: () => {} })
    expect(summarise).toHaveBeenCalledTimes(1)
    expect(store.db.get('2026-12-03').accumulatorsMeta.ai).toEqual({ status: 'ok', count: 1 })
  })

  it('falls back to the static snapshot when Redis is down, and refuses a date it does not hold', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bp-rebuild-'))
    await mkdir(join(dir, 'history'))
    await writeFile(join(dir, 'predictions.json'), JSON.stringify(stored()))
    await writeFile(join(dir, 'history', '2026-12-04.json'), JSON.stringify(stored()))
    const store = memoryStore([], { down: true })
    const out = await run({ dataDir: dir, store, log: () => {} })
    expect(out.from).toBe('snapshot')
    const snap = JSON.parse(await readFile(join(dir, 'predictions.json'), 'utf8'))
    const hist = JSON.parse(await readFile(join(dir, 'history', '2026-12-04.json'), 'utf8'))
    expect(snap.accumulators.filter((a) => a.size === 6)).toHaveLength(6)
    expect(hist.accumulators).toEqual(snap.accumulators)
    await expect(run({ date: '2026-11-01', dataDir: dir, store, log: () => {} })).rejects.toThrow(/snapshot holds 2026-12-04/)
    const empty = await mkdtemp(join(tmpdir(), 'bp-rebuild-'))
    await expect(run({ dataDir: empty, store, log: () => {} })).rejects.toThrow(/no slate/)
  })

  it('refuses a snapshot that is not a usable slate, and leaves the file as it was', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bp-rebuild-'))
    const broken = { slateDate: '2026-12-04', sports: [{ key: 'football', matches: [{ id: 'm1', home: 'A' }] }] }
    await writeFile(join(dir, 'predictions.json'), JSON.stringify(broken))
    const store = memoryStore([], { down: true })
    await expect(run({ dataDir: dir, store, log: () => {} })).rejects.toThrow(/is not a usable slate: .*away/)
    expect(JSON.parse(await readFile(join(dir, 'predictions.json'), 'utf8'))).toEqual(broken)
  })

  it('keeps the raw tips while building from the normalised slate', () => {
    const s = rebuild(stored(), { now: new Date('2026-12-05T00:00:00Z') })
    expect(s.sports[0].matches[0].tips[1]).toMatchObject({ source: 'model', prob: 0.9 })
    expect(s.accumulators.some((a) => a.legs.some((l) => /** @type {{ backers: string[] }} */ (/** @type {unknown} */ (l)).backers.includes('model')))).toBe(false)
  })
})

describe('rebuild-accas --sizes (2-, 4- and 5-leg tickets added to a published slate)', () => {
  it('parses the size list and rejects sizes that do not exist', () => {
    expect(parseSizes(['2026-12-04'])).toBeNull()
    expect(parseSizes(['--sizes', '2,4,5'])).toEqual([2, 4, 5])
    expect(parseSizes(['--sizes=5'])).toEqual([5])
    expect(() => parseSizes(['--sizes', '3'])).toThrow(/comma-separated list of 2, 4, 5, 6/)
    expect(() => parseSizes(['--sizes'])).toThrow()
  })

  it('adds only the named sizes and keeps the other tickets and their AI summaries', () => {
    const s = stored()
    s.accumulators = rebuild(stored()).accumulators.filter((a) => a.size >= 6) // as published before
    const six = s.accumulators.find((a) => a.size === 6 && a.ticket === 1)
    six.ai = { summary: 'Kept.', model: 'm' }
    s.accumulatorsMeta = { builtAt: '2026-12-04T06:00:00.000Z', ai: { status: 'ok', count: 8 } }
    rebuild(s, { sizes: [5, 2, 4], now: new Date('2026-12-07T12:00:00Z') })
    expect([...new Set(s.accumulators.map((a) => a.size))].slice(0, 4)).toEqual([2, 4, 5, 6])
    expect(s.accumulators.filter((a) => a.size === 2 && a.status === 'built')).toHaveLength(6)
    expect(s.accumulators.find((a) => a.size === 6 && a.ticket === 1).ai).toEqual({ summary: 'Kept.', model: 'm' })
    expect(s.accumulatorsMeta).toEqual({ builtAt: '2026-12-04T06:00:00.000Z', ai: { status: 'ok', count: 8 }, rebuiltSizes: [2, 4, 5], rebuiltAt: '2026-12-07T12:00:00.000Z' })
  })

  it('with --ai summarises only the new sizes\' tickets', async () => {
    const store = memoryStore([stored('2026-12-04')])
    const dir = await mkdtemp(join(tmpdir(), 'bp-rebuild-'))
    const summarise = vi.fn(async (/** @type {{ size: number }[]} */ list, /** @type {{ max?: number }} */ _opts = {}) => ({ status: 'ok', count: list.length }))
    await run({ sizes: [2], ai: true, aiKey: 'k', dataDir: dir, store, summarise: partial(summarise), log: () => {} })
    const [list, opts] = summarise.mock.calls[0]
    expect(list.every((a) => a.size === 2)).toBe(true)
    expect(opts?.max).toBe(1)
    expect(store.db.get('2026-12-04').accumulatorsMeta.aiRebuiltSizes).toEqual({ status: 'ok', count: list.length })
  })

  it('EXCL-04 drops excluded matches before rebuilding, so no ticket holds one', () => {
    const s = rebuild(stored())
    expect(s.accumulators.some((a) => a.legs.some((l) => l.matchId === 'm0'))).toBe(true)
    rebuild(s, { excluded: [{ id: 'm0', sport: 'football' }] })
    expect(s.sports[0].matches.map((m) => m.id)).not.toContain('m0')
    expect(s.accumulators.some((a) => a.legs.some((l) => l.matchId === 'm0'))).toBe(false)
    expect(s.accumulatorsMeta.excludedMatches).toEqual(['football|m0'])
  })

  it('EXCL-04b with --sizes, also rebuilds every size whose kept tickets held an excluded match', () => {
    const s = rebuild(stored())
    rebuild(s, { sizes: [2], excluded: [{ id: 'm0', sport: 'football' }], now: new Date('2026-12-07T12:00:00Z') })
    expect(s.accumulators.some((a) => a.legs.some((l) => l.matchId === 'm0'))).toBe(false)
    expect(s.accumulatorsMeta.rebuiltSizes).toContain(2)
    expect(/** @type {number[]} */ (s.accumulatorsMeta.rebuiltSizes).length).toBeGreaterThan(1)
  })

  it('EXCL-04c run() applies the list it is given to the stored slate and saves it', async () => {
    const store = memoryStore([stored('2026-12-04')])
    const dir = await mkdtemp(join(tmpdir(), 'bp-rebuild-'))
    await run({ dataDir: dir, store, log: () => {}, excluded: [{ id: 'm1', sport: 'football' }] })
    const saved = store.db.get('2026-12-04')
    expect(saved.sports[0].matches.map((m) => m.id)).not.toContain('m1')
    expect(saved.accumulators.some((a) => a.legs.some((l) => l.matchId === 'm1'))).toBe(false)
  })
})
