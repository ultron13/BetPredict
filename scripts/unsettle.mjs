#!/usr/bin/env node
/**
 * Remove a wrongly graded result (I-24 slice 5). Settlement never overwrites a result, so a
 * score taken in error (e.g. an in-play TheSportsDB score, fixed in slice 4) stays until it
 * is removed here. The next `npm run settle` grades the match again from final sources only.
 *
 * For every retained slate it finds the fixture (every word of each team name given is in
 * the stored name, accents ignored; the kick-off date, or
 * the slate date when there is none, must equal --date), moves its `result` into an audit
 * list `resultRemoved`, and clears mixed-ticket legs that copied the grade (I-21).
 * Accumulator tickets are graded from the match, so they follow.
 *
 * A dry run unless --apply. Against production it needs a fresh backup and the owner's
 * written approval first (VERCEL.md).
 *
 * Run:  npm run unsettle -- --date YYYY-MM-DD --home "Team" --away "Team" --reason "why" [--apply]
 */
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import { getClient, getSlate, listDates, saveSlate, close as closeStore } from './lib/store.mjs'

const ENV_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '.env')

// Every word of the name given (accents ignored) must be a word of the stored name, so
// "Partizan" finds "FK Partizan" but "Radnicki Nis" does not find "Radnički 1923".
const words = (/** @type {unknown} */ s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
const same = (/** @type {unknown} */ stored, /** @type {unknown} */ given) => { const have = new Set(words(stored)); const want = words(given); return want.length > 0 && want.every((w) => have.has(w)) }

/**
 * The parts of a stored slate this script reads and changes.
 * @typedef {{ score?: unknown, status?: unknown, settledAt?: unknown }} UResult
 * @typedef {{ id?: string, home?: string | null, away?: string | null, kickoffUtc?: string | null, result?: UResult | null,
 *   resultRemoved?: unknown[] }} UMatch
 * @typedef {{ sport?: string, matchId?: string, date?: string | null, home?: string | null, away?: string | null, result?: unknown }} ULeg
 * @typedef {{ slateDate?: string, sports?: Array<{ key: string, matches?: UMatch[] }>,
 *   mixed?: { batches?: Array<{ tickets?: Array<{ legs?: ULeg[] }> }> } | null }} USlate
 * @typedef {{ date: string, home: string, away: string, reason: string, apply: boolean }} UnsettleArgs
 */

/**
 * Un-settle the fixture on one slate, in place. Returns { matches, legs } changed.
 * @param {USlate | null | undefined} slate
 * @param {{ date: string, home: string, away: string, reason: string, now?: Date }} fixture
 */
export function unsettleSlate(slate, { date, home, away, reason, now = new Date() }) {
  /** @type {Set<string>} */
  const keys = new Set()
  let matches = 0
  for (const sp of slate?.sports ?? []) {
    for (const m of sp.matches ?? []) {
      const day = m.kickoffUtc ? String(m.kickoffUtc).slice(0, 10) : slate?.slateDate
      if (day !== date || !same(m.home, home) || !same(m.away, away)) continue
      keys.add(`${sp.key}|${m.id}`)
      if (!m.result) continue
      const { score, status, settledAt } = m.result
      m.resultRemoved = [...(m.resultRemoved ?? []), { score, status, settledAt, removedAt: now.toISOString(), reason }]
      delete m.result
      matches++
    }
  }
  let legs = 0
  for (const b of slate?.mixed?.batches ?? []) {
    for (const t of b.tickets ?? []) {
      for (const leg of t.legs ?? []) {
        const hit = keys.has(`${leg.sport}|${leg.matchId}`) || (leg.date === date && same(leg.home, home) && same(leg.away, away))
        if (hit && leg.result !== undefined) { delete leg.result; legs++ }
      }
    }
  }
  return { matches, legs }
}

/** CLI arguments → { date, home, away, reason, apply }. @param {string[]} argv @returns {UnsettleArgs} */
export function parseArgs(argv) {
  const get = (/** @type {string} */ name) => {
    const i = argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`))
    if (i < 0) return undefined
    return argv[i].includes('=') ? argv[i].slice(argv[i].indexOf('=') + 1) : argv[i + 1]
  }
  const out = { date: get('date'), home: get('home'), away: get('away'), reason: get('reason'), apply: argv.includes('--apply') }
  for (const k of /** @type {const} */ (['date', 'home', 'away', 'reason'])) if (!out[k]) throw new Error(`--${k} is required`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(out.date ?? '')) throw new Error('--date must be YYYY-MM-DD')
  return /** @type {UnsettleArgs} */ (out)
}

/**
 * @param {UnsettleArgs} args
 * @param {{ store?: { getClient: () => Promise<unknown>, getSlate: (date: string) => Promise<USlate | null>, listDates: () => Promise<string[]>,
 *   saveSlate(date: string, slate: USlate): Promise<unknown>, closeStore: () => Promise<unknown> }, now?: () => Date, log?: Pick<Console, 'log'> }} [deps]
 */
export async function run({ date, home, away, reason, apply }, { store = { getClient, getSlate, listDates, saveSlate, closeStore }, now = () => new Date(), log = console } = {}) {
  await store.getClient()
  try {
    let matches = 0
    let legs = 0
    /** @type {string[]} */
    const saved = []
    for (const d of await store.listDates()) {
      const s = await store.getSlate(d)
      if (!s) continue
      const n = unsettleSlate(s, { date, home, away, reason, now: now() })
      if (!n.matches && !n.legs) continue
      matches += n.matches
      legs += n.legs
      log.log(`[unsettle] ${d}: ${n.matches} result(s), ${n.legs} mixed-ticket leg(s)`)
      if (apply) { await store.saveSlate(d, s); saved.push(d) }
    }
    log.log(apply
      ? `[unsettle] removed ${matches} result(s) and ${legs} leg grade(s); run npm run settle to grade again`
      : `[unsettle] dry run: ${matches} result(s) and ${legs} leg grade(s) would be removed; add --apply to save`)
    return { matches, legs, saved }
  } finally {
    await store.closeStore()
  }
}

/* v8 ignore start -- CLI entry */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)
  run(parseArgs(process.argv.slice(2))).catch((e) => { console.error('[unsettle] fatal:', e instanceof Error ? e.message : String(e)); process.exit(1) })
}
/* v8 ignore stop */
