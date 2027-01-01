// Comparing 2–3 accumulators (backlog B5).
//
// Each accumulator is summarised as in the builder. Accumulators that share a match are
// not independent: one result can decide both. For a pair A, B the event "both win" is
// "every leg in the union of their legs wins", so
//
//   P(A ∧ B) = chance of the union slip      (the same model as the builder: independent
//                                              across matches, joint within a match),
//   P(A ∨ B) = P(A) + P(B) − P(A ∧ B)        (at least one wins),
//   φ        = (P(A ∧ B) − P(A)P(B)) / √(P(A)(1−P(A))P(B)(1−P(B)))
//
// φ is the correlation of the two win indicators: 0 for independent accumulators,
// positive when they tend to win together (shared selections), negative when one winning
// makes the other less likely (contradicting selections give P(A ∧ B) = 0). Nothing is
// computed that the inputs cannot support: a missing chance stays null.
import { slipSummary, matchKey, selectionKey } from './slip.mjs'
import { toCents, fromCents } from './money.mjs'

export const MAX_COMPARE = 3

/**
 * @typedef {import('./slip.mjs').SlipLeg} SlipLeg
 * @typedef {{ name?: string, legs?: SlipLeg[], stake?: number | null }} NamedSlip
 * @typedef {{ key?: string, market?: string | null, pick?: unknown }} Pick
 */

/** @param {number} x */
const r4 = (x) => Math.round(x * 1e4) / 1e4
/** @param {SlipLeg[]} legs */
const clash = (legs) => legs.length > 1 && slipSummary({ legs }).warnings.some((w) => w.code === 'contradiction')
/** @param {NamedSlip} slip @param {string} key */
const legsIn = (slip, key) => (slip.legs || []).filter((l) => matchKey(l) === key)

/**
 * Do accumulators a and b back results on match `key` that cannot both happen? A
 * contradiction inside one accumulator is that accumulator's own problem, not the pair's.
 * @param {NamedSlip[]} slips @param {number} a @param {number} b @param {string} key
 */
function pairClash(slips, a, b, key) {
  const la = legsIn(slips[a], key)
  const lb = legsIn(slips[b], key)
  return la.length > 0 && lb.length > 0 && !clash(la) && !clash(lb) && clash(unionLegs([{ legs: la }, { legs: lb }]))
}

/**
 * Union of legs, a selection that appears in several accumulators counted once.
 * @param {NamedSlip[]} slips
 * @returns {SlipLeg[]}
 */
export function unionLegs(slips) {
  /** @type {Map<unknown, SlipLeg>} */
  const byKey = new Map()
  for (const s of slips) for (const l of s.legs || []) if (!byKey.has(l.key)) byKey.set(l.key, l)
  return [...byKey.values()]
}

/**
 * Statistics for a pair of accumulators with chances pa, pb and joint chance pab.
 * @param {number | null} pa @param {number | null} pb @param {number | null} pab
 */
export function pairStats(pa, pb, pab) {
  if (pa == null || pb == null || pab == null || ![pa, pb, pab].every(Number.isFinite)) return { joint: pab != null && Number.isFinite(pab) ? r4(pab) : null, independent: null, atLeastOne: null, phi: null, lift: null }
  const independent = pa * pb
  const sd = Math.sqrt(pa * (1 - pa) * pb * (1 - pb))
  return {
    joint: r4(pab),
    independent: r4(independent),
    atLeastOne: r4(pa + pb - pab),
    // φ is undefined when either accumulator is certain to win or to lose.
    phi: sd > 0 ? r4((pab - independent) / sd) : null,
    lift: independent > 0 ? r4(pab / independent) : null,
  }
}

/**
 * Compare accumulators: `slips` is [{ name, legs, stake? }] (2–3). Returns
 *   items:   per accumulator, its builder summary
 *   shared:  each match in more than one accumulator, with every accumulator's picks on it
 *   pairs:   for each pair, shared matches / selections and the pair statistics above
 *   all:     for three, the chance that all three win
 *   warnings: [{ code: 'shared_match' | 'contradiction', text }]
 * @param {NamedSlip[]} slips
 */
