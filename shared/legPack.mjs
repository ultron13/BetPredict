// Ticket legs repeat their match's details (teams, kick-off, preview link) in every ticket and
// every mixed batch: on 2026-12-14, 134 matches made a 1.63 MB slate, 1.19 MB of it six mixed
// batches. /api/slate?legs=packed sends each distinct set of details once, in `legMatches`, and
// each leg points at it with `m`; normalizeSlate() restores the legs. Lossless: the details are
// grouped by their exact values, so a posted batch whose kick-off later moved keeps its own.

export const LEG_MATCH_FIELDS = ['sport', 'home', 'away', 'kickoff', 'kickoffUtc', 'link']

function mapLegs(slate, fn) {
  const mapTickets = (tickets) => (Array.isArray(tickets) ? tickets.map((t) => (Array.isArray(t?.legs) ? { ...t, legs: t.legs.map(fn) } : t)) : tickets)
  const out = { ...slate }
  if (Array.isArray(slate.accumulators)) out.accumulators = mapTickets(slate.accumulators)
  if (Array.isArray(slate.mixed?.batches)) out.mixed = { ...slate.mixed, batches: slate.mixed.batches.map((b) => ({ ...b, tickets: mapTickets(b.tickets) })) }
  return out
}

/** The slate with each leg's match details moved to `legMatches` (indexed by the leg's `m`). */
export function packLegs(slate) {
  if (!slate) return slate
  const table = []
  const index = new Map()
  const out = mapLegs(slate, (leg) => {
    if (!leg || typeof leg !== 'object' || 'm' in leg) return leg
    const details = {}
    const rest = {}
    for (const [k, v] of Object.entries(leg)) (LEG_MATCH_FIELDS.includes(k) ? details : rest)[k] = v
    const key = JSON.stringify(LEG_MATCH_FIELDS.map((f) => (f in details ? [details[f]] : 0)))
    if (!index.has(key)) { index.set(key, table.length); table.push(details) }
    return { ...rest, m: index.get(key) }
  })
  return table.length ? { ...out, legMatches: table } : slate
}

/** Undo packLegs(); a slate without `legMatches` is returned unchanged. */
export function unpackLegs(slate) {
  if (!slate || !Array.isArray(slate.legMatches)) return slate
  const table = slate.legMatches
  const { legMatches: _, ...rest } = slate
  return mapLegs(rest, (leg) => {
    if (!leg || typeof leg !== 'object' || !Number.isInteger(leg.m) || !table[leg.m]) return leg
    const { m, ...own } = leg
    return { ...table[m], ...own }
  })
}
