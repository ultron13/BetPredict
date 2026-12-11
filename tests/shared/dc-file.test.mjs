// M-11: the published model file's schema (config/models/football-dc.json).
import { describe, it, expect } from 'vitest'
import { validateModelFile, MODEL_FILE_VERSION, fitOf } from '../../shared/models/dc-file.mjs'

const goodFile = () => ({
  version: MODEL_FILE_VERSION, model: 'dixon-coles', createdAt: '2026-12-11T08:00:00.000Z',
  source: 'Results and closing odds: football-data.co.uk',
  divisions: {
    E0: {
      fitDate: '2026-12-07', xi: 0.002, matches: 1140, teams: ['Arsenal', 'Chelsea'],
      intercept: 0.18, home: 0.24, rho: -0.07, attack: { Arsenal: 0.2, Chelsea: -0.2 }, defence: { Arsenal: -0.1, Chelsea: 0.1 },
      verdict: { kind: 'model', text: 'model beats the market: …', testSeason: 2025, n: 380, logLossModel: 0.97, logLossMarket: 0.98, skill: 0.01, dmStat: -2.4, dmP: 0.02 },
    },
  },
})

describe('validateModelFile (M11-1)', () => {
  it('accepts a well-formed file', () => {
    expect(validateModelFile(goodFile())).toEqual({ ok: true, errors: [] })
  })
  it.each([
    ['a wrong version', (f) => { f.version = 2 }, /version/],
    ['another model', (f) => { f.model = 'elo' }, /model/],
    ['no divisions', (f) => { delete f.divisions }, /divisions/],
    ['a bad division code', (f) => { f.divisions['../x'] = f.divisions.E0 }, /division code/],
    ['a bad fit date', (f) => { f.divisions.E0.fitDate = '7 Dec' }, /fitDate/],
    ['a non-finite parameter', (f) => { f.divisions.E0.home = NaN }, /home/],
    ['a team without an attack value', (f) => { delete f.divisions.E0.attack.Chelsea }, /attack.*Chelsea/],
    ['a rating for a team not listed', (f) => { f.divisions.E0.defence.Everton = 0 }, /defence.*Everton/],
    ['an unknown verdict kind', (f) => { f.divisions.E0.verdict.kind = 'great' }, /verdict kind/],
    ['a negative ξ', (f) => { f.divisions.E0.xi = -1 }, /xi/],
    ['a ρ outside the research range', (f) => { f.divisions.E0.rho = 0.9 }, /rho/],
    ['a dynamic record without a kappa (M-32)', (f) => { f.divisions.E0.dynamic = { adopted: true } }, /dynamic/],
    ['not an object', () => null, /object/],
  ])('rejects %s', (_, change, msg) => {
    const f = goodFile()
    const out = change(f)
    const r = validateModelFile(out === null ? null : f)
    expect(r.ok).toBe(false)
    expect(r.errors.join('\n')).toMatch(msg)
  })
  it('gives the fit in the shape dcRates expects', () => {
    const fit = fitOf(goodFile().divisions.E0)
    expect(fit).toMatchObject({ intercept: 0.18, home: 0.24, rho: -0.07, attack: { Arsenal: 0.2 }, defence: { Chelsea: 0.1 } })
  })
})
