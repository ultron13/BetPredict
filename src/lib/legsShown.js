// Only the Accumulators page needs this: kept out of the main chunk, which every page loads.
import { legMatch } from './matches.js'

/**
 * A ticket's legs as shown: each under its match's current names (live 2026-12-15: a mixed
 * ticket posted before two listings of Inter Milan Women v Arsenal Women were joined showed one
 * leg as "Inter Milan v Arsenal", the men's names), and how many matches carry more than one leg.
 */
export function legsAsShown(legs, slates) {
  const found = legs.map((l) => legMatch(l, slates))
  const count = new Map()
  for (const m of found) if (m) count.set(m, (count.get(m) ?? 0) + 1)
  return {
    legs: legs.map((l, i) => (found[i] ? { ...l, home: found[i].home, away: found[i].away } : l)),
    repeats: [...count.values()].filter((n) => n > 1).length,
  }
}
