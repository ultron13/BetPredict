// A6 slice 2: `npm run history:load`, the owner's command for downloading football-data.co.uk
// seasons (TEST.md ALG-DATA-03..05). No test touches the network: the loader is injected.
import { describe, it, expect, vi } from 'vitest'
import { parseArgs, run, currentSeason, DEFAULT_DIVS, MIN_PAUSE_MS } from '../../scripts/load-history.mjs'

const quiet = () => ({ log: vi.fn(), warn: vi.fn(), error: vi.fn() })
const row = (closing = true) => ({ div: 'E0', date: '2024-08-16', time: '20:00', home: 'A', away: 'B', hg: 1, ag: 0, closing: closing ? { home: 2, draw: 3.4, away: 3.8 } : null, avgClosing: null })

describe('currentSeason', () => {
  it('starts a season in August', () => {
    expect(currentSeason(new Date('2026-12-11T00:00:00Z'))).toBe(2026)
    expect(currentSeason(new Date('2026-07-31T23:00:00Z'))).toBe(2025)
    expect(currentSeason(new Date('2026-08-01T00:00:00Z'))).toBe(2026)
  })
})

describe('parseArgs (ALG-DATA-03)', () => {
  const now = new Date('2026-12-11T00:00:00Z')
  it('defaults to the main leagues, this season and the three before, with a polite pause', () => {
    const a = parseArgs([], now)
    expect(a.divs).toEqual(DEFAULT_DIVS)
    expect(a.seasons).toEqual([2023, 2024, 2025, 2026])
    expect(a.pauseMs).toBe(3000)
    expect(a.dryRun).toBe(false)
  })
  it('takes divisions, a season range or list, a folder, a pause and --dry-run', () => {
    const a = parseArgs(['--div', 'e0, sp1', '--seasons', '2019-2021', '--dir', '/tmp/x', '--pause-ms', '5000', '--dry-run'], now)
    expect(a).toEqual({ divs: ['E0', 'SP1'], seasons: [2019, 2020, 2021], dir: '/tmp/x', pauseMs: 5000, dryRun: true })
    expect(parseArgs(['--seasons', '2024,2022'], now).seasons).toEqual([2022, 2024])
    expect(parseArgs(['--seasons', '2025'], now).seasons).toEqual([2025])
  })
  it('refuses bad input: unknown flags, bad divisions, future or reversed seasons, a pause under the minimum', () => {
    expect(() => parseArgs(['--nope'], now)).toThrow(/unknown option --nope/)
    expect(() => parseArgs(['--div', 'E0/../x'], now)).toThrow(/division/)
    expect(() => parseArgs(['--seasons', '2027'], now)).toThrow(/2027.*not started/)
    expect(() => parseArgs(['--seasons', '2024-2020'], now)).toThrow(/range/)
    expect(() => parseArgs(['--seasons', 'abc'], now)).toThrow(/seasons/)
    expect(() => parseArgs(['--pause-ms', String(MIN_PAUSE_MS - 1)], now)).toThrow(/pause/)
    expect(() => parseArgs(['--div'], now)).toThrow(/needs a value/)
  })
})

describe('run (ALG-DATA-04, ALG-DATA-05)', () => {
  const now = new Date('2026-12-11T00:00:00Z')

  it('--dry-run lists the files and fetches nothing', async () => {
    const load = vi.fn()
    const log = quiet()
    const r = await run({ argv: ['--div', 'E0', '--seasons', '2024-2025', '--dry-run'], load, now, log })
    expect(load).not.toHaveBeenCalled()
    expect(log.log.mock.calls.map(([m]) => m).join('\n')).toMatch(/mmz4281\/2425\/E0\.csv[\s\S]*mmz4281\/2526\/E0\.csv/)
    expect(r).toMatchObject({ dryRun: true, files: 2, errors: [] })
    expect(log.log.mock.calls.at(-1)[0]).toBe('[history] dry run: 2 file(s) would be read; nothing was fetched')
  })

  it('loads each division and season in turn, pauses after each download only, shares one robots object and reports closing-odds coverage', async () => {
    const robotsSeen = new Set()
    const load = vi.fn(async ({ season, div, robots }) => {
      robotsSeen.add(robots)
      if (div === 'E0' && season === 2024) return { rows: [row(), row(), row(false)], fromCache: true, file: 'x' }
      return { rows: [row(), row(false)], fromCache: false, file: 'y' }
    })
    const sleep = vi.fn(async () => {})
    const log = quiet()
    const r = await run({ argv: ['--div', 'E0,SP1', '--seasons', '2024-2025', '--pause-ms', '2000', '--dir', '/d'], load, sleep, now, log })
    expect(load.mock.calls.map(([o]) => `${o.div}${o.season}`)).toEqual(['E02024', 'E02025', 'SP12024', 'SP12025'])
    for (const [o] of load.mock.calls) expect(o.dir).toBe('/d')
    expect(robotsSeen.size).toBe(1)
    expect(sleep).toHaveBeenCalledTimes(3) // three downloads; the cached file needs no pause
    expect(sleep).toHaveBeenCalledWith(2000)
    expect(r).toMatchObject({ files: 4, downloaded: 3, cached: 1, matches: 9, withClosing: 5, errors: [] })
    const out = log.log.mock.calls.map(([m]) => m).join('\n')
    expect(out).toMatch(/E0 2024\/25: 3 matches, 2 with Pinnacle closing odds \(from cache\)/)
    expect(out).toMatch(/SP1 2025\/26: 2 matches, 1 with Pinnacle closing odds \(downloaded\)/)
  })

  it('carries on past a failed file, reports it, and stops at once when robots.txt disallows', async () => {
    const load = vi.fn(async ({ div }) => {
      if (div === 'E1') throw new Error('football-data.co.uk: HTTP 404 for /mmz4281/2425/E1.csv')
      return { rows: [row()], fromCache: false, file: 'y' }
    })
    const log = quiet()
    const r = await run({ argv: ['--div', 'E1,E0', '--seasons', '2024'], load, sleep: async () => {}, now, log })
    expect(r.errors).toEqual(['E1 2024/25: football-data.co.uk: HTTP 404 for /mmz4281/2425/E1.csv'])
    expect(r.files).toBe(1)
    expect(log.warn).toHaveBeenCalled()

    const blocked = vi.fn(async () => { throw new Error('football-data.co.uk robots.txt disallows /mmz4281/2425/E0.csv for BetPredict/1.0') })
    const r2 = await run({ argv: ['--div', 'E0,E1', '--seasons', '2024'], load: blocked, sleep: async () => {}, now, log: quiet() })
    expect(blocked).toHaveBeenCalledTimes(1)
    expect(r2.stopped).toMatch(/robots\.txt/)
  })

  it('reports bad arguments without loading', async () => {
    const load = vi.fn()
    const log = quiet()
    const r = await run({ argv: ['--seasons', '2030'], load, now, log })
    expect(load).not.toHaveBeenCalled()
    expect(r.errors[0]).toMatch(/not started/)
    expect(log.error).toHaveBeenCalled()
  })
})
