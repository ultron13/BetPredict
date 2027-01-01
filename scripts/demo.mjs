#!/usr/bin/env node
/**
 * The whole app on this machine with sample matches (npm run demo, iteration 186): the real API,
 * built site, Redis store, accumulators, combos, grading and track record, with no internet, key
 * or deployment. Needs a Redis here (`npm run redis`, or `redis-server`).
 *
 *   npm run demo             build the site, add the days that are missing, serve http://localhost:3001
 *   npm run demo -- --fresh  start over: empties the sample database, its accounts too
 *
 * It writes only to its own database on this machine (number 9; DEMO_REDIS_URL names another), and
 * refuses a remote Redis and a database that holds anything it did not make. The admin console's
 * "Refresh now" still asks the real sources, so real matches would join the sample ones.
 */
import { recordPosted } from './lib/posted-record.mjs'
import { pathToFileURL } from 'node:url'
import { addDays, localDate, slateZone } from '../shared/dates.mjs'
import { buildAccumulators } from '../shared/accumulators.mjs'
import { buildCombos } from '../shared/match-combos.mjs'
import { addMixedBatch, MIXED_DAYS } from '../shared/mixed.mjs'
import { demoSlate, demoScore } from './lib/demo-data.mjs'
import { createResultsMap } from './lib/results.mjs'
import { run as settle } from './settle.mjs'

export const DEMO_URL = 'redis://127.0.0.1:6379/9'
/** Marks a database as the sample one. */
export const MARKER = 'demo:marker'
/** Days before today. */
export const PAST_DAYS = 13
/** A game has its final score this long after it starts. */
export const GAME_MS = 2 * 3_600_000
const EVERY_MS = 5 * 60_000
const PASSWORD = 'sample-password'
export const ACCOUNTS = [{ email: 'admin@demo.test', role: 'admin' }, { email: 'user@demo.test', role: 'user' }]

/**
 * Why the sample data may not go to this Redis address; null when it may.
 * @param {string} url
 */
export function refusal(url) {
  /** @type {URL} */
  let u
  try { u = new URL(url) } catch { return `${url} is not a Redis address` }
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) return `sample data goes only to a Redis on this machine, not to ${u.hostname}`
  if (!/^\/[1-9]\d*$/.test(u.pathname)) return 'sample data needs a database of its own: end the address with a number from 1, such as /9'
  return null
}

/**
 * Makes the connected database the sample one, or throws when it holds something else.
 * @param {{ get(key: string): Promise<unknown>, dbSize(): Promise<number>, set(key: string, value: string): Promise<unknown>, flushDb(): Promise<unknown> }} client
 * @param {{ fresh?: boolean }} [opts]
 */
export async function claim(client, { fresh = false } = {}) {
  if (!(await client.get(MARKER)) && (await client.dbSize()) > 0) throw new Error('this Redis database already holds other data; set DEMO_REDIS_URL to an empty one')
  if (fresh) await client.flushDb()
  await client.set(MARKER, '1')
}

/** @typedef {import('./fetch-predictions.mjs').FetchSlate} FetchSlate */
/**
 * @typedef {{ getSlate: (date: string) => Promise<unknown>, saveSlate: (date: string, slate: unknown, opts?: { index?: boolean }) => Promise<unknown> }
 *   & Omit<import('./settle.mjs').SettleStore, 'closeStore'> & Partial<import('./lib/posted-record.mjs').PostedStore>} DemoStore
 */

/**
 * Adds the sample days that are missing up to the day after tomorrow, then grades the games that
 * are over with the real settlement. Run again later, it adds the new day and the new results.
 * @param {DemoStore} store @param {{ now?: Date, pastDays?: number, log?: import('./settle.mjs').SettleLog,
 *   db?: (() => Promise<import('./settle.mjs').SettleJobs>) | null }} [opts] `db`: where each run's jobs are recorded, for System health
 */
