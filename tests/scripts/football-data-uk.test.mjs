// A6: historical results and closing odds from football-data.co.uk (TEST.md ALG-DATA-*).
// The CSVs here are synthetic, written in the format the site's notes describe: the site is
// never fetched from tests or during development (owner decision, 2026-12-11).
import { describe, it, expect, afterEach, vi } from 'vitest'
import { mkdtemp, readFile, writeFile, stat, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { stubNetwork } from './net.mjs'
import {
  FDUK_URL, FDUK_UA, seasonCode, csvUrl, parseFootballDataCsv, robotsAllows, loadSeason, toFitMatches,
} from '../../scripts/lib/data/football-data-uk.mjs'
import { DATA_SOURCES } from '../../shared/sources.mjs'

const CSV = [
  '\uFEFFDiv,Date,Time,HomeTeam,AwayTeam,FTHG,FTAG,FTR,PSH,PSD,PSA,PSCH,PSCD,PSCA,AvgCH,AvgCD,AvgCA',
  'E0,16/08/2024,20:00,Man United,Fulham,1,0,H,1.60,4.33,5.50,1.62,4.20,5.75,1.58,4.10,5.40',
  'E0,17/08/2024,12:30,Ipswich,Liverpool,0,2,A,7.00,4.75,1.45,6.80,4.90,1.47,6.50,4.70,1.46',
  'E0,17/08/24,15:00,Arsenal,Wolves,2,0,H,1.25,6.50,12.00,,,,1.24,6.40,11.50',
  'E0,18/08/2024,16:30,Chelsea,Man City,0,2,A,4.50,4.10,1.75,0.95,abc,1.80,,,',
  ',,,,,,,,,,,,,,,,',
  '',
].join('\r\n')

describe('parseFootballDataCsv (ALG-DATA-01 ★)', () => {
  it('reads teams, dates, kick-off, goals and Pinnacle closing odds; missing or bad odds become null', () => {
    const rows = parseFootballDataCsv(CSV)
    expect(rows).toHaveLength(4)
    expect(rows[0]).toEqual({
      div: 'E0', date: '2024-08-16', time: '20:00', home: 'Man United', away: 'Fulham', hg: 1, ag: 0,
      closing: { home: 1.62, draw: 4.2, away: 5.75 }, avgClosing: { home: 1.58, draw: 4.1, away: 5.4 },
    })
    expect(rows[2].date).toBe('2024-08-17') // two-digit year
    expect(rows[2].closing).toBeNull() // empty PSC* cells
    expect(rows[2].avgClosing).toEqual({ home: 1.24, draw: 6.4, away: 11.5 })
    expect(rows[3].closing).toBeNull() // 0.95 and "abc" are not odds
    expect(rows[3].avgClosing).toBeNull()
  })
  it('older files without Time or closing columns still parse, with nulls', () => {
    const old = 'Div,Date,HomeTeam,AwayTeam,FTHG,FTAG\nE0,14/08/04,Aston Villa,Southampton,2,0\n'
    expect(parseFootballDataCsv(old)).toEqual([
      { div: 'E0', date: '2004-08-14', time: null, home: 'Aston Villa', away: 'Southampton', hg: 2, ag: 0, closing: null, avgClosing: null },
    ])
  })
  it('skips unplayed or malformed rows and handles quoted fields', () => {
    const csv = 'Div,Date,HomeTeam,AwayTeam,FTHG,FTAG\nE0,01/09/2024,"Brighton, Hove",Spurs,,\nE0,32/13/2024,A,B,1,1\nE0,02/09/2024,"Brighton, Hove",Spurs,3,1\n'
    const rows = parseFootballDataCsv(csv)
    expect(rows.map((r) => [r.home, r.date, r.hg])).toEqual([['Brighton, Hove', '2024-09-02', 3]])
  })
  it('throws on a file that is not a results CSV', () => {
    expect(() => parseFootballDataCsv('<html>Not found</html>')).toThrow(/not a football-data.co.uk results CSV/)
  })
  it('turns rows into fitDC matches with kick-off timestamps', () => {
    const m = toFitMatches(parseFootballDataCsv(CSV))
    expect(m[0]).toEqual({ date: '2024-08-16T20:00', home: 'Man United', away: 'Fulham', hg: 1, ag: 0 })
    expect(toFitMatches([/** @type {import('../../scripts/lib/data/football-data-uk.mjs').FdukRow} */ ({ date: '2004-08-14', time: null, home: 'A', away: 'B', hg: 1, ag: 0 })])[0].date).toBe('2004-08-14')
  })
})

describe('season codes and URLs', () => {
  it('names the season by its two years and builds the documented CSV path', () => {
    expect(seasonCode(2024)).toBe('2425')
    expect(seasonCode(1999)).toBe('9900')
    expect(csvUrl(2024, 'E0')).toBe(`${FDUK_URL}/mmz4281/2425/E0.csv`)
    expect(() => csvUrl(2024, '../x')).toThrow(/division/)
    expect(() => seasonCode(1992)).toThrow(/season/)
  })
})

describe('robotsAllows', () => {
  const robots = [
    'User-agent: GPTBot', 'Disallow: /', '',
    'User-agent: ClaudeBot', 'User-agent: anthropic-ai', 'Disallow: /', '',
    'User-agent: *', 'Disallow: /cgi-bin/', 'Allow: /cgi-bin/ok', '',
  ].join('\n')
  it('applies the * group to BetPredict and blocks what it disallows', () => {
    expect(robotsAllows(robots, FDUK_UA, '/mmz4281/2425/E0.csv')).toBe(true)
    expect(robotsAllows(robots, FDUK_UA, '/cgi-bin/x')).toBe(false)
    expect(robotsAllows(robots, FDUK_UA, '/cgi-bin/ok')).toBe(true) // longest rule wins
  })
  it('obeys a group naming BetPredict, and named AI groups do not apply to it', () => {
    expect(robotsAllows(robots, 'ClaudeBot', '/mmz4281/2425/E0.csv')).toBe(false)
    expect(robotsAllows(`${robots}\nUser-agent: BetPredict\nDisallow: /mmz4281/\n`, FDUK_UA, '/mmz4281/2425/E0.csv')).toBe(false)
    expect(robotsAllows('', FDUK_UA, '/x')).toBe(true)
    expect(robotsAllows('User-agent: *\nDisallow:\n', FDUK_UA, '/x')).toBe(true)
  })
})

describe('loadSeason (ALG-DATA-02)', () => {
  let dir
  afterEach(async () => {
    vi.unstubAllGlobals()
    if (dir) await rm(dir, { recursive: true, force: true })
  })
  const robots = 'User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow: /private/\n'

  it('sends the honest BetPredict user agent, checks robots.txt, caches privately, and fetches a file at most once a day', async () => {
    dir = await mkdtemp(join(tmpdir(), 'fduk-'))
    const net = stubNetwork([[`${FDUK_URL}/robots.txt`, robots], [`${FDUK_URL}/mmz4281/`, CSV]])
    const now = new Date('2025-03-01T10:00:00Z')
    const a = await loadSeason({ season: 2024, div: 'E0', dir, now })
    expect(a.rows).toHaveLength(4)
    expect(a.fromCache).toBe(false)
    const urls = net.mock.calls.map(([u]) => String(u))
    expect(urls).toEqual([`${FDUK_URL}/robots.txt`, `${FDUK_URL}/mmz4281/2425/E0.csv`])
    for (const [, init] of net.mock.calls) {
      const ua = init?.headers?.['User-Agent']
      expect(ua).toBe(FDUK_UA)
      expect(ua).toMatch(/^BetPredict\/1\.0 /)
      expect(ua).not.toMatch(/Mozilla|Chrome|Safari|GPTBot|Claude|anthropic/i)
    }
    expect((await stat(join(dir, 'E0-2425.csv'))).mode & 0o777).toBe(0o600)
    expect((await stat(dir)).mode & 0o777).toBe(0o700)

    const b = await loadSeason({ season: 2024, div: 'E0', dir, now: new Date('2025-03-01T22:00:00Z') })
    expect(b.fromCache).toBe(true)
    expect(b.rows).toEqual(a.rows)
    expect(net).toHaveBeenCalledTimes(2) // same day: no request at all

    await loadSeason({ season: 2024, div: 'E0', dir, now: new Date('2025-03-02T10:00:00Z') })
    expect(net.mock.calls.map(([u]) => String(u)).filter((u) => u.endsWith('.csv'))).toHaveLength(2) // next day: once more
  })

  it('never re-downloads a finished season once cached', async () => {
    dir = await mkdtemp(join(tmpdir(), 'fduk-'))
    const net = stubNetwork([[`${FDUK_URL}/robots.txt`, robots], [`${FDUK_URL}/mmz4281/`, CSV]])
    await loadSeason({ season: 2023, div: 'E0', dir, now: new Date('2024-09-01T00:00:00Z') })
    const n = net.mock.calls.length
    const again = await loadSeason({ season: 2023, div: 'E0', dir, now: new Date('2025-01-01T00:00:00Z') })
    expect(again.fromCache).toBe(true)
    expect(net).toHaveBeenCalledTimes(n)
  })

  it('refuses to download when robots.txt disallows the path for BetPredict', async () => {
    dir = await mkdtemp(join(tmpdir(), 'fduk-'))
    const net = stubNetwork([[`${FDUK_URL}/robots.txt`, 'User-agent: *\nDisallow: /mmz4281/\n'], [`${FDUK_URL}/mmz4281/`, CSV]])
    await expect(loadSeason({ season: 2024, div: 'E0', dir, now: new Date('2025-03-01T10:00:00Z') })).rejects.toThrow(/robots\.txt disallows/)
    expect(net.mock.calls.map(([u]) => String(u))).toEqual([`${FDUK_URL}/robots.txt`])
  })

  it('reports HTTP errors and a non-CSV body without caching them', async () => {
    dir = await mkdtemp(join(tmpdir(), 'fduk-'))
    stubNetwork([[`${FDUK_URL}/robots.txt`, robots], [`${FDUK_URL}/mmz4281/2425/E0.csv`, { status: 503, body: 'down' }], [`${FDUK_URL}/mmz4281/2425/E1.csv`, '<html>moved</html>']])
    const now = new Date('2025-03-01T10:00:00Z')
    await expect(loadSeason({ season: 2024, div: 'E0', dir, now })).rejects.toThrow(/HTTP 503/)
    await expect(loadSeason({ season: 2024, div: 'E1', dir, now })).rejects.toThrow(/not a football-data.co.uk results CSV/)
    await expect(readFile(join(dir, 'E1-2425.csv'), 'utf8')).rejects.toThrow()
  })

  it('treats a missing robots.txt (404) as allowing everything', async () => {
    dir = await mkdtemp(join(tmpdir(), 'fduk-'))
    stubNetwork([[`${FDUK_URL}/robots.txt`, { status: 404, body: '' }], [`${FDUK_URL}/mmz4281/`, CSV]])
    const r = await loadSeason({ season: 2024, div: 'E0', dir, now: new Date('2025-03-01T10:00:00Z') })
    expect(r.rows).toHaveLength(4)
  })

  it('keeps working from cache when its metadata file is damaged by re-downloading', async () => {
    dir = await mkdtemp(join(tmpdir(), 'fduk-'))
    const net = stubNetwork([[`${FDUK_URL}/robots.txt`, robots], [`${FDUK_URL}/mmz4281/`, CSV]])
    const now = new Date('2025-03-01T10:00:00Z')
    await loadSeason({ season: 2024, div: 'E0', dir, now })
    await writeFile(join(dir, 'E0-2425.json'), '{oops')
    const r = await loadSeason({ season: 2024, div: 'E0', dir, now })
    expect(r.fromCache).toBe(false)
    expect(net.mock.calls.filter(([u]) => String(u).endsWith('.csv'))).toHaveLength(2)
  })
})

describe('source record', () => {
  it('records football-data.co.uk with its robots finding, no licence and the private-files rule', () => {
    const s = DATA_SOURCES.find((x) => x.id === 'fduk')
    expect(s.url).toBe(FDUK_URL)
    expect(s.userAgent).toBe(FDUK_UA)
    expect(s.robots).toMatch(/AI crawlers/)
    expect(s.terms).toMatch(/no licence/i)
    expect(s.terms).toMatch(/private/)
  })
})

describe('loadSeason robots.txt per run', () => {
  let dir
  afterEach(async () => {
    vi.unstubAllGlobals()
    if (dir) await rm(dir, { recursive: true, force: true })
  })
  it('reads robots.txt once when the calls share a robots object', async () => {
    dir = await mkdtemp(join(tmpdir(), 'fduk-'))
    const net = stubNetwork([[`${FDUK_URL}/robots.txt`, 'User-agent: *\nDisallow:\n'], [`${FDUK_URL}/mmz4281/`, CSV]])
    const robots = {}
    const now = new Date('2025-03-01T10:00:00Z')
    await loadSeason({ season: 2024, div: 'E0', dir, now, robots })
    await loadSeason({ season: 2024, div: 'E1', dir, now, robots })
    expect(net.mock.calls.map(([u]) => String(u)).filter((u) => u.endsWith('robots.txt'))).toHaveLength(1)
    expect(net.mock.calls.map(([u]) => String(u)).filter((u) => u.endsWith('.csv'))).toHaveLength(2)
  })
})
