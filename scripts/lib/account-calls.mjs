// The results of people's own calls, filled in once a day for every account (iteration 211): one that nobody opened
// for 31 days lost its results with the match lists that held them. Part of the settle run, which has just read those
// lists. It reads and writes calls only: nobody is told, and nothing about a person is logged.
import { settleCalls } from '../../shared/calls.mjs'
import { localDate, slateZone } from '../../shared/dates.mjs'

/** @typedef {Pick<import('./db.mjs').Db, 'eachCalls' | 'updateCalls' | 'cacheGet' | 'cacheSet'>} CallsDb */
/** The local day this last reached every account (`cache:` in Redis). */
export const SETTLED_KEY = 'calls-settled'
/** Fits with SETTLE_DEADLINE_MS (scripts/settle.mjs) under the 300 s limit on Vercel; the next run does what is left. */
export const CALLS_BUDGET_MS = 15_000

/**
 * @param {CallsDb} db
 * @param {Array<{ slateDate: string, sports: unknown }>} slates the kept days, graded
 * @param {{ now?: () => Date, budgetMs?: number }} [opts]
 * @returns {Promise<{ accounts: number, updated: number, failed: number, done: boolean } | null>} null: already done today
 */
export async function settleAccountCalls(db, slates, { now = () => new Date(), budgetMs = CALLS_BUDGET_MS } = {}) {
  const start = now().getTime()
  const today = localDate(now(), slateZone())
  if (await db.cacheGet(SETTLED_KEY) === today) return null
  const days = /** @type {Parameters<typeof settleCalls>[1]} */ (new Map(slates.map((s) => [s.slateDate, s])))
  const out = { accounts: 0, updated: 0, failed: 0, done: true }
  for await (const { userId, calls } of db.eachCalls()) {
    // Those already filled in are quick to pass, so the next run gets further.
    if (now().getTime() - start >= budgetMs) { out.done = false; break }
    out.accounts++
    try {
      if (settleCalls(calls, days) === calls) continue
      // From the list as it is at that moment: one made meanwhile stays.
      if (await db.updateCalls(userId, (list) => settleCalls(list, days))) out.updated++
    } catch {
      out.failed++ // the next account still gets its results
    }
  }
  if (out.failed) out.done = false
  if (out.done) await db.cacheSet(SETTLED_KEY, today, 2 * 86_400)
  return out
}