export async function seedDemo(store, { now = new Date(), pastDays = PAST_DAYS, log = { log() {}, warn() {} }, db = null } = {}) {
  const tz = slateZone()
  const today = /** @type {string} */ (localDate(now, tz))
  let added = 0
  /** @type {string[]} */
  const fresh = []
  /** @type {Map<string, FetchSlate>} */
  const days = new Map()
  // The furthest day first: a day's mixed accumulators need the days after it.
  for (let i = MIXED_DAYS - 1; i >= -pastDays; i--) {
    const date = addDays(today, i)
    const stored = /** @type {FetchSlate | null} */ (await store.getSlate(date))
    // Past days are built as at their midnight, so no pick is dated after its game.
    const at = i < 0 ? new Date(`${date}T00:00:00Z`) : now
    const slate = stored ?? /** @type {FetchSlate} */ (demoSlate(date, { now: at, tz }))
    days.set(date, slate)
    // A day saved ahead gets its combos and mixed accumulators, and is listed, once it is today.
    if (stored && (i > 0 || stored.combos)) {
      // Real days are fetched again every hour; without this, today's would soon read as out of date.
      if (i === 0 && now.getTime() - Date.parse(String(stored.generatedAt)) >= 3_600_000) await store.saveSlate(date, { ...stored, generatedAt: now.toISOString() })
      continue
    }
    slate.generatedAt = at.toISOString()
    slate.accumulators ??= buildAccumulators(slate, { now: at })
    slate.accumulatorsMeta = { builtAt: at.toISOString(), ...(i > 0 ? { provisional: true } : {}), ai: { status: 'skipped', count: 0 } }
    if (i <= 0) {
      slate.combos = { builtAt: at.toISOString(), tickets: buildCombos(slate, { now: at }) }
      const next = Array.from({ length: MIXED_DAYS - 1 }, (_, k) => days.get(addDays(date, k + 1)))
      slate.mixed = { batches: addMixedBatch([], [slate, ...next], { now: at }).batches }
    }
    await store.saveSlate(date, slate, { index: i <= 0 })
    added++
    if (i <= 0) fresh.push(date)
  }
  const { listPosted, appendPosted } = store
  if (listPosted && appendPosted) {
    for (const date of fresh.sort()) await recordPosted({ listPosted, appendPosted }, /** @type {FetchSlate} */ (days.get(date)), { now: date < today ? new Date(`${date}T00:00:00Z`) : now })
  }
  const { map: results, list, put, check: validation } = createResultsMap()
  for (const [date, slate] of days) {
    for (const sport of slate.sports) {
      for (const m of sport.matches) {
        if (!m.kickoffUtc || Date.parse(m.kickoffUtc) + GAME_MS > now.getTime()) continue
        const s = demoScore(date, sport.key, m.home, m.away)
        put(m.home, m.away, s.hg, s.ag, date, 'Sample data', sport.key)
      }
    }
  }
  if (added && db) {
    const jobs = await db()
    await jobs.finishJob((await jobs.createJob('fetch', { date: today })).id, { status: 'ok', error: null })
  }
  const { settled } = await settle({
    dataDir: null, db, env: {}, log, now: () => now,
    store: { ...store, closeStore: async () => {} },
    collect: async () => ({ results, list, fixtures: [], olFixtures: [], report: { validation, oddsapi: 0, overrides: 0, footballdata: 0, thesportsdb: 0, openligadb: 0, errors: [], fdChecked: false, oddsApiChecked: false, olChecked: false } }),
  })
  return { added, settled }
}

/* v8 ignore start -- CLI entry: opens connections and a server */
async function main() {
  const url = process.env.DEMO_REDIS_URL || DEMO_URL
  const why = process.env.NODE_ENV === 'production' ? 'the demo does not run with NODE_ENV=production' : refusal(url)
  if (why) throw new Error(why)
  // Set before the server reads .env, which never replaces a value already set. No automatic
  // fetch: it would put real matches among the sample ones.
  Object.assign(process.env, { REDIS_URL: url, AUTO_UPDATE_MINUTES: '0', PUSH_NOTICES: '0' })
  // Checking many pages in a row from one machine is not a crowd.
  process.env.RATE_LIMIT_PER_MIN ??= '3000'
  process.env.BOT_BURST_LIMIT ??= '1000'
  const store = await import('./lib/store.mjs')
  const { getDb } = await import('./lib/db.mjs')
  const { hashPassword } = await import('../server/auth.mjs')
  const say = (/** @type {string} */ text) => process.stdout.write(`[demo] ${text}\n`)
  await claim(await store.getClient(), { fresh: process.argv.includes('--fresh') })
  const update = async () => {
    const { added, settled } = await seedDemo(store, { db: getDb })
    if (added || settled) say(`${added} day(s) added, ${settled} game(s) graded`)
  }
  await update()
  const db = await getDb()
  for (const { email, role } of ACCOUNTS) if (!(await db.getUserByEmail(email))) await db.createUser({ email, role, passwordHash: await hashPassword(PASSWORD) })
  await import('../server/index.mjs')
  say(`open http://localhost:${process.env.PORT || 3001}  (sample matches only)`)
  for (const { email, role } of ACCOUNTS) say(`${role}: ${email}, password ${PASSWORD}`)
  setInterval(() => { update().catch((e) => say(`could not add results: ${e instanceof Error ? e.message : e}`)) }, EVERY_MS).unref()
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { process.stderr.write(`[demo] ${e instanceof Error ? e.message : e}\n`); process.exit(1) })
}
/* v8 ignore stop */
