// Final-score collection for settlement.
//   1) the-odds-api /scores  → basketball & cricket (needs THE_ODDS_API_KEY)
//   2) manual overrides       → public/data/results-override.json { "Home|Away": "2-1" }
//   3) TheSportsDB            → football (free test key "123" unless THESPORTSDB_KEY is set;
//                               the old public key "3" was permanently disabled upstream)
import { readFile, writeFile, mkdir, readdir, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { normName } from '../../shared/predictions.mjs'
import { listActiveSports, getScores, apiKey } from './odds-api.mjs'
import { getJson } from './http.mjs'
import { computeStats, summariseSlate } from './stats.mjs'

export function createResultsMap() {
  const map = new Map()
  const put = (home, away, hg, ag) => {
    if (hg == null || ag == null || hg === '' || ag === '') return
    if (!Number.isFinite(+hg) || !Number.isFinite(+ag)) return
    map.set(`${normName(home)}|${normName(away)}`, { hg: +hg, ag: +ag })
  }
  return { map, put }
}

export async function collectResults(dates, { dataDir, log = console } = {}) {
  const { map, put } = createResultsMap()
  const report = { oddsapi: 0, overrides: 0, thesportsdb: 0, errors: [] }

  if (apiKey()) {
    for (const sk of await listActiveSports(['Basketball', 'Cricket'])) {
      for (const ev of (await getScores(sk, 3)) || []) {
        if (!ev.completed || !Array.isArray(ev.scores)) continue
        const byName = Object.fromEntries(ev.scores.map((s) => [s.name, s.score]))
        const before = map.size
        put(ev.home_team, ev.away_team, byName[ev.home_team], byName[ev.away_team])
        report.oddsapi += map.size - before
      }
    }
  }

  const ovPath = dataDir && join(dataDir, 'results-override.json')
  if (ovPath && existsSync(ovPath)) {
    try {
      const ov = JSON.parse(await readFile(ovPath, 'utf8'))
      for (const [k, v] of Object.entries(ov)) {
        const mm = String(v).match(/(\d+)\D+(\d+)/)
        const [h, a] = k.split('|')
        if (mm && h && a) { put(h, a, +mm[1], +mm[2]); report.overrides++ }
      }
      log.log(`[settle] applied ${report.overrides} manual override(s)`)
    } catch (e) {
      log.warn(`[settle] override parse failed: ${e.message}`)
      report.errors.push(`overrides: ${e.message}`)
    }
  }

  for (const d of dates) {
    try {
      const key = encodeURIComponent(process.env.THESPORTSDB_KEY || '123')
      const json = await getJson(`https://www.thesportsdb.com/api/v1/json/${key}/eventsday.php?d=${d}&s=Soccer`, { retries: 1, timeoutMs: 15000 })
      for (const ev of json?.events || []) {
        const before = map.size
        put(ev.strHomeTeam, ev.strAwayTeam, ev.intHomeScore, ev.intAwayScore)
        report.thesportsdb += map.size - before
      }
    } catch (e) {
      report.errors.push(`thesportsdb ${d}: ${e.message}`)
    }
  }
  return { results: map, report }
}

/**
 * Write the static snapshots the frontend falls back to:
 * predictions.json (latest), history/<date>.json, dates.json, stats.json.
 * Files outside the retention window are pruned.
 */
export async function materialise(slates, dates, dataDir) {
  const history = join(dataDir, 'history')
  await mkdir(history, { recursive: true })
  const today = dates[0]
  const index = []
  for (const slate of slates) {
    await writeFile(join(history, `${slate.slateDate}.json`), JSON.stringify(slate))
    index.push(summariseSlate(slate))
    if (slate.slateDate === today) await writeFile(join(dataDir, 'predictions.json'), JSON.stringify(slate, null, 2))
  }
  index.sort((a, b) => b.date.localeCompare(a.date))
  await writeFile(join(dataDir, 'dates.json'), JSON.stringify(index))
  await writeFile(join(dataDir, 'stats.json'), JSON.stringify(computeStats(slates), null, 2))

  const keep = new Set(dates.map((d) => `${d}.json`))
  for (const f of await readdir(history)) {
    if (!keep.has(f)) await rm(join(history, f)).catch(() => {})
  }
  return index
}
