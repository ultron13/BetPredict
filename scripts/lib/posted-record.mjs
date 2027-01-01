// What BetPredict posted, kept so that an outsider can check it was not edited (iteration 195, PRODUCT_FEATURES 4).
//
// Each time accumulators are posted, or a posted set changes, their selections are written once to a file. The
// SHA-256 of that file, its fingerprint, is listed for good; a change makes a new version beside the old one,
// never in its place. Every file names the fingerprint before it, so a file taken out or replaced later breaks
// the chain for anyone who kept a later one.
//
// What it cannot show: that our clock was right, or that nothing was replaced before somebody outside kept a
// fingerprint. The page says so (src/components/PostedRecord.jsx). Only BetPredict's own accumulators are in it:
// not which sources backed a selection, nor their picks, links or prices (their terms).
import { createHash } from 'node:crypto'

/** @typedef {'daily' | 'combos' | 'mixed'} PostedKind */
/**
 * @typedef {{ n: number, date: string, kind: PostedKind, batch?: number, version: number, recordedAt: string, postedAt: string | null,
 *   firstKickOff: string | null, unknownKickOffs: number, accumulators: number, content: string, hash: string, previous: string | null }} PostedEntry
 *   `n`: its place in the chain; `content`: a digest of the selections alone, to see whether a posted set changed
 * @typedef {{ sport?: unknown, home?: unknown, away?: unknown, date?: unknown, kickoffUtc?: unknown, market?: unknown, pick?: unknown }} PLeg
 * @typedef {{ status?: unknown, size?: unknown, ticket?: unknown, combinedProb?: unknown, legs?: PLeg[] }} PTicket
 * @typedef {{ slateDate: string, accumulators?: unknown, accumulatorsMeta?: unknown, combos?: unknown, mixed?: unknown }} PSlate
 * @typedef {{ kind: PostedKind, batch?: number, postedAt: string | null, accumulators: ReturnType<typeof accumulatorOf>[] }} Posting
 * @typedef {{ listPosted: (from?: string) => Promise<PostedEntry[]>, appendPosted: (entry: PostedEntry, text: string) => Promise<boolean> }} PostedStore
 */

/** @param {string} text */
export const fingerprint = (text) => createHash('sha256').update(text).digest('hex')

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isRec = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (/** @type {unknown} */ v) => (typeof v === 'string' ? v : null)

/** @param {PTicket} t @param {string} date the day it was posted for */
const accumulatorOf = (t, date) => ({
  size: Number(t.size),
  number: Number(t.ticket ?? 1),
  estimatedChance: typeof t.combinedProb === 'number' ? t.combinedProb : null,
  selections: (t.legs ?? []).map((l) => ({
    match: `${l.home} v ${l.away}`, sport: text(l.sport), date: text(l.date) ?? date,
    kickOff: typeof l.kickoffUtc === 'string' && Number.isFinite(Date.parse(l.kickoffUtc)) ? new Date(l.kickoffUtc).toISOString() : null,
    market: text(l.market), pick: text(l.pick),
  })),
})

/** The sets a slate has posted. Provisional accumulators still change, so they are not. @param {PSlate} slate @returns {Posting[]} */
export function postings(slate) {
  const built = (/** @type {unknown} */ list) => (Array.isArray(list) ? /** @type {PTicket[]} */ (list) : []).filter((t) => t.status === 'built').map((t) => accumulatorOf(t, slate.slateDate))
  const meta = isRec(slate.accumulatorsMeta) ? slate.accumulatorsMeta : {}
  const combos = isRec(slate.combos) ? slate.combos : {}
  const batches = isRec(slate.mixed) && Array.isArray(slate.mixed.batches) ? slate.mixed.batches.filter(isRec) : []
  return [
    ...(meta.provisional ? [] : [{ kind: /** @type {const} */ ('daily'), postedAt: text(meta.builtAt), accumulators: built(slate.accumulators) }]),
    { kind: 'combos', postedAt: text(combos.builtAt), accumulators: built(combos.tickets) },
    ...batches.map((b) => ({ kind: /** @type {const} */ ('mixed'), batch: Number(b.batch), postedAt: text(b.builtAt), accumulators: built(b.tickets) })),
  ]
}

/** What makes a posted set the same one: its accumulators and their selections, not a kick-off moved since. @param {Posting} p */
const contentOf = (p) => fingerprint(JSON.stringify(p.accumulators.map((a) => [a.size, a.number, a.selections.map((s) => [s.sport, s.match, s.market, s.pick])])))

const ABOUT = 'Accumulators as BetPredict posted them. The SHA-256 of this file, byte for byte, is its fingerprint. "previous" is the fingerprint of the file recorded before it. Times are UTC, by BetPredict\'s clock. Predictions are opinions, not guarantees. 18+.'

/**
 * @param {string} date @param {Posting} p @param {{ n: number, version: number, previous: string | null, now: Date }} place
 * @returns {{ entry: PostedEntry, text: string }}
 */
export function postedFile(date, p, { n, version, previous, now }) {
  const kickOffs = p.accumulators.flatMap((a) => a.selections.map((s) => s.kickOff))
  const known = kickOffs.filter((k) => k != null).sort()
  const head = {
    date, kind: p.kind, ...(p.batch === undefined ? {} : { batch: p.batch }), version,
    postedAt: p.postedAt, recordedAt: now.toISOString(), firstKickOff: known[0] ?? null,
  }
  const body = `${JSON.stringify({ about: ABOUT, n, previous, ...head, accumulators: p.accumulators }, null, 1)}\n`
  return { text: body, entry: { n, ...head, unknownKickOffs: kickOffs.length - known.length, accumulators: p.accumulators.length, content: contentOf(p), hash: fingerprint(body), previous } }
}

/**
 * Records every set of `slate` that is new or differs from its latest version. Run after each save of the day,
 * so one that failed to be recorded is recorded by the next run, with that later time.
 * @param {PostedStore} store @param {PSlate} slate @param {{ now?: Date }} [opts]
 * @returns {Promise<PostedEntry[]>} what was added
 */
export async function recordPosted(store, slate, { now = new Date() } = {}) {
  /** @type {PostedEntry[]} */
  const added = []
  // Only this day's entries and the newest are needed, not the whole list.
  let log = await store.listPosted(slate.slateDate)
  for (const p of postings(slate)) {
    const content = contentOf(p)
    for (let attempt = 0; ; attempt++) {
      const last = log.findLast((e) => e.date === slate.slateDate && e.kind === p.kind && e.batch === p.batch)
      // An empty set is worth recording only when it withdraws one.
      if (last ? last.content === content : !p.accumulators.length) break
      const head = log.at(-1)
      const { entry, text: body } = postedFile(slate.slateDate, p, { n: (head?.n ?? 0) + 1, version: (last?.version ?? 0) + 1, previous: head?.hash ?? null, now })
      if (await store.appendPosted(entry, body)) {
        log = [...log, entry]
        added.push(entry)
        break
      }
      // Another run added one in between: look again.
      if (attempt === 2) throw new Error('the record of posted accumulators keeps changing')
      log = await store.listPosted(slate.slateDate)
    }
  }
  return added
}
