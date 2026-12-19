#!/usr/bin/env node
// How well the slates' football fixtures match the model's leagues and teams (M-14;
// docs/research/MODEL_WIRING.md §2).
//
//   npm run model:names -- [--days 7] [--model PATH] [--dir PATH] [--json]
//
// Teams come from the published model file (config/models/football-dc.json); without one, from
// the newest downloaded football-data.co.uk season of each division (`npm run history:load`),
// so names can be checked before the first fit. Fixtures come from the stored slates (Redis,
// the last --days days). Reports, per division, the share of fixtures whose two teams both
// resolve, and every name that does not, most frequent first: each is a candidate for
// FDUK_ALIASES in shared/models/fduk-names.mjs. Reads only; changes nothing.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { FDUK_DIR, parseFootballDataCsv } from './lib/data/football-data-uk.mjs'
import { listFiles } from './backtest.mjs'
import { MODEL_FILE, loadFootballModel } from './lib/models/football-model.mjs'
import { divisionOf, matchTeam, resolveFixture } from '../shared/models/fduk-names.mjs'

/** @param {string[]} argv */
export function parseArgs(argv) {
  const out = { days: 7, model: MODEL_FILE, dir: FDUK_DIR, json: false }
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    if (flag === '--json') { out.json = true; continue }
    if (!['--days', '--model', '--dir'].includes(flag)) throw new RangeError(`unknown option ${flag}`)
    const val = argv[++i]
    if (val === undefined) throw new RangeError(`${flag} needs a value`)
    if (flag === '--days') {
      const n = Number(val)
      if (!Number.isInteger(n) || n < 1 || n > 31) throw new RangeError(`--days wants a whole number from 1 to 31, not "${val}"`)
      out.days = n
    } else if (flag === '--model') out.model = val
    else out.dir = val
  }
  return out
}

/** @typedef {Record<string, { teams: string[] }>} Fits teams by division */

/** { E0: { teams } } from the newest downloaded season of each division. @param {string} dir @returns {Promise<Fits>} */
export async function teamsFromFiles(dir) {
  const files = await listFiles(dir)
  /** @type {Fits} */
  const fits = {}
  for (const [div, seasons] of Object.entries(files)) {
    const last = seasons.at(-1)
    if (!last) continue
    const [, name] = last
    const rows = parseFootballDataCsv(await readFile(join(dir, name), 'utf8'))
    const teams = [...new Set(rows.flatMap((r) => [r.home, r.away]))].sort()
    if (teams.length) fits[div] = { teams }
  }
  return fits
}

/**
 * @typedef {{ home?: string | null, away?: string | null, league?: string | null }} Fixture
 * @typedef {{ fixtures: number, resolved: number, fitted: boolean, rate?: number | null }} DivisionCount
 * @typedef {{ div: string, name: unknown, count: number }} Unmatched
 * @typedef {{ fixtures: number, noLeague: number, cups: number, notCovered: number, placedByTeams: number,
 *   divisions: Record<string, DivisionCount>, unmatched: Unmatched[], matchRate?: number | null }} NameReport
 */

/**
 * The report from fixtures ({ home, away, league }, each once) and fits ({ E0: { teams } }).
 * @param {Fixture[]} fixtures @param {Fits} fits
 * @returns {NameReport}
 */
export function nameReport(fixtures, fits) {
  /** @type {NameReport} */
  const r = { fixtures: fixtures.length, noLeague: 0, cups: 0, notCovered: 0, placedByTeams: 0, divisions: {}, unmatched: [] }
  /** @type {Map<string, Unmatched>} */
  const miss = new Map()
  for (const f of fixtures) {
    const div = divisionOf(f.league)
    if (div === 'cup') { r.cups++; continue }
    if (!div) {
      if (f.league && String(f.league).trim()) { r.notCovered++; continue }
      r.noLeague++
      if (resolveFixture({ home: f.home, away: f.away }, fits).ok) r.placedByTeams++
      continue
    }
    const d = (r.divisions[div] ??= { fixtures: 0, resolved: 0, fitted: Boolean(fits[div]) })
    d.fixtures++
    if (!fits[div]) continue
    let ok = true
    for (const name of [f.home, f.away]) {
      if (matchTeam(name, fits[div].teams)) continue
      ok = false
      const k = `${div}|${name}`
      miss.set(k, { div, name, count: (miss.get(k)?.count ?? 0) + 1 })
    }
    if (ok) d.resolved++
  }
  for (const d of Object.values(r.divisions)) d.rate = d.fitted && d.fixtures ? d.resolved / d.fixtures : null
  const fitted = Object.values(r.divisions).filter((d) => d.fitted)
  const n = fitted.reduce((a, d) => a + d.fixtures, 0)
  r.matchRate = n ? fitted.reduce((a, d) => a + d.resolved, 0) / n : null
  r.unmatched = [...miss.values()].sort((a, b) => b.count - a.count || a.div.localeCompare(b.div) || String(a.name).localeCompare(String(b.name)))
  return r
}

