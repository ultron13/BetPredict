// Ticket legs repeat their match's details (teams, kick-off, preview link) in every ticket and
// every mixed batch: on 2026-12-14, 134 matches made a 1.63 MB slate, 1.19 MB of it six mixed
// batches. /api/slate?legs=packed sends each distinct set of details once, in `legMatches`, and
// each leg points at it with `m`; normalizeSlate() restores the legs. Lossless: the details are
// grouped by their exact values, so a posted batch whose kick-off later moved keeps its own.

export const LEG_MATCH_FIELDS = ['sport', 'home', 'away', 'kickoff', 'kickoffUtc', 'link']

/** @typedef {Record<string, unknown>} Rec */

/** @param {unknown} v @returns {v is Rec} */
const isRec = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * A copy of the slate with `fn` applied to every leg of its tickets and mixed batches.
 * @param {Rec} slate
 * @param {(leg: unknown) => unknown} fn
 * @returns {Rec}
 */
function mapLegs(slate, fn) {
  /** @param {unknown} tickets */
  const mapTickets = (tickets) => (Array.isArray(tickets) ? tickets.map((t) => (isRec(t) && Array.isArray(t.legs) ? { ...t, legs: t.legs.map(fn) } : t)) : tickets)
  const out = { ...slate }
  if (Array.isArray(slate.accumulators)) out.accumulators = mapTickets(slate.accumulators)
  const mixed = slate.mixed
  if (isRec(mixed) && Array.isArray(mixed.batches)) {
    out.mixed = { ...mixed, batches: mixed.batches.map((b) => (isRec(b) ? { ...b, tickets: mapTickets(b.tickets) } : b)) }
  }
  return out
}

/**
 * The slate with each leg's match details moved to `legMatches` (indexed by the leg's `m`).
 * Generic over the caller's slate type: the result has the same shape plus `legMatches`.
 * @template T
 * @param {T} slate
 * @returns {T}
 */
export function packLegs(slate) {
  if (!isRec(slate)) return slate
  /** @type {Rec[]} */
  const table = []
  /** @type {Map<string, number>} */
  const index = new Map()
  const out = mapLegs(slate, (leg) => {
    if (!isRec(leg) || 'm' in leg) return leg
    /** @type {Rec} */
    const details = {}
    /** @type {Rec} */
    const rest = {}
    for (const [k, v] of Object.entries(leg)) (LEG_MATCH_FIELDS.includes(k) ? details : rest)[k] = v
    const key = JSON.stringify(LEG_MATCH_FIELDS.map((f) => (f in details ? [details[f]] : 0)))
    if (!index.has(key)) { index.set(key, table.length); table.push(details) }
    return { ...rest, m: index.get(key) }
  })
  return table.length ? /** @type {T} */ (/** @type {unknown} */ ({ ...out, legMatches: table })) : slate
}

/**
 * Undo packLegs(); a slate without `legMatches` is returned unchanged.
 * @template T
 * @param {T} slate
 * @returns {T}
 */
export function unpackLegs(slate) {
  if (!isRec(slate) || !Array.isArray(slate.legMatches)) return slate
  /** @type {unknown[]} */
  const table = slate.legMatches
  const { legMatches: _, ...rest } = slate
  return /** @type {T} */ (/** @type {unknown} */ (mapLegs(rest, (leg) => {
    if (!isRec(leg) || !Number.isInteger(leg.m)) return leg
    const entry = table[/** @type {number} */ (leg.m)]
    if (!isRec(entry)) return leg
    const { m: _m, ...own } = leg
    return { ...entry, ...own }
  })))
}
