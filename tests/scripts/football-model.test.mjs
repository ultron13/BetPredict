// M-12: the gate between config/models/football-dc.json and the slate.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadFootballModel, footballModelForecast, MODEL_FILE, MAX_FIT_AGE_DAYS } from '../../scripts/lib/models/football-model.mjs'
import { modelPredict, SPORTS } from '../../scripts/lib/providers.mjs'
import { buildSlate } from '../../scripts/lib/slate.mjs'
import { dcRates, outcomeProbs } from '../../scripts/lib/models/dixon-coles.mjs'
import { scoreMatrix } from '../../shared/models/score-matrix.mjs'
import { MODEL_FILE_VERSION } from '../../shared/models/dc-file.mjs'

const football = SPORTS.find((s) => s.key === 'football')
const division = (kind = 'model', fitDate = '2026-12-07') => ({
  fitDate, xi: 0.002, matches: 1100, teams: ['Arsenal', 'Man United', 'Chelsea'],
  intercept: 0.1, home: 0.25, rho: -0.08,
  attack: { Arsenal: 0.3, 'Man United': 0, Chelsea: -0.1 }, defence: { Arsenal: -0.2, 'Man United': 0.05, Chelsea: 0 },
  verdict: { kind, text: kind === 'model' ? 'model beats the market (…)' : 'market stays: the closing market is significantly better (…)', testSeason: 2025, n: 380, skill: 0.012 },
})
const fileWith = (div) => ({ version: MODEL_FILE_VERSION, model: 'dixon-coles', createdAt: '2026-12-08T06:00:00.000Z', source: 'Results and closing odds: football-data.co.uk', divisions: { E0: div } })
const fix = { slug: 'arsenal-vs-manchester-united', home: 'Arsenal', away: 'Manchester United', kickoff: '17:30', league: 'Premier League', link: 'https://example.test/a' }

describe('loadFootballModel (M12-1)', () => {
  let dir
  afterEach(async () => { if (dir) await rm(dir, { recursive: true, force: true }) })
  it('reads the committed path', () => {
    expect(MODEL_FILE).toMatch(/config\/models\/football-dc\.json$/)
  })
  it('gives null without a word when there is no file, and null with a warning for a bad one', async () => {
    dir = await mkdtemp(join(tmpdir(), 'fm-'))
    const warn = vi.fn()
    expect(await loadFootballModel(join(dir, 'none.json'), { warn })).toBeNull()
    expect(warn).not.toHaveBeenCalled()
    await writeFile(join(dir, 'bad.json'), '{ nope')
    expect(await loadFootballModel(join(dir, 'bad.json'), { warn })).toBeNull()
    expect(warn.mock.calls.at(-1)[0]).toMatch(/not JSON/)
    await writeFile(join(dir, 'invalid.json'), JSON.stringify({ ...fileWith(division()), version: 9 }))
    expect(await loadFootballModel(join(dir, 'invalid.json'), { warn })).toBeNull()
    expect(warn.mock.calls.at(-1)[0]).toMatch(/invalid.*version/)
    expect(await loadFootballModel(dir, { warn })).toBeNull() // a directory: unreadable
    expect(warn.mock.calls.at(-1)[0]).toMatch(/could not read/)
  })
  it('gives the file when it is valid', async () => {
    dir = await mkdtemp(join(tmpdir(), 'fm-'))
    await writeFile(join(dir, 'ok.json'), JSON.stringify(fileWith(division())))
    expect(await loadFootballModel(join(dir, 'ok.json'))).toMatchObject({ divisions: { E0: { fitDate: '2026-12-07' } } })
  })
})

