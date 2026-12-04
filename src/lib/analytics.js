// Derivations over the stats payload. Sample sizes always travel with percentages.

/** Rolling hit rate over `window` days, from per-day won/lost counts (oldest first). */
export function rollingAccuracy(daily = [], window = 7) {
  return daily.map((d, i) => {
    const span = daily.slice(Math.max(0, i - window + 1), i + 1)
    const won = span.reduce((a, x) => a + (x.won || 0), 0)
    const lost = span.reduce((a, x) => a + (x.lost || 0), 0)
    return { date: d.date, won, lost, settled: won + lost, accuracy: won + lost ? Math.round((won / (won + lost)) * 1000) / 10 : null }
  })
}

/** Turn a { key: {won,lost,void,settled,accuracy} } map into sorted rows. */
export function toRows(obj = {}, labelOf = (k) => k) {
  return Object.entries(obj)
    .map(([key, v]) => ({ key, label: labelOf(key), ...v }))
    .sort((a, b) => (b.settled || 0) - (a.settled || 0) || String(a.label).localeCompare(String(b.label)))
}

/** Rows below this many settled picks are flagged as a small sample. */
export const SMALL_SAMPLE = 20

/** Most recently settled matches across the given enriched matches. */
export function recentlySettled(matches, limit = 8) {
  return matches
    .filter((m) => m.result?.settledAt)
    .sort((a, b) => b.result.settledAt.localeCompare(a.result.settledAt))
    .slice(0, limit)
}
