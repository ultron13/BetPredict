// S-13: performance budgets (TEST.md S13-1).
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { bundleProblems, slateProblems, loadBudgets, run } from '../../scripts/check-budgets.mjs'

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