const pct = (/** @type {number | null | undefined} */ x) => (x == null ? '—' : `${Math.round(x * 100)}%`)

/** @param {NameReport} r @param {string} teamsFrom */
export function formatReport(r, teamsFrom) {
  const lines = [
    `Football fixtures: ${r.fixtures} (each once). Teams from ${teamsFrom}.`,
    `  in a covered league: ${Object.values(r.divisions).reduce((a, d) => a + d.fixtures, 0)} · cups and play-offs: ${r.cups} · other leagues: ${r.notCovered} · no league: ${r.noLeague} (${r.placedByTeams} placed by their teams)`,
    `Both teams matched: ${pct(r.matchRate)} of fixtures in leagues with teams loaded.`,
  ]
  for (const [div, d] of Object.entries(r.divisions).sort()) {
    lines.push(`  ${div}: ${d.fitted ? `${d.resolved} of ${d.fixtures} (${pct(d.rate)})` : `${d.fixtures} fixture(s), no teams loaded for this division`}`)
  }
  if (r.unmatched.length) {
    lines.push('Names not matched (candidates for FDUK_ALIASES in shared/models/fduk-names.mjs):')
    for (const u of r.unmatched) lines.push(`  ${u.div}  ${u.name}  ×${u.count}`)
  }
  return lines.join('\n')
}

/** Distinct football fixtures from the stored slates of the last `days` days. @param {number} days @returns {Promise<Fixture[]>} */
async function slateFixtures(days) {
  const { getClient, listDates, getSlate, close } = await import('./lib/store.mjs')
  await getClient()
  try {
    /** @type {Map<string, Fixture>} */
    const seen = new Map()
    for (const date of (await listDates()).sort().slice(-days)) {
      const s = await getSlate(date)
      for (const sp of s?.sports ?? []) {
        if (sp.key !== 'football') continue
        for (const m of sp.matches) {
          const k = `${m.home}|${m.away}`
          if (!seen.has(k) || (!seen.get(k)?.league && m.league)) seen.set(k, { home: m.home, away: m.away, league: m.league ?? null })
        }
      }
    }
    return [...seen.values()]
  } finally {
    await close()
  }
}

/** @param {{ argv?: string[], loadFixtures?: (days: number) => Promise<Fixture[]>, log?: Pick<Console, 'log' | 'warn' | 'error'> }} [opts] */
export async function run({ argv = process.argv.slice(2), loadFixtures = slateFixtures, log = console } = {}) {
  let args
  try { args = parseArgs(argv) } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    log.error(`[model:names] ${msg}`)
    return { error: msg }
  }
  const model = await loadFootballModel(args.model, { warn: log.warn })
  const fits = model ? model.divisions : await teamsFromFiles(args.dir)
  const teamsFrom = model ? args.model : `the newest downloaded season per division in ${args.dir}`
  if (!Object.keys(fits).length) {
    const error = 'no model file and no downloaded football-data.co.uk files: run `npm run history:load` first'
    log.error(`[model:names] ${error}`)
    return { error }
  }
  const report = nameReport(await loadFixtures(args.days), fits)
  log.log(args.json ? JSON.stringify(report, null, 2) : formatReport(report, teamsFrom))
  return { report }
}

/* v8 ignore start -- CLI entry */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().then((r) => { if ('error' in r) process.exitCode = 1 })
}
/* v8 ignore stop */