describe('footballModelForecast: the gate (M12-2)', () => {
  it('is on only for a "model" verdict, a fresh fit and both teams matched', () => {
    const f = footballModelForecast(fix, fileWith(division()), '2026-12-11')
    const { lambda, mu, rho } = dcRates(division(), 'Arsenal', 'Man United')
    const [home, draw, away] = outcomeProbs(scoreMatrix(lambda, mu, rho))
    expect(f.probs).toEqual({ home, draw, away })
    expect(home + draw + away).toBeCloseTo(1, 6)
    expect(home).toBeGreaterThan(away)
    expect(f.meta).toMatchObject({ model: 'dixon-coles', div: 'E0', fitDate: '2026-12-07', skill: 0.012, source: expect.stringMatching(/football-data\.co\.uk/) })
  })
  it.each([
    ['no file', null, fix, '2026-12-11', /No published football model/],
    ['"market stays"', fileWith(division('market')), fix, '2026-12-11', /E0: market stays/],
    ['no significant difference', fileWith(division('none')), fix, '2026-12-11', /E0/],
    ['too few matches', fileWith(division('too_few')), fix, '2026-12-11', /E0/],
    ['a stale fit', fileWith(division()), fix, '2026-12-22', new RegExp(`15 days old \\(at most ${MAX_FIT_AGE_DAYS}\\)`)],
    ['a fit after the slate date', fileWith(division()), fix, '2026-12-01', /after the slate date/],
    ['an unmatched team', fileWith(division()), { ...fix, away: 'Everton' }, '2026-12-11', /team not matched in E0: Everton/],
    ['a cup', fileWith(division()), { ...fix, league: 'FA Cup' }, '2026-12-11', /cup/],
    ['a league with no fit', fileWith(division()), { ...fix, league: 'Serie B' }, '2026-12-11', /no fitted model for I2/],
  ])('stays off for %s, with the reason', (_, model, f, date, reason) => {
    const r = footballModelForecast(f, model, date)
    expect(r.probs).toBeNull()
    expect(r.reason).toMatch(reason)
  })
  it('modelPredict dispatches football only; other sports and no file keep their old answer', () => {
    const on = fileWith(division())
    expect(modelPredict(fix, football, '2026-12-11', on)).toMatchObject({ status: 'ok', tips: [], probs: { home: expect.any(Number) }, meta: { div: 'E0' } })
    expect(modelPredict(fix, football, '2026-12-11', null)).toEqual(modelPredict(fix, football, '2026-12-11'))
    const other = SPORTS.find((s) => s.key !== 'football')
    expect(modelPredict(fix, other, '2026-12-11', on)).toEqual(modelPredict(fix, other, '2026-12-11'))
    expect(modelPredict(fix, football, '2026-12-11', fileWith(division('market')))).toMatchObject({ probs: null, status: 'unavailable', reason: expect.stringMatching(/market stays/) })
  })
})

describe('the slate with a published model (M12-3)', () => {
  const now = new Date('2026-12-11T06:01:00Z')
  const second = { slug: 'chelsea-vs-everton', home: 'Chelsea', away: 'Everton', kickoff: '20:00', league: 'Premier League', link: 'https://example.test/b' }
  const build = (model) => buildSlate({ dateISO: '2026-12-11', fixturesBySport: { football: [fix, second] }, extras: {}, providers: {}, startedAt: now.toISOString(), now, model })

  it('a published file that cannot be used is a failure, not a model still being tested (iteration 181)', () => {
    const s = buildSlate({ dateISO: '2026-12-11', fixturesBySport: { football: [fix, second] }, extras: {}, providers: {}, startedAt: now.toISOString(), now, model: null, modelFault: true })
    expect(s.ingest.providers.model).toEqual({ status: 'error', count: 0, at: now.toISOString(), error: 'The published model file could not be read, so the model is off.' })
    expect(s.sports).toEqual(build(null).sports)
  })
  it('no file, or a "market stays" verdict, leaves the slate exactly as before', () => {
    const before = build(null)
    for (const model of [fileWith(division('market')), fileWith(division('model', '2026-11-01'))]) { // market stays; stale
      const after = build(model)
      expect(after.sports).toEqual(before.sports)
      expect(after.totals).toEqual(before.totals)
      expect(after.ingest.providers.model).toMatchObject({ status: 'unavailable', count: 0, note: expect.stringMatching(/no match today is in a league where tests show the model beats bookmakers' prices/i) })
    }
    expect(before.sports[0].matches.every((m) => m.probsSource === 'unavailable' && !m.forecasts.model && !m.modelInfo)).toBe(true)
    expect(before.ingest.providers.model).toMatchObject({ status: 'unavailable', count: 0 })
  })

  it('an open gate gives score-matrix probabilities with provenance, and only to matched matches', () => {
    const s = build(fileWith(division()))
    const [a, b] = s.sports[0].matches
    expect(a.probsSource).toBe('model')
    expect(a.probs.home + a.probs.draw + a.probs.away).toBeCloseTo(1, 6)
    expect(a.forecasts.model.probs).toHaveLength(3)
    expect(a.modelInfo).toMatchObject({ div: 'E0', fitDate: '2026-12-07', source: expect.stringMatching(/football-data/) })
    expect(a.tips).toEqual([]) // the model gives probabilities, never tips
    expect(b.probsSource).toBe('unavailable') // Everton is not in the fit
    expect(b.modelInfo).toBeUndefined()
    expect(s.ingest.providers.model).toMatchObject({ status: 'ok', count: 1 })
  })

  it('a market price still wins the headline numbers; the model forecast is kept for scoring', () => {
    const market = { probs: { home: 0.5, draw: 0.3, away: 0.2 }, market: { method: 'power' }, tips: [], home: 'Arsenal', away: 'Manchester United', league: 'Premier League' }
    const extras = { football: new Map([['arsenal|manchester united', market]]) }
    const s = buildSlate({ dateISO: '2026-12-11', fixturesBySport: { football: [fix] }, extras, providers: {}, startedAt: now.toISOString(), now, model: fileWith(division()) })
    const m = s.sports[0].matches[0]
    expect(m.probsSource).toBe('market')
    expect(m.probs).toEqual(market.probs)
    expect(m.forecasts.market).toBeTruthy()
    expect(m.forecasts.model.probs[0]).toBeGreaterThan(m.forecasts.model.probs[2])
    expect(m.modelInfo).toMatchObject({ div: 'E0' })
  })
})
