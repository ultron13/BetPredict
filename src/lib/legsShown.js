// Only the Accumulators page needs this: kept out of the main chunk, which every page loads.
import { legMatch } from './matches.js'

/**
 * A ticket's legs as shown: each under its match's current names (live 2026-12-15: a mixed
 * ticket posted before two listings of Inter Milan Women v Arsenal Women were joined showed one
 * leg as "Inter Milan v Arsenal", the men's names), and how many matches carry more than one leg.
 * @template {{ date?: string | null, sport?: string | null, matchId?: string | null, home?: string | null, away?: string | null }} L
 * @template {{ id: string, home?: string | null, away?: string | null, formerIds?: string[] }} M
 * @param {L[]} legs
 * @param {Iterable<{ slateDate: string, sports?: Array<{ key: string, matches?: M[] }> } | null | undefined>} slates
 */
export function legsAsShown(legs, slates) {
  const list = [...slates]
  const found = legs.map((l) => legMatch(l, list))
  /** @type {Map<M, number>} */
  const count = new Map()
  for (const m of found) if (m) count.set(m, (count.get(m) ?? 0) + 1)
  return {
    legs: legs.map((l, i) => {
      const m = found[i]
      return m ? { ...l, home: m.home, away: m.away } : l
    }),
    repeats: [...count.values()].filter((n) => n > 1).length,
  }
}
