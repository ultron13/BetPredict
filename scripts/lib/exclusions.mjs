// Matches taken off every slate by hand (config/excluded-matches.json): e.g. a game that has
// already been played but whose stale preview article a source still links as today's.
// The fetch and `rebuild-accas` both apply the list, so the hourly refresh cannot bring
// an excluded match back.
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

export const EXCLUDED_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'config', 'excluded-matches.json')

const key = (sport, id) => `${sport}|${id}`

/** The list as [{ id, sport, reason?, added? }]; [] when the file does not exist. A malformed entry is an error. */
export async function loadExcludedMatches(file = EXCLUDED_FILE) {
  let raw
  try {
    raw = await readFile(file, 'utf8')
  } catch (e) {
    if (e.code === 'ENOENT') return []
    throw e
  }
  const list = JSON.parse(raw).matches ?? []
  for (const m of list) {
    if (typeof m?.id !== 'string' || !m.id || typeof m.sport !== 'string' || !m.sport) {
      throw new Error(`${file}: every excluded match needs an "id" and a "sport" (got ${JSON.stringify(m)})`)
    }
  }
  return list
}

/**
 * Remove the listed matches from `slate`, in place: from their sport (dropping a sport left
 * empty), the sport counts, `totals` and `ingest.tipsBySource`. Accumulators are not changed;
 * `sizesHit` names the ticket sizes holding an excluded match, for the caller to rebuild.
 */
export function dropExcludedMatches(slate, list) {
  const out = { removed: [], sizesHit: [] }
  if (!list?.length) return out
  const banned = new Set(list.map((m) => key(m.sport, m.id)))
  const bySource = slate.ingest?.tipsBySource
  for (const sport of slate.sports || []) {
    sport.matches = sport.matches.filter((m) => {
      if (!banned.has(key(sport.key, m.id))) return true
      out.removed.push(key(sport.key, m.id))
      for (const t of m.tips || []) if (bySource?.[t.source]) bySource[t.source]--
      return false
    })
    if ('count' in sport) sport.count = sport.matches.length
  }
  if (!out.removed.length) return out
  slate.sports = slate.sports.filter((s) => s.matches.length)
  if (slate.totals) {
    slate.totals.sports = slate.sports.length
    slate.totals.matches = slate.sports.reduce((n, s) => n + s.matches.length, 0)
    slate.totals.tips = slate.sports.reduce((n, s) => n + s.matches.reduce((a, m) => a + (m.tips?.length || 0), 0), 0)
  }
  const gone = new Set(out.removed)
  const sizes = new Set((slate.accumulators || []).filter((a) => a.legs?.some((l) => gone.has(key(l.sport, l.matchId)))).map((a) => a.size))
  out.sizesHit = [...sizes].sort((a, b) => a - b)
  return out
}
