#!/usr/bin/env node
/**
 * Rebuild BetPredict's accumulator tickets for a stored slate, without fetching any
 * provider: load the slate (Redis, or the static snapshot when Redis is unavailable),
 * rebuild `accumulators` with the current rules (shared/accumulators.mjs), save it and
 * re-materialise the static JSON. AI summaries are only written with `--ai`, because
 * they are the one step that calls an external service (OpenRouter).
 *
 * Run:  npm run rebuild-accas [-- YYYY-MM-DD] [--ai]
 */
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { getClient, getSlate, listDates, saveSlate, close as closeStore } from './lib/store.mjs'
import { materialise } from './lib/results.mjs'
import { buildAccumulators, ACCA_SIZES } from '../shared/accumulators.mjs'
import { normalizeSlate } from '../shared/predictions.mjs'
import { summariseAccumulators } from './lib/acca-ai.mjs'
import { DEFAULT_MODEL } from './lib/openrouter.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
export const DATA = join(ROOT, 'public', 'data')
const ENV_FILE = join(ROOT, '.env')

/** The slate's accumulators rebuilt from its own predictions (the stored slate keeps its raw tips). */
export function rebuild(slate, { now = new Date() } = {}) {
  slate.accumulators = buildAccumulators(normalizeSlate(slate))
  slate.accumulatorsMeta = { builtAt: now.toISOString(), rebuilt: true, ai: { status: 'skipped', count: 0, note: 'rebuilt without AI summaries' } }
  return slate
}

const perSize = (accas) => ACCA_SIZES.map((n) => `${n}×${accas.filter((a) => a.size === n && a.status === 'built').length}`).join(', ')

export async function run({
  date = null, ai = false, dataDir = DATA, now = new Date(), log = console.log,
  store = { getClient, getSlate, listDates, saveSlate, closeStore },
  summarise = summariseAccumulators, aiKey = process.env.OPENROUTER_API_KEY, aiModel = process.env.OPENROUTER_MODEL || DEFAULT_MODEL,
} = {}) {
  const addAi = async (slate) => {
    if (!ai) return
    const max = Number.parseInt(process.env.ACCA_AI_MAX ?? '', 10)
    slate.accumulatorsMeta.ai = await summarise(slate.accumulators, { apiKey: aiKey, model: aiModel, sources: slate.sources, log, ...(Number.isInteger(max) ? { max } : {}) })
  }

  // Redis first: it is the source of truth.
  let dates = []
  try {
    await store.getClient()
    dates = await store.listDates()
  } catch (e) {
    log(`[rebuild-accas] Redis unavailable (${e.message}); using the static snapshot`)
  }
  try {
    const target = date ?? dates[0]
    if (target && dates.includes(target)) {
      const slate = await store.getSlate(target)
      if (slate) {
        rebuild(slate, { now })
        await addAi(slate)
        await store.saveSlate(target, slate)
        const slates = (await Promise.all(dates.map((d) => (d === target ? slate : store.getSlate(d))))).filter(Boolean)
        await materialise(slates, dates, dataDir)
        log(`[rebuild-accas] ${target} (Redis): tickets per size ${perSize(slate.accumulators)}`)
        return { date: target, from: 'redis', accumulators: slate.accumulators }
      }
    }

    // Fallback: the snapshot of the latest slate.
    const file = join(dataDir, 'predictions.json')
    if (!existsSync(file)) throw new Error(`no slate for ${target ?? 'the latest date'} in Redis and no ${file}`)
    const slate = JSON.parse(await readFile(file, 'utf8'))
    if (date && slate.slateDate !== date) throw new Error(`the snapshot holds ${slate.slateDate}, not ${date}; start Redis to rebuild other dates`)
    rebuild(slate, { now })
    await addAi(slate)
    await writeFile(file, JSON.stringify(slate, null, 2))
    const hist = join(dataDir, 'history', `${slate.slateDate}.json`)
    if (existsSync(hist)) await writeFile(hist, JSON.stringify(slate))
    log(`[rebuild-accas] ${slate.slateDate} (snapshot): tickets per size ${perSize(slate.accumulators)}`)
    return { date: slate.slateDate, from: 'snapshot', accumulators: slate.accumulators }
  } finally {
    await store.closeStore().catch(() => {})
  }
}

/* v8 ignore start -- CLI entry */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)
  const args = process.argv.slice(2)
  const date = args.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a)) ?? null
  run({ date, ai: args.includes('--ai') }).catch((e) => { console.error('[rebuild-accas] fatal:', e.message); process.exit(1) })
}
/* v8 ignore stop */
