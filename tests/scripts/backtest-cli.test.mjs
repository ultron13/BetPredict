// A8: `npm run backtest` over football-data.co.uk files already on disk (TEST.md ALG-BT-05).
// The files are synthetic; nothing is fetched.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdtemp, writeFile, readFile, stat, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { syntheticLeague, dcRates, outcomeProbs } from '../../scripts/lib/models/dixon-coles.mjs'
import { scoreMatrix } from '../../shared/models/score-matrix.mjs'
import { run, parseArgs, listFiles } from '../../scripts/backtest.mjs'

const quiet = () => ({ log: vi.fn(), warn: vi.fn(), error: vi.fn() })
const dmy = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
const code = (y) => `${String(y % 100).padStart(2, '0')}${String((y + 1) % 100).padStart(2, '0')}`

/** Writes one CSV per season of a synthetic league, with closing odds from the truth + 4 %. */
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
  for (const [s, lines] of bySeason) {
    await writeFile(join(dir, `${div}-${code(s)}.csv`), ['Div,Date,Time,HomeTeam,AwayTeam,FTHG,FTAG,PSCH,PSCD,PSCA', ...lines].join('\n'))
  }
  return [...bySeason.keys()]
}

describe('backtest CLI', { timeout: 120_000 }, () => {
  let dir
  afterEach(async () => { if (dir) await rm(dir, { recursive: true, force: true }) })

  it('parses its options and refuses bad ones', () => {
    expect(parseArgs([])).toMatchObject({ divs: null, grid: [0, 0.001, 0.002, 0.003, 0.005] })
    expect(parseArgs(['--div', 'e0,sp1', '--xi', '0.002', '--dir', '/x'])).toEqual({ divs: ['E0', 'SP1'], grid: [0.002], sparse: 'prior', dir: '/x' })
    expect(parseArgs(['--sparse', 'abstain']).sparse).toBe('abstain') // M-33
    expect(() => parseArgs(['--sparse', 'maybe'])).toThrow(/prior or abstain/)
    expect(parseArgs(['--xi', '0,0.003']).grid).toEqual([0, 0.003])
    expect(() => parseArgs(['--xi', '-1'])).toThrow(/--xi/)
    expect(() => parseArgs(['--what'])).toThrow(/unknown option/)
    expect(() => parseArgs(['--dir'])).toThrow(/needs a value/)
  })

  it('finds the season files per division, ignoring anything else', async () => {
    dir = await mkdtemp(join(tmpdir(), 'bt-'))
    for (const f of ['E0-2324.csv', 'E0-2223.csv', 'SP1-2324.csv', 'E0-2324.json', 'backtest-2026-01-01.json', 'notes.txt']) await writeFile(join(dir, f), '')
    expect(await listFiles(dir)).toEqual({ E0: [[2022, 'E0-2223.csv'], [2023, 'E0-2324.csv']], SP1: [[2023, 'SP1-2324.csv']] })
    expect(await listFiles(join(dir, 'missing'))).toEqual({})
  })

  it('backtests each division from disk, prints a verdict and writes a private report', async () => {
    dir = await mkdtemp(join(tmpdir(), 'bt-'))
    await writeLeague(dir, 'E0')
    await writeFile(join(dir, 'SP1-2324.csv'), 'Div,Date,HomeTeam,AwayTeam,FTHG,FTAG\nSP1,19/08/2023,A,B,1,0\n')
    const log = quiet()
    const now = new Date('2026-12-11T08:00:00Z')
    const r = await run({ argv: ['--dir', dir, '--xi', '0.002'], now, log })
    expect(r.divisions.E0.xi).toBe(0.002)
    expect(r.divisions.E0.test.n).toBeGreaterThan(300)
    expect(r.divisions.E0.verdict).toMatch(/market stays/)
    expect(r.divisions.SP1.error).toMatch(/two seasons/)
    const out = log.log.mock.calls.map(([m]) => m).join('\n')
    expect(out).toMatch(/E0: ξ 0.002, test season 2025\/26, \d+ matches scored/)
    expect(out).toMatch(/log loss model [\d.]+ vs market [\d.]+/)
    expect(log.warn.mock.calls.join('\n')).toMatch(/SP1: .*two seasons/)
    const file = join(dir, 'backtest-2026-12-11.json')
    expect((await stat(file)).mode & 0o777).toBe(0o600)
    const saved = JSON.parse(await readFile(file, 'utf8'))
    expect(saved.source).toMatch(/football-data\.co\.uk/)
    expect(saved.divisions.E0.test.n).toBe(r.divisions.E0.test.n)
  })

  it('says how to get files when there are none, and fetches nothing', async () => {
    dir = await mkdtemp(join(tmpdir(), 'bt-'))
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const log = quiet()
    const r = await run({ argv: ['--dir', dir], log })
    expect(r.error).toMatch(/npm run history:load/)
    expect(log.error).toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
    const bad = await run({ argv: ['--nope'], log: quiet() })
    expect(bad.error).toMatch(/unknown option/)
  })

  it('backtests only the divisions asked for', async () => {
    dir = await mkdtemp(join(tmpdir(), 'bt-'))
    await writeLeague(dir, 'E0', { seasons: 2 })
    await writeLeague(dir, 'D1', { seasons: 2, seed: 9 })
    const r = await run({ argv: ['--dir', dir, '--div', 'D1', '--xi', '0.002'], log: quiet(), now: new Date('2026-12-11T08:00:00Z') })
    expect(Object.keys(r.divisions)).toEqual(['D1'])
    const none = await run({ argv: ['--dir', dir, '--div', 'I1'], log: quiet() })
    expect(none.error).toMatch(/I1/)
  })
})
