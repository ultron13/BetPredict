#!/usr/bin/env node
/**
 * Settle predictions against real final scores, then materialise the static JSON
 * snapshots the frontend reads (today + per-date history + dates index + stats).
 *
 * The Redis slate is the settlement ledger: each match's `result` is written back to
 * it once (headline grade + per-tip grades). Already-settled headlines are never
 * re-graded; older results missing per-tip grades are backfilled from their score.
 *
 * Run:  node scripts/settle.mjs        (daily, after fetch-predictions.mjs)
 */
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import { getClient, getSlate, listDates, saveSlate, close as closeStore } from './lib/store.mjs'
import { settleSlate } from './lib/settlement.mjs'
import { collectResults, materialise } from './lib/results.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
export const DATA = join(ROOT, 'public', 'data')
const ENV_FILE = join(ROOT, '.env')

export async function run({ dataDir = DATA, store = { getClient, getSlate, listDates, saveSlate, closeStore } } = {}) {
  await store.getClient()
  try {
    const dates = await store.listDates()
    if (!dates.length) {
      console.log('[settle] no slates in Redis yet — run fetch-predictions.mjs first')
      return { settled: 0, backfilled: 0, days: 0 }
    }
    console.log(`[settle] retained dates: ${dates.join(', ')}`)

    const { results, report } = await collectResults(dates, { dataDir })
    console.log(`[settle] collected ${results.size} final scores (odds-api ${report.oddsapi}, overrides ${report.overrides}, TheSportsDB ${report.thesportsdb})`)
    if (report.errors.length) console.warn(`[settle] ${report.errors.length} result-source error(s): ${report.errors.slice(0, 3).join('; ')}`)

    const slates = []
    let settled = 0
    let backfilled = 0
    for (const d of dates) {
      const slate = await store.getSlate(d)
      if (!slate) continue
      const n = settleSlate(slate, results)
      if (n.settled || n.backfilled) await store.saveSlate(d, slate)
      settled += n.settled
      backfilled += n.backfilled
      slates.push(slate)
    }
    console.log(`[settle] newly settled ${settled} matches, backfilled per-tip grades on ${backfilled}`)

    await materialise(slates, dates, dataDir)
    console.log(`[settle] materialised ${slates.length} day(s) → ${dataDir}/{history,dates,stats}.json`)
    return { settled, backfilled, days: slates.length }
  } finally {
    await store.closeStore()
  }
}

/* v8 ignore start -- CLI entry */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)
  run().catch((e) => { console.error('[settle] fatal:', e); process.exit(1) })
}
/* v8 ignore stop */
