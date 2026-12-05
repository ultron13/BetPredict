import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdtemp, writeFile, readFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { run, rebuild } from '../../scripts/rebuild-accas.mjs'
import { slate, match, tip } from '../fixtures.mjs'

/** A slate whose legs are expert picks (no estimate), plus one retired-model tip per match. */
function stored(date = '2026-12-04', n = 12) {
  const ms = Array.from({ length: n }, (_, i) => match({
    id: `m${i}`, home: `H${i}`, away: `A${i}`, probs: null,
    tips: [i % 2 ? tip('sm', 'Total Goals', 'Over 2.5') : tip('sm', 'Match Result', `H${i} to win`), tip('model', 'Match Result', `A${i} to win`, { prob: 0.9 })],
  }))
  return slate(date, [{ key: 'football', name: 'Football', matches: ms }], { accumulators: [{ id: 'acca-6', size: 6, status: 'built', legs: [] }] })
}

function memoryStore(slates, { down = false } = {}) {
  const db = new Map(slates.map((s) => [s.slateDate, structuredClone(s)]))
  return {
    db,
    getClient: vi.fn(async () => { if (down) throw new Error('ECONNREFUSED') }),
    listDates: vi.fn(async () => [...db.keys()].sort().reverse()),
    getSlate: vi.fn(async (d) => structuredClone(db.get(d) ?? null)),
    saveSlate: vi.fn(async (d, s) => { db.set(d, structuredClone(s)) }),
    closeStore: vi.fn(async () => {}),
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('rebuild-accas (ACCA-T-10)', () => {
  it('rebuilds the latest Redis slate into tickets without any network call, and materialises the snapshot', async () => {
    const fetch = vi.fn(() => { throw new Error('no network in this test') })
    vi.stubGlobal('fetch', fetch)
    const dir = await mkdtemp(join(tmpdir(), 'bp-rebuild-'))
    const store = memoryStore([stored('2026-12-03'), stored('2026-12-04')])
    const log = vi.fn()
    const out = await run({ dataDir: dir, store, log, now: new Date('2026-12-05T08:00:00Z') })
    expect(fetch).not.toHaveBeenCalled()
    expect(out.from).toBe('redis')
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
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/tickets per size 6×6/))
    expect(store.closeStore).toHaveBeenCalled()
  })

  it('rebuilds a named Redis date, and summarises only with --ai', async () => {
    const store = memoryStore([stored('2026-12-03'), stored('2026-12-04')])
    const dir = await mkdtemp(join(tmpdir(), 'bp-rebuild-'))
    const summarise = vi.fn(async () => ({ status: 'ok', count: 1 }))
    await run({ date: '2026-12-03', dataDir: dir, store, summarise, log: () => {} })
    expect(summarise).not.toHaveBeenCalled()
    await run({ date: '2026-12-03', ai: true, aiKey: 'k', dataDir: dir, store, summarise, log: () => {} })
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

  it('keeps the raw tips while building from the normalised slate', () => {
    const s = rebuild(stored(), { now: new Date('2026-12-05T00:00:00Z') })
    expect(s.sports[0].matches[0].tips[1]).toMatchObject({ source: 'model', prob: 0.9 })
    expect(s.accumulators.some((a) => a.legs.some((l) => l.backers.includes('model')))).toBe(false)
  })
})
