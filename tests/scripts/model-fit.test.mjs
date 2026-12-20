// M-11: `npm run model:fit` writes config/models/football-dc.json from downloaded files (M11-2).
// Synthetic league files only; nothing is fetched.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { syntheticLeague, dcRates, outcomeProbs } from '../../scripts/lib/models/dixon-coles.mjs'
import { scoreMatrix } from '../../shared/models/score-matrix.mjs'
import { run, parseArgs, DEFAULT_OUT, divisionEntry, formatModelFile } from '../../scripts/model-fit.mjs'
import { toGames, backtestDivision } from '../../scripts/lib/models/dc-walkforward.mjs'
import { parseFootballDataCsv } from '../../scripts/lib/data/football-data-uk.mjs'
import { validateModelFile } from '../../shared/models/dc-file.mjs'
import { BOOTSTRAP_DRAWS } from '../../scripts/lib/models/dc-bootstrap.mjs'
import { PARAMETRIC_METHOD } from '../../scripts/lib/models/dc-dynamic.mjs'

const quiet = () => ({ log: vi.fn(), warn: vi.fn(), error: vi.fn() })
const dmy = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
const code = (y) => `${String(y % 100).padStart(2, '0')}${String((y + 1) % 100).padStart(2, '0')}`

async function writeLeague(dir, div, { seasons = 3, seed = 5 } = {}) {
  const { matches, truth } = syntheticLeague({ seed, seasons })
  const bySeason = new Map()
  for (const m of matches) {
    const d = new Date(m.date)
    const s = d.getUTCMonth() >= 7 ? d.getUTCFullYear() : d.getUTCFullYear() - 1
    const { lambda, mu, rho } = dcRates(truth, m.home, m.away)
    const odds = outcomeProbs(scoreMatrix(lambda, mu, rho)).map((p) => (1 / (p * 1.04)).toFixed(3))
    if (!bySeason.has(s)) bySeason.set(s, [])
    bySeason.get(s).push(`${div},${dmy(m.date)},15:00,${m.home},${m.away},${m.hg},${m.ag},${odds.join(',')}`)
  }
  for (const [s, lines] of bySeason) await writeFile(join(dir, `${div}-${code(s)}.csv`), ['Div,Date,Time,HomeTeam,AwayTeam,FTHG,FTAG,PSCH,PSCD,PSCA', ...lines].join('\n'))
}