export function compareSlips(slips) {
  if (!Array.isArray(slips) || slips.length < 2 || slips.length > MAX_COMPARE) throw new RangeError(`compare 2 to ${MAX_COMPARE} accumulators`)
  const items = slips.map((s, i) => ({ index: i, name: s.name || `Accumulator ${i + 1}`, summary: slipSummary(s) }))

  /** @type {Map<string, { key: string, date?: string | null, sport?: string | null, home?: string | null, away?: string | null, picks: Map<number, Pick[]> }>} */
  const byMatch = new Map()
  slips.forEach((s, i) => {
    for (const l of s.legs || []) {
      const k = matchKey(l)
      const e = byMatch.get(k) || { key: k, date: l.date, sport: l.sport, home: l.home, away: l.away, picks: new Map() }
      e.picks.set(i, [...(e.picks.get(i) || []), { key: l.key, market: l.market, pick: l.pick }])
      byMatch.set(k, e)
    }
  })
  const shared = [...byMatch.values()].filter((e) => e.picks.size > 1).map((e) => {
    const sets = [...e.picks.values()].map((ps) => ps.map((p) => p.key).sort().join('\n'))
    const idx = [...e.picks.keys()]
    return {
      key: e.key, date: e.date, sport: e.sport, home: e.home, away: e.away,
      in: [...e.picks.entries()].map(([i, ps]) => ({ index: i, picks: ps })),
      sameSelections: sets.every((x) => x === sets[0]),
      contradiction: idx.some((a, i) => idx.slice(i + 1).some((b) => pairClash(slips, a, b, e.key))),
    }
  })

  /** @type {Array<{ a: number, b: number, sharedMatches: number, sharedLegs: number, contradiction: boolean } & ReturnType<typeof pairStats>>} */
  const pairs = []
  for (let a = 0; a < slips.length; a++) {
    for (let b = a + 1; b < slips.length; b++) {
      const both = shared.filter((m) => m.in.some((x) => x.index === a) && m.in.some((x) => x.index === b))
      const keysA = new Set((slips[a].legs || []).map((l) => l.key))
      const sharedLegs = (slips[b].legs || []).filter((l) => keysA.has(l.key)).length
      const pab = slipSummary({ legs: unionLegs([slips[a], slips[b]]) }).chance
      pairs.push({
        a, b, sharedMatches: both.length, sharedLegs,
        contradiction: both.some((m) => pairClash(slips, a, b, m.key)),
        ...pairStats(items[a].summary.chance, items[b].summary.chance, pab),
      })
    }
  }
  const all = slips.length === 3 ? slipSummary({ legs: unionLegs(slips) }).chance : null

  /** @type {Array<{ code: string, text: string }>} */
  const warnings = []
  if (shared.length) {
    const n = shared.length
    warnings.push({
      code: 'shared_match',
      text: `${n} match${n > 1 ? 'es appear' : ' appears'} in more than one accumulator. These accumulators are not independent: one result can decide several of them, so do not treat them as separate chances.`,
    })
  }
  for (const p of pairs.filter((x) => x.contradiction)) {
    warnings.push({ code: 'contradiction', text: `${items[p.a].name} and ${items[p.b].name} back results that cannot both happen, so at most one of them can win.` })
  }
  return { items, shared, pairs, all: all == null ? null : r4(all), warnings }
}

/**
 * The matches still to be decided that more than one open bet depends on, most bets first, then the earliest
 * (iteration 196). `stakes`: what was staked on those bets, per currency, as a stake is on the whole bet and not
 * on one match; `noStake`: bets without one; `clash`: two of them back results that cannot both happen.
 * @template {{ id?: string, name?: string, status: string, stake?: number | null, currency?: string | null, legs: SlipLeg[], grades: string[] }} B
 * @param {B[]} bets tracked bets, graded
 * @param {{ since?: string }} [opts] `since`: matches of days before it are left out, as some never get a result
 */
export function openMatches(bets, { since = '' } = {}) {
  const open = bets.filter((b) => b.status === 'pending')
  /** @type {Map<string, Map<B, SlipLeg[]>>} */
  const byMatch = new Map()
  for (const b of open) {
    b.legs.forEach((l, i) => {
      if ((b.grades[i] !== 'pending' && b.grades[i] !== 'postponed') || String(l.date ?? '') < since) return
      const on = byMatch.get(matchKey(l)) ?? new Map()
      byMatch.set(matchKey(l), on.set(b, [...(on.get(b) ?? []), l]))
    })
  }
  const matches = [...byMatch].filter(([, on]) => on.size > 1).map(([key, on]) => {
    /** @type {Map<string, number>} */
    const cents = new Map()
    /** @type {Map<string, { market: string, pick: string, bets: string[] }>} */
    const picks = new Map()
    /** Each different set of selections once: many bets can hold the same. @type {Map<string, NamedSlip>} */
    const sets = new Map()
    let noStake = 0
    for (const [b, legs] of on) {
      if (b.stake) cents.set(b.currency ?? '', (cents.get(b.currency ?? '') ?? 0) + toCents(b.stake))
      else noStake++
      for (const l of legs) {
        const id = `${l.market}|${l.pick}`
        const p = picks.get(id) ?? { market: String(l.market ?? ''), pick: String(l.pick ?? ''), bets: [] }
        p.bets.push(b.name || 'Unnamed bet')
        picks.set(id, p)
      }
      sets.set(legs.map((l) => `${l.market}|${l.pick}`).sort().join('\n'), { legs: legs.map((l) => ({ ...l, key: selectionKey(l) })) })
    }
    const slips = [...sets.values()]
    const [{ home, away, date }] = [...on.values()][0]
    return {
      key, home, away, date, bets: on.size, noStake,
      stakes: [...cents].map(([currency, c]) => ({ currency, amount: fromCents(c) })),
      picks: [...picks.values()].sort((a, b) => b.bets.length - a.bets.length),
      clash: slips.some((_, a) => slips.some((_s, b) => b > a && pairClash(slips, a, b, key))),
    }
  })
  return { open: open.length, matches: matches.sort((a, b) => b.bets - a.bets || String(a.date).localeCompare(String(b.date))) }
}
