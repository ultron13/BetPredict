// S-13: performance budgets (TEST.md S13-1).
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { bundleProblems, slateProblems, slateMatchCount, loadBudgets, run } from '../../scripts/check-budgets.mjs'

const BUDGETS = { mainJs: { rawBytes: 1000, gzipBytes: 200 }, mainCss: { rawBytes: 500, gzipBytes: 100 }, slate: { gzipBytes: 300, rawBytes: 2000 } }
// Incompressible text of n bytes, so the gzip size grows with it.
const noise = (n) => randomBytes(n).toString('base64').slice(0, n)

let dir
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'budget-')); await mkdir(join(dir, 'assets')) })
afterEach(() => rm(dir, { recursive: true, force: true }))

describe('bundleProblems (S13-1)', () => {
  it('passes a build inside its budgets', async () => {
    await writeFile(join(dir, 'assets', 'index-abc.js'), 'x'.repeat(900))
    await writeFile(join(dir, 'assets', 'index-abc.css'), 'y'.repeat(400))
    await writeFile(join(dir, 'assets', 'Admin-zz.js'), noise(5000)) // a lazy chunk: not the main one
    expect(await bundleProblems(dir, BUDGETS)).toEqual([])
  })
  it('names each budget a build breaks, raw and gzipped', async () => {
    await writeFile(join(dir, 'assets', 'index-abc.js'), noise(1200))
    await writeFile(join(dir, 'assets', 'index-abc.css'), 'y'.repeat(400))
    const p = await bundleProblems(dir, BUDGETS)
    expect(p).toEqual([
      expect.stringMatching(/^main JS index-abc\.js is 1,200 B, over its 1,000 B budget$/),
      expect.stringMatching(/^main JS index-abc\.js is [\d,]+ B gzipped, over its 200 B budget$/),
    ])
  })
  it('a missing main chunk is a problem, not a pass', async () => {
    expect(await bundleProblems(dir, BUDGETS)).toEqual(['no main JS chunk (assets/index-*.js): run the build first', 'no main CSS file (assets/index-*.css): run the build first'])
  })
})

describe('slateProblems (S13-2)', () => {
  it('passes a slate inside its caps and names each one broken', () => {
    expect(slateProblems({ rawBytes: 1500, gzipBytes: 250 }, BUDGETS)).toEqual([])
    expect(slateProblems({ rawBytes: 2500, gzipBytes: 350 }, BUDGETS)).toEqual(['/api/slate is 2,500 B, over its 2,000 B budget', '/api/slate is 350 B gzipped, over its 300 B budget'])
  })
})

describe("slate budget scales with the day's matches (S13-3)", () => {
  const PER = { ...BUDGETS, slate: { ...BUDGETS.slate, gzipBytesPerMatch: 10, rawBytesPerMatch: 50 } }
  it('a busy day passes when each match stays inside its allowance', () => {
    // 60 matches: caps become 3,000 B raw and 600 B gzip (above the 2,000 / 300 floors).
    expect(slateProblems({ rawBytes: 2900, gzipBytes: 590, matches: 60 }, PER)).toEqual([])
  })
  it('growth per match still fails, with the match count named', () => {
    expect(slateProblems({ rawBytes: 3100, gzipBytes: 610, matches: 60 }, PER)).toEqual([
      '/api/slate is 3,100 B, over its 3,000 B budget (60 matches)',
      '/api/slate is 610 B gzipped, over its 600 B budget (60 matches)',
    ])
  })
  it('a quiet day keeps the fixed floor', () => {
    expect(slateProblems({ rawBytes: 1900, gzipBytes: 290, matches: 2 }, PER)).toEqual([])
    expect(slateProblems({ rawBytes: 2100, gzipBytes: 310, matches: 2 }, PER)).toEqual(['/api/slate is 2,100 B, over its 2,000 B budget', '/api/slate is 310 B gzipped, over its 300 B budget'])
  })
  it('without a per-match allowance or a count, only the floor applies', () => {
    expect(slateProblems({ rawBytes: 2100, gzipBytes: 100, matches: 1000 }, BUDGETS)).toEqual(['/api/slate is 2,100 B, over its 2,000 B budget'])
    expect(slateProblems({ rawBytes: 2100, gzipBytes: 100 }, PER)).toEqual(['/api/slate is 2,100 B, over its 2,000 B budget'])
  })
  it('counts the matches across sports; a body without sports counts 0', () => {
    expect(slateMatchCount({ sports: [{ matches: [{}, {}] }, { matches: [{}] }, {}] })).toBe(3)
    expect(slateMatchCount({})).toBe(0)
    expect(slateMatchCount(null)).toBe(0)
  })
  it('the committed slate budget has a per-match allowance with its reason', async () => {
    const b = (await loadBudgets()).slate
    expect(b).toMatchObject({ gzipBytesPerMatch: expect.any(Number), rawBytesPerMatch: expect.any(Number), reason: expect.stringMatching(/2026-12-12/) })
  })
})

describe('the committed budgets and the CLI', () => {
  it('every budget states its reason and sizes', async () => {
    const b = await loadBudgets()
    for (const k of ['mainJs', 'mainCss', 'slate']) expect(b[k]).toMatchObject({ rawBytes: expect.any(Number), gzipBytes: expect.any(Number), reason: expect.stringMatching(/2026-12-11/) })
  })
  it('exits 1 with the problems, 0 when within budget', async () => {
    await writeFile(join(dir, 'assets', 'index-abc.js'), noise(1200))
    await writeFile(join(dir, 'assets', 'index-abc.css'), 'y')
    const budgetsFile = join(dir, 'b.json')
    await writeFile(budgetsFile, JSON.stringify(BUDGETS))
    const lines = []
    expect(await run({ distDir: dir, budgetsFile, log: (l) => lines.push(l) })).toBe(1)
    expect(lines.join('\n')).toMatch(/over its 1,000 B budget/)
    await writeFile(join(dir, 'assets', 'index-abc.js'), 'x')
    expect(await run({ distDir: dir, budgetsFile, log: (l) => lines.push(l) })).toBe(0)
    expect(JSON.parse(await readFile(budgetsFile, 'utf8')).mainJs.rawBytes).toBe(1000) // never rewrites the budgets
  })
})

describe('B-39 API latency budget', () => {
  it('nearest-rank percentile', async () => {
    const { percentile } = await import('../../scripts/check-budgets.mjs')
    expect(percentile([], 95)).toBeNull()
    expect(percentile([5], 95)).toBe(5)
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10)
    expect(percentile([10, 1, 9, 2, 8, 3, 7, 4, 6, 5], 50)).toBe(5)
    expect(percentile([3, NaN, 1], 100)).toBe(3)
  })
  it('passes within budget, fails over it or with no samples, ignores unbudgeted routes', async () => {
    const { latencyProblems, loadBudgets } = await import('../../scripts/check-budgets.mjs')
    const budgets = { api: { p95Ms: { '/a': 1000, '/b': 1000 } } }
    expect(latencyProblems({ '/a': [100, 200, 900], '/b': [50], '/c': [9e9] }, budgets)).toEqual([])
    expect(latencyProblems({ '/a': [100, 1500], '/b': [] }, budgets)).toEqual(['/a p95 is 1500 ms, over its 1000 ms budget', '/b: no successful response to time'])
    // The committed budgets name the four public routes the smoke test times.
    const real = await loadBudgets()
    expect(Object.keys(real.api.p95Ms)).toEqual(['/api/health', '/api/dates', '/api/slate?tickets=count', '/api/stats'])
    expect(real.api.samples).toBeGreaterThanOrEqual(5)
  })
})
