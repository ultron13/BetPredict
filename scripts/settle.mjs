#!/usr/bin/env node
/**
 * Settle predictions against real final scores, then materialise the static JSON
 * snapshots the frontend reads (today + per-date history + dates index + stats).
 *
 * Result sources:
 *   - the-odds-api /scores  → basketball & cricket (needs THE_ODDS_API_KEY)
 *   - TheSportsDB           → football results (free, best-effort name match)
 *
 * Run:  node scripts/settle.mjs        (daily, after fetch-predictions.mjs)
 */
import { writeFile, readFile, mkdir, readdir, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import { getClient, getSlate, listDates, saveSlate, close as closeStore } from './lib/store.mjs'
import { pickHeadline, settleTip } from './lib/settlement.mjs'
import { computeStats } from './lib/stats.mjs'
import { listActiveSports, getScores, apiKey } from './lib/odds-api.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
const DATA = join(ROOT, 'public', 'data')
const HISTORY = join(DATA, 'history')
const ENV_FILE = join(ROOT, '.env')
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)

const norm = (s) => (s || '').toLowerCase().replace(/[^a-z]/g, '')
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'

// resultsMap: "homeNorm|awayNorm" -> { hg, ag }
async function collectResults(dates) {
  const map = new Map()
  const put = (home, away, hg, ag) => {
    if (hg == null || ag == null) return
    map.set(`${norm(home)}|${norm(away)}`, { hg: +hg, ag: +ag })
  }

  // 1) the-odds-api completed scores (basketball + cricket)
  if (apiKey()) {
    const sports = await listActiveSports(['Basketball', 'Cricket'])
    for (const sk of sports) {
      const events = (await getScores(sk, 3)) || []
      for (const ev of events) {
        if (!ev.completed || !Array.isArray(ev.scores)) continue
        const byName = Object.fromEntries(ev.scores.map((s) => [s.name, Number(s.score)]))
        put(ev.home_team, ev.away_team, byName[ev.home_team], byName[ev.away_team])
      }
    }
  }

  // 2) manual overrides — backfill results the APIs miss. JSON: { "Home|Away": "3-2" }
  const ovPath = join(DATA, 'results-override.json')
  if (existsSync(ovPath)) {
    try {
      const ov = JSON.parse(await readFile(ovPath, 'utf8'))
      for (const [k, v] of Object.entries(ov)) {
        const mm = String(v).match(/(\d+)\D+(\d+)/)
        const [h, a] = k.split('|')
        if (mm && h && a) put(h, a, +mm[1], +mm[2])
      }
      console.log(`[settle] applied ${Object.keys(ov).length} manual override(s)`)
    } catch (e) { console.warn(`[settle] override parse failed: ${e.message}`) }
  }

  // 3) TheSportsDB football results for each retained date (free, best-effort)
  for (const d of dates) {
    try {
      const res = await fetch(`https://www.thesportsdb.com/api/v1/json/3/eventsday.php?d=${d}&s=Soccer`,
        { headers: { 'User-Agent': UA } })
      if (!res.ok) continue
      const json = await res.json()
      for (const ev of json.events || []) {
        put(ev.strHomeTeam, ev.strAwayTeam, ev.intHomeScore, ev.intAwayScore)
      }
    } catch { /* ignore */ }
  }

  return map
}

function lookup(results, home, away) {
  const a = results.get(`${norm(home)}|${norm(away)}`)
  if (a) return { hg: a.hg, ag: a.ag }
  const b = results.get(`${norm(away)}|${norm(home)}`)
  if (b) return { hg: b.ag, ag: b.hg } // reversed: swap
  return null
}

// Settle every still-pending match in a slate. Returns count newly settled.
function settleSlate(slate, results) {
  let settled = 0
  for (const sport of slate.sports) {
    for (const m of sport.matches) {
      if (m.result) continue // already settled
      const score = lookup(results, m.home, m.away)
      if (!score) continue
      const headline = pickHeadline(m.tips)
      const status = settleTip(headline, score.hg, score.ag, m.home, m.away)
      m.result = {
        status, // won | lost | void
        score: `${score.hg}-${score.ag}`,
        tip: { source: headline.source, market: headline.market, pick: headline.pick },
        settledAt: new Date().toISOString(),
      }
      settled++
    }
  }
  return settled
}

async function main() {
  await getClient()
  const dates = await listDates()
  if (!dates.length) {
    console.log('[settle] no slates in Redis yet — run fetch-predictions.mjs first')
    await closeStore()
    return
  }
  console.log(`[settle] retained dates: ${dates.join(', ')}`)

  const results = await collectResults(dates)
  console.log(`[settle] collected ${results.size} final scores`)

  const slates = []
  let totalSettled = 0
  for (const d of dates) {
    const slate = await getSlate(d)
    if (!slate) continue
    const n = settleSlate(slate, results)
    if (n) { await saveSlate(d, slate); totalSettled += n }
    slates.push(slate)
  }
  console.log(`[settle] newly settled ${totalSettled} matches`)

  // ---- materialise static snapshots the frontend reads ----
  await mkdir(HISTORY, { recursive: true })
  const today = dates[0]
  const index = []
  for (const slate of slates) {
    await writeFile(join(HISTORY, `${slate.slateDate}.json`), JSON.stringify(slate))
    const ms = slate.sports.flatMap((s) => s.matches)
    const won = ms.filter((m) => m.result?.status === 'won').length
    const lost = ms.filter((m) => m.result?.status === 'lost').length
    index.push({ date: slate.slateDate, total: ms.length, settled: won + lost, won, lost })
    if (slate.slateDate === today) {
      await writeFile(join(DATA, 'predictions.json'), JSON.stringify(slate, null, 2))
    }
  }
  await writeFile(join(DATA, 'dates.json'), JSON.stringify(index))
  await writeFile(join(DATA, 'stats.json'), JSON.stringify(computeStats(slates), null, 2))

  // prune history files outside the retention window
  const keep = new Set(dates.map((d) => `${d}.json`))
  for (const f of await readdir(HISTORY)) {
    if (!keep.has(f)) await rm(join(HISTORY, f)).catch(() => {})
  }

  console.log(`[settle] materialised ${slates.length} day(s) → public/data/{history,dates,stats}.json`)
  await closeStore()
}

main().catch((e) => { console.error('[settle] fatal:', e); process.exit(1) })
