// M-14: `npm run model:names` — how many slate fixtures resolve to the model's teams (M14-1).
import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { run, parseArgs, nameReport, formatReport, teamsFromFiles } from '../../scripts/model-names.mjs'
import { MODEL_FILE_VERSION } from '../../shared/models/dc-file.mjs'

const quiet = () => ({ log: vi.fn(), warn: vi.fn(), error: vi.fn() })
const fits = { E0: { teams: ['Arsenal', 'Man United', 'Chelsea'] }, I2: { teams: ['Palermo', 'Sampdoria'] } }
const fixtures = [
  { home: 'Arsenal', away: 'Manchester United', league: 'Premier League' },
  { home: 'Chelsea', away: 'Everton', league: 'Premier League' },
  { home: 'Everton', away: 'Arsenal', league: 'Premier League' },
  { home: 'Palermo', away: 'Sampdoria', league: 'ITALY - SERIE B' },
  { home: 'Leeds United', away: 'Burnley', league: 'Championship' },
  { home: 'Arsenal', away: 'Chelsea', league: 'FA Cup' },
  { home: 'Al Ahly', away: 'Zamalek', league: 'Egypt Premier League' },
  { home: 'Chelsea', away: 'Arsenal', league: null },
  { home: 'Unknown', away: 'Nobody', league: null },
]

describe('model:names (M14-1)', () => {
  let dir
  afterEach(async () => { if (dir) await rm(dir, { recursive: true, force: true }) })

  it('parses its options', () => {
    expect(parseArgs([])).toMatchObject({ days: 7, json: false })
    expect(parseArgs(['--days', '3', '--json', '--dir', '/d', '--model', '/m.json'])).toMatchObject({ days: 3, json: true, dir: '/d', model: '/m.json' })
    expect(() => parseArgs(['--days', '0'])).toThrow(/1 to 31/)
    expect(() => parseArgs(['--days'])).toThrow(/needs a value/)
    expect(() => parseArgs(['--x'])).toThrow(/unknown option/)
  })

  it('counts each kind of fixture, the match rate per division and the unmatched names', () => {
    const r = nameReport(fixtures, fits)
    expect(r).toMatchObject({ fixtures: 9, cups: 1, notCovered: 1, noLeague: 2, placedByTeams: 1 })
    expect(r.divisions.E0).toEqual({ fixtures: 3, resolved: 1, fitted: true, rate: 1 / 3 })
    expect(r.divisions.I2).toEqual({ fixtures: 1, resolved: 1, fitted: true, rate: 1 })
    expect(r.divisions.E1).toEqual({ fixtures: 1, resolved: 0, fitted: false, rate: null }) // no teams loaded: not counted in the rate
    expect(r.matchRate).toBe(2 / 4)
    expect(r.unmatched).toEqual([{ div: 'E0', name: 'Everton', count: 2 }])
    const text = formatReport(r, 'a test')
    expect(text).toMatch(/Both teams matched: 50% of fixtures/)
    expect(text).toMatch(/E0: 1 of 3 \(33%\)/)
    expect(text).toMatch(/E1: 1 fixture\(s\), no teams loaded/)
    expect(text).toMatch(/E0 {2}Everton {2}×2/)
    expect(nameReport([], fits).matchRate).toBeNull()
  })

  it('uses the model file when there is one', async () => {
    dir = await mkdtemp(join(tmpdir(), 'names-'))
    const model = join(dir, 'm.json')
    const div = { fitDate: '2026-12-07', xi: 0.002, matches: 10, teams: ['Arsenal', 'Man United'], intercept: 0, home: 0.2, rho: 0, attack: { Arsenal: 0, 'Man United': 0 }, defence: { Arsenal: 0, 'Man United': 0 }, verdict: { kind: 'market' } }
    await writeFile(model, JSON.stringify({ version: MODEL_FILE_VERSION, model: 'dixon-coles', createdAt: '2026-12-08T00:00:00Z', divisions: { E0: div } }))
    const log = quiet()
    const r = await run({ argv: ['--model', model, '--dir', dir, '--json'], loadFixtures: async (days) => { expect(days).toBe(7); return fixtures.slice(0, 1) }, log })
    expect(r.report.matchRate).toBe(1)
    expect(JSON.parse(log.log.mock.calls[0][0]).divisions.E0.resolved).toBe(1)
  })

  it('without a model file, takes teams from the newest downloaded season of each division', async () => {
    dir = await mkdtemp(join(tmpdir(), 'names-'))
    await writeFile(join(dir, 'E0-2425.csv'), 'Div,Date,HomeTeam,AwayTeam,FTHG,FTAG\nE0,17/08/2024,Ipswich,Liverpool,0,2\n')
    await writeFile(join(dir, 'E0-2526.csv'), 'Div,Date,HomeTeam,AwayTeam,FTHG,FTAG\nE0,16/08/2025,Arsenal,Man United,1,0\nE0,17/08/2025,Chelsea,Arsenal,1,1\n')
    expect(await teamsFromFiles(dir)).toEqual({ E0: { teams: ['Arsenal', 'Chelsea', 'Man United'] } })
    const log = quiet()
    const r = await run({ argv: ['--model', join(dir, 'none.json'), '--dir', dir], loadFixtures: async () => fixtures, log })
    expect(r.report.divisions.E0.resolved).toBe(1)
    expect(log.log.mock.calls[0][0]).toMatch(/Teams from the newest downloaded season/)
  })

  it('says what to do when there is nothing to match against, and rejects bad options', async () => {
    dir = await mkdtemp(join(tmpdir(), 'names-'))
    const log = quiet()
    expect((await run({ argv: ['--model', join(dir, 'none.json'), '--dir', dir], loadFixtures: async () => [], log })).error).toMatch(/npm run history:load/)
    expect((await run({ argv: ['--bad'], log })).error).toMatch(/unknown option/)
  })
})
