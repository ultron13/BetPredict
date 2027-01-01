#!/usr/bin/env node
/**
 * Rebuild BetPredict's accumulator tickets for a stored slate, without fetching any
 * provider: load the slate (Redis, or the static snapshot when Redis is unavailable),
 * rebuild `accumulators` with the current rules (shared/accumulators.mjs), save it and
 * re-materialise the static JSON. AI summaries are only written with `--ai`, because
 * they are the one step that calls an external service (OpenRouter).
 *
 * Run:  npm run rebuild-accas [-- YYYY-MM-DD] [--ai] [--sizes 2,4,5]
 *
 * --sizes rebuilds only those sizes and keeps every other ticket (and its AI summary) as it
 * is: tickets of one size never depend on another size's, so adding a size is safe.
 */
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { getClient, getSlate, listDates, saveSlate, listPosted, appendPosted, close as closeStore } from './lib/store.mjs'
import { materialise } from './lib/results.mjs'
import { buildAccumulators, ACCA_SIZES } from '../shared/accumulators.mjs'
import { normalizeSlate } from '../shared/predictions.mjs'
import { summariseAccumulators } from './lib/acca-ai.mjs'
import { DEFAULT_MODEL } from './lib/openrouter.mjs'
import { checkStoredSlate } from './lib/stored-slate.mjs'
import { loadExcludedMatches, dropExcludedMatches } from './lib/exclusions.mjs'
import { recordPosted } from './lib/posted-record.mjs'
import { localDate, slateZone } from '../shared/dates.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
export const DATA = join(ROOT, 'public', 'data')
const ENV_FILE = join(ROOT, '.env')

/**
 * A stored slate, as this script reads and rebuilds it: the store's checked slate type, with the
 * source names the AI summaries print.
 * @typedef {import('./lib/slate.mjs').SlTicket} RTicket
 * @typedef {import('./lib/slate.mjs').SlSlate & { sources?: import('./lib/acca-ai.mjs').AiSources }} RSlate
 * @typedef {{ getClient: () => Promise<unknown>, getSlate: (date: string) => Promise<RSlate | null>, listDates: () => Promise<string[]>,
 *   saveSlate(date: string, slate: RSlate): Promise<unknown>, closeStore: () => Promise<unknown> }
 *   & Partial<import('./lib/posted-record.mjs').PostedStore>} RStore
 */

/**
 * The slate's accumulators rebuilt from its own predictions (the stored slate keeps its raw
 * tips). With `sizes`, only those sizes are rebuilt; the rest, and the AI report, are kept.
 * @param {RSlate} slate
 * @param {{ now?: Date, sizes?: number[] | null, excluded?: import('./lib/exclusions.mjs').Excluded[] }} [opts]
 */
export function rebuild(slate, { now = new Date(), sizes = null, excluded = [] } = {}) {
  // Excluded matches (config/excluded-matches.json) leave the slate first; a size whose
  // kept tickets held one is rebuilt too, so no ticket keeps an excluded leg.
  const { removed, sizesHit } = dropExcludedMatches(slate, excluded)
  const note = removed.length ? { excludedMatches: removed } : {}
  // Today's or a later slate: a game that has kicked off is never a new leg (I-19, as in the
  // fetch). A past slate is rebuilt as it stood, or every game would be left out.
  const today = localDate(now, slateZone())
  const cutoff = slate.slateDate && today != null && slate.slateDate >= today ? { now } : {}
  if (sizes?.length) {
    const only = ACCA_SIZES.filter((n) => sizes.includes(n) || sizesHit.includes(n))
    const fresh = buildAccumulators(normalizeSlate(slate), { sizes: only, ...cutoff })
    const kept = (slate.accumulators || []).filter((a) => !only.includes(a.size))
    slate.accumulators = [...kept, ...fresh].sort((a, b) => a.size - b.size || (a.ticket ?? 1) - (b.ticket ?? 1))
    slate.accumulatorsMeta = { ...(slate.accumulatorsMeta || {}), rebuiltSizes: only, rebuiltAt: now.toISOString(), ...note }
    return slate
  }
  slate.accumulators = buildAccumulators(normalizeSlate(slate), cutoff)
  slate.accumulatorsMeta = { builtAt: now.toISOString(), rebuilt: true, ai: { status: 'skipped', count: 0, note: 'rebuilt without AI summaries' }, ...note }
  return slate
}


/** `--sizes 2,4,5` (or `--sizes=2,4,5`) → [2, 4, 5]; null when absent. Unknown sizes are an error. @param {string[]} args */
export function parseSizes(args) {
  const i = args.findIndex((a) => a === '--sizes' || a.startsWith('--sizes='))
  if (i < 0) return null
  const raw = args[i].includes('=') ? args[i].split('=')[1] : args[i + 1]
  const sizes = String(raw ?? '').split(',').filter(Boolean).map(Number)
  const bad = sizes.filter((n) => !ACCA_SIZES.includes(n))
  if (!sizes.length || bad.length) throw new Error(`--sizes takes a comma-separated list of ${ACCA_SIZES.join(', ')}`)
  return sizes
}

