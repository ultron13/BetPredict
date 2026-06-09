// Aggregate accuracy statistics over a set of daily slates.
import { RETAIN_DAYS } from './store.mjs'

const blank = () => ({ won: 0, lost: 0, void: 0 })
const acc = (o) => (o.won + o.lost ? Math.round((o.won / (o.won + o.lost)) * 100) : null)
const withAcc = (o) => ({ ...o, settled: o.won + o.lost, accuracy: acc(o) })

export function computeStats(slates) {
  const overall = blank()
  const bySource = {}
  const bySport = {}
  let pending = 0
  let totalMatches = 0

  for (const slate of slates) {
    for (const sport of slate.sports) {
      bySport[sport.key] ??= blank()
      for (const m of sport.matches) {
        totalMatches++
        if (!m.result) { pending++; continue }
        const st = m.result.status
        if (st === 'won' || st === 'lost' || st === 'void') {
          overall[st]++
          bySport[sport.key][st]++
          const src = m.result.tip.source
          bySource[src] ??= blank()
          bySource[src][st]++
        }
      }
    }
  }

  return {
    updatedAt: new Date().toISOString(),
    windowDays: RETAIN_DAYS,
    totalMatches,
    pending,
    overall: withAcc(overall),
    bySource: Object.fromEntries(Object.entries(bySource).map(([k, v]) => [k, withAcc(v)])),
    bySport: Object.fromEntries(Object.entries(bySport).map(([k, v]) => [k, withAcc(v)])),
  }
}