describe('model:fit (M11-2)', { timeout: 120_000 }, () => {
  let dir
  afterEach(async () => { if (dir) await rm(dir, { recursive: true, force: true }) })

  it('writes each bootstrap refit on one line, and reads back as the same file', () => {
    const file = { version: 1, divisions: { E0: { teams: ['A', 'B'], note: 'a "quoted" @@ word', bootstrap: { draws: 2, seed: 1, params: [{ i: 0.1, h: 0.2, r: 0, a: [0.1, -0.1], d: [0, 0] }, { i: 0.2, h: 0.1, r: 0, a: [0, 0], d: [0.1, -0.1] }] } } } }
    const text = formatModelFile(file)
    expect(JSON.parse(text)).toEqual(file)
    expect(text.endsWith('\n')).toBe(true)
    const lines = text.split('\n')
    expect(lines.filter((l) => l.trim().startsWith('{"i":'))).toHaveLength(2)
    expect(lines).toContain('        "A",')
  })

  it('parses its options', () => {
    expect(parseArgs([])).toMatchObject({ divs: null, out: DEFAULT_OUT })
    expect(DEFAULT_OUT).toMatch(/config\/models\/football-dc\.json$/)
    expect(parseArgs(['--div', 'e0', '--out', '/x.json', '--xi', '0.002'])).toMatchObject({ divs: ['E0'], out: '/x.json', grid: [0.002] })
    expect(() => parseArgs(['--nope'])).toThrow(/unknown option/)
    expect(parseArgs([]).sparse).toBe('prior')
    expect(parseArgs(['--sparse', 'abstain']).sparse).toBe('abstain')
    expect(() => parseArgs(['--sparse', 'x'])).toThrow(/prior or abstain/)
    expect(() => parseArgs(['--out'])).toThrow(/needs a value/)
  })

  it('backtests and fits each division, and writes a valid file with fit and verdict', async () => {
    dir = await mkdtemp(join(tmpdir(), 'fit-'))
    await writeLeague(dir, 'E0')
    await writeFile(join(dir, 'SP1-2324.csv'), 'Div,Date,HomeTeam,AwayTeam,FTHG,FTAG\nSP1,19/08/2023,A,B,1,0\n')
    const out = join(dir, 'football-dc.json')
    const log = quiet()
    const r = await run({ argv: ['--dir', dir, '--out', out, '--xi', '0.002'], now: new Date('2026-12-11T08:00:00Z'), log, draws: 20 })
    const file = JSON.parse(await readFile(out, 'utf8'))
    expect(validateModelFile(file)).toEqual({ ok: true, errors: [] })
    expect(file.createdAt).toBe('2026-12-11T08:00:00.000Z')
    expect(file.source).toMatch(/football-data\.co\.uk/)
    const e0 = file.divisions.E0
    expect(e0.xi).toBe(0.002)
    expect(e0.teams).toHaveLength(20)
    expect(e0.fitDate).toBe('2026-04-27') // the last match of the synthetic third season
    expect(e0.matches).toBeGreaterThan(1000)
    expect(['market', 'none']).toContain(e0.verdict.kind) // the synthetic market knows the truth: never 'model'
    expect(e0.verdict.logLossMarket).toBeLessThan(e0.verdict.logLossModel)
    expect(e0.verdict.testSeason).toBe(2025)
    expect(e0.home).toBeGreaterThan(0.05) // a home advantage (this seed's goals: log ratio 0.14)
    expect(e0.home).toBeLessThan(0.3)
    expect(file.divisions.SP1).toBeUndefined()
    expect(r.skipped).toEqual({ SP1: expect.stringMatching(/two seasons/) })
    expect(log.log.mock.calls.join('\n')).toMatch(/E0: fitted 20 teams on \d+ matches to 2026-04-27, ξ 0.002; verdict (market|none)/)
  })

  it('records the dynamic challenger, and publishes its filtered strengths only when adopted (M32-3)', async () => {
    dir = await mkdtemp(join(tmpdir(), 'fit-'))
    await writeLeague(dir, 'E0')
    const out = join(dir, 'football-dc.json')
    await run({ argv: ['--dir', dir, '--out', out, '--xi', '0.002'], log: quiet(), draws: 0 }) // the bootstrap is tested below
    const e0 = JSON.parse(await readFile(out, 'utf8')).divisions.E0
    expect(e0.dynamic).toMatchObject({ adopted: false, kappa: expect.any(Number), n: expect.any(Number) })
    expect(e0.xi).toBe(0.002)
    // Force adoption: the entry switches to the dynamic fit and its own test against the market.
    const rows = []
    for (const f of ['E0-2324.csv', 'E0-2425.csv', 'E0-2526.csv']) rows.push(...parseFootballDataCsv(await readFile(join(dir, f), 'utf8')))
    const games = toGames(rows)
    const bt = backtestDivision(games, { grid: [0.002] })
    const fake = () => ({ adopt: true, kappa: 0.02, test: { n: 10, model: { logLoss: 1 }, market: { logLoss: 1.1 }, dm: { p: 0.01 } } })
    // A stand-in for the dynamic comparison: only the fields divisionEntry reads.
    const dyn = divisionEntry(games, bt, { draws: 25, compare: /** @type {NonNullable<Parameters<typeof divisionEntry>[2]>['compare']} */ (/** @type {unknown} */ (fake)) })
    // Iteration 66: the dynamic fit's refits come from simulated seasons, not resampled matches.
    expect(dyn.bootstrap).toMatchObject({ method: PARAMETRIC_METHOD, draws: 25 })
    expect(dyn.bootstrap.params.length).toBeGreaterThanOrEqual(20)
    expect(new Set(dyn.bootstrap.params.map((q) => q.a.join())).size).toBe(dyn.bootstrap.params.length) // each refit differs
    expect(dyn.dynamic).toMatchObject({ adopted: true, kappa: 0.02 })
    expect(dyn.xi).toBe(0)
    expect(dyn.attack).not.toEqual(e0.attack)
    expect(dyn.verdict.n).toBeGreaterThan(0)
    expect(dyn.verdict.pool.kind).toEqual(expect.any(String))
    expect(validateModelFile({ ...JSON.parse(await readFile(out, 'utf8')), divisions: { E0: dyn } })).toEqual({ ok: true, errors: [] })
    expect(divisionEntry(games, bt, { dynamic: false, draws: 0 }).dynamic).toBeUndefined()
  })

  it('the verdict says which closing odds it was judged against (Pinnacle or the market average)', async () => {
    dir = await mkdtemp(join(tmpdir(), 'fit-'))
    await writeLeague(dir, 'E0')
    const rows = []
    for (const f of ['E0-2324.csv', 'E0-2425.csv', 'E0-2526.csv']) rows.push(...parseFootballDataCsv(await readFile(join(dir, f), 'utf8')))
    const games = toGames(rows)
    const bt = backtestDivision(games, { grid: [0.002] })
    const tested = games.filter((g) => g.kickoff >= bt.testFrom)
    const e = divisionEntry(games, bt, { dynamic: false, draws: 25 })
    expect(e.verdict.benchmark).toEqual({ pinnacle: tested.filter((g) => g.closingSource === 'pinnacle').length, average: tested.filter((g) => g.closingSource === 'average').length })
    // Pinnacle gone from the test season: the market average is the benchmark, and the verdict still judges.
    const noPs = rows.map((r) => (toGames([r])[0].kickoff >= bt.testFrom ? { ...r, avgClosing: r.avgClosing ?? r.closing, closing: null } : r))
    const g2 = toGames(noPs)
    const bt2 = backtestDivision(g2, { grid: [0.002] })
    // Phase 3 (iteration 53): the bootstrap refits for the probability ranges, in the point fit's team order.
    // 25 refits keep the test quick; the site's files carry BOOTSTRAP_DRAWS (100).
    expect(BOOTSTRAP_DRAWS).toBe(100)
    expect(e.bootstrap).toMatchObject({ draws: 25, seed: 1 })
    expect(e.bootstrap.params).toHaveLength(25)
    expect(e.bootstrap.params[0].a).toHaveLength(e.teams.length)
    expect(divisionEntry(games, bt, { dynamic: false, draws: 0 }).bootstrap).toBeUndefined()
    const e2 = divisionEntry(g2, bt2, { dynamic: false, draws: 0 })
    expect(e2.verdict.benchmark.pinnacle).toBe(0)
    expect(e2.verdict.benchmark.average).toBeGreaterThan(0)
    expect(e2.verdict.n).toBe(bt.test.n)
  })

  it('writes nothing and says how to get files when there are none', async () => {
    dir = await mkdtemp(join(tmpdir(), 'fit-'))
    const out = join(dir, 'football-dc.json')
    const r = await run({ argv: ['--dir', dir, '--out', out], log: quiet() })
    expect(r.error).toMatch(/npm run history:load/)
    await expect(readFile(out, 'utf8')).rejects.toThrow()
    expect((await run({ argv: ['--bad'], log: quiet() })).error).toMatch(/unknown option/)
  })

  it('writes nothing when no division could be fitted', async () => {
    dir = await mkdtemp(join(tmpdir(), 'fit-'))
    await writeFile(join(dir, 'SP1-2324.csv'), 'Div,Date,HomeTeam,AwayTeam,FTHG,FTAG\nSP1,19/08/2023,A,B,1,0\n')
    const out = join(dir, 'football-dc.json')
    const r = await run({ argv: ['--dir', dir, '--out', out], log: quiet() })
    expect(r.error).toMatch(/no division could be fitted/)
    await expect(readFile(out, 'utf8')).rejects.toThrow()
  })
})