const perSize = (/** @type {Array<{ size: number, status?: string }> | undefined} */ accas = []) => ACCA_SIZES.map((n) => `${n}×${accas.filter((a) => a.size === n && a.status === 'built').length}`).join(', ')

/**
 * @param {{ date?: string | null, ai?: boolean, sizes?: number[] | null, excluded?: import('./lib/exclusions.mjs').Excluded[] | null,
 *   dataDir?: string, now?: Date, log?: (msg: string) => void, store?: RStore, summarise?: typeof summariseAccumulators,
 *   aiKey?: string, aiModel?: string }} [opts]
 */
export async function run({
  date = null, ai = false, sizes = null, excluded = null, dataDir = DATA, now = new Date(), log = console.log,
  store = { getClient, getSlate, listDates, saveSlate, listPosted, appendPosted, closeStore },
  summarise = summariseAccumulators, aiKey = process.env.OPENROUTER_API_KEY, aiModel = process.env.OPENROUTER_MODEL || DEFAULT_MODEL,
} = {}) {
  const list = excluded ?? await loadExcludedMatches()
  const addAi = async (/** @type {RSlate} */ slate) => {
    if (!ai) return
    if (sizes) {
      // Only the new tickets: summarise them and add the count to the kept report.
      const meta = slate.accumulatorsMeta ?? (slate.accumulatorsMeta = {})
      const rebuilt = Array.isArray(meta.rebuiltSizes) ? meta.rebuiltSizes.filter((n) => typeof n === 'number') : sizes
      const fresh = (slate.accumulators ?? []).filter((a) => rebuilt.includes(a.size))
      const max = Number.parseInt(process.env.ACCA_AI_MAX ?? '', 10)
      const r = await summarise(fresh, { apiKey: aiKey, model: aiModel, sources: slate.sources, log, max: Number.isInteger(max) ? max : rebuilt.length })
      meta.aiRebuiltSizes = r
      return
    }
    const max = Number.parseInt(process.env.ACCA_AI_MAX ?? '', 10)
    const meta = slate.accumulatorsMeta ?? (slate.accumulatorsMeta = {})
    meta.ai = await summarise(slate.accumulators ?? [], { apiKey: aiKey, model: aiModel, sources: slate.sources, log, ...(Number.isInteger(max) ? { max } : {}) })
  }

  // Redis first: it is the source of truth.
  /** @type {string[]} */
  let dates = []
  try {
    await store.getClient()
    dates = await store.listDates()
  } catch (e) {
    log(`[rebuild-accas] Redis unavailable (${e instanceof Error ? e.message : String(e)}); using the static snapshot`)
  }
  try {
    const target = date ?? dates[0]
    if (target && dates.includes(target)) {
      const slate = await store.getSlate(target)
      if (slate) {
        rebuild(slate, { now, sizes, excluded: list })
        await addAi(slate)
        await store.saveSlate(target, slate)
        // The rebuilt accumulators are a new version beside the posted ones (iteration 195).
        const { listPosted: entries, appendPosted: append } = store
        if (entries && append) await recordPosted({ listPosted: entries, appendPosted: append }, slate, { now })
        const slates = (await Promise.all(dates.map((d) => (d === target ? slate : store.getSlate(d))))).filter(/** @returns {s is RSlate} */ (s) => s != null)
        await materialise(slates, dates, dataDir)
        log(`[rebuild-accas] ${target} (Redis): tickets per size ${perSize(slate.accumulators)}`)
        return { date: target, from: 'redis', accumulators: slate.accumulators }
      }
    }

    // Fallback: the snapshot of the latest slate.
    const file = join(dataDir, 'predictions.json')
    if (!existsSync(file)) throw new Error(`no slate for ${target ?? 'the latest date'} in Redis and no ${file}`)
    // Checked as a stored slate is (store.mjs readSlate): the slate model, as the pipeline wrote it.
    const raw = JSON.parse(await readFile(file, 'utf8'))
    const checked = checkStoredSlate(raw)
    if ('problems' in checked) throw new Error(`${file} is not a usable slate: ${checked.problems.join('; ')}`)
    const slate = /** @type {RSlate} */ (raw)
    if (date && slate.slateDate !== date) throw new Error(`the snapshot holds ${slate.slateDate}, not ${date}; start Redis to rebuild other dates`)
    rebuild(slate, { now, sizes, excluded: list })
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
  let sizes
  try { sizes = parseSizes(args) } catch (e) { console.error('[rebuild-accas]', e instanceof Error ? e.message : String(e)); process.exit(2) }
  run({ date, ai: args.includes('--ai'), sizes }).catch((e) => { console.error('[rebuild-accas] fatal:', e instanceof Error ? e.message : String(e)); process.exit(1) })
}
/* v8 ignore stop */
