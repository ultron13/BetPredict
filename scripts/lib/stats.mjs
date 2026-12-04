// Aggregate accuracy statistics over a set of daily slates.
//
// Two levels, never mixed:
//  - match level  (`overall`, `bySource`, `bySport`, `byMarket`, `daily`): one graded
//    headline tip per match — what the card shows.
//  - prediction level (`predictions.*`): every individual tip graded against the score,
//    de-duplicated per match/source/market/pick so repeated tips count once.
// Accuracy = won / (won + lost). Void grades and pending matches are excluded and
// reported separately so the sample size is always visible.
import { RETAIN_DAYS } from './store.mjs'
import { gradeAccumulator } from '../../shared/accumulators.mjs'

const blank = () => ({ won: 0, lost: 0, void: 0 })
const acc = (o) => (o.won + o.lost ? Math.round((o.won / (o.won + o.lost)) * 1000) / 10 : null)
export const withAcc = (o) => ({ ...o, settled: o.won + o.lost, accuracy: acc(o) })
const finalise = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, withAcc(v)]))
const GRADES = new Set(['won', 'lost', 'void'])

/** Per-date summary used by /api/dates and data/dates.json. */
export function summariseSlate(slate) {
  const ms = slate.sports.flatMap((s) => s.matches)
  const count = (st) => ms.filter((m) => m.result?.status === st).length
  const won = count('won')
  const lost = count('lost')
  const voided = count('void')
  return {
    date: slate.slateDate,
    total: ms.length,
    settled: won + lost,
    won,
    lost,
    void: voided,
    pending: ms.filter((m) => !m.result).length,
  }
}

/**
 * Accumulator record per size, graded from each slate's ledger. An accumulator is
 * won only when every non-void leg won; legs are also counted individually.
 */
export function accumulatorStats(slates) {
  const out = {}
  const seen = new Set()
  for (const slate of slates) {
    if (seen.has(slate.slateDate)) continue
    seen.add(slate.slateDate)
    for (const a of slate.accumulators || []) {
      if (a.status !== 'built') continue
      const row = (out[a.size] ??= { built: 0, ...blank(), pending: 0, legs: blank() })
      const g = gradeAccumulator(a, slate)
      row.built++
      if (g.status === 'pending') row.pending++
      else row[g.status]++
      row.legs.won += g.won
      row.legs.lost += g.lost
      row.legs.void += g.void
    }
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, { ...withAcc(v), legs: withAcc(v.legs) }]))
}

export function computeStats(slates, now = new Date()) {
  const overall = blank()
  const bySource = {}
  const bySport = {}
  const byMarket = {}
  const pred = { overall: blank(), bySource: {}, byMarket: {}, bySport: {} }
  const daily = []
  const seenMatches = new Set()
  let pending = 0
  let totalMatches = 0

  for (const slate of slates) {
    const day = { date: slate.slateDate, ...blank(), pending: 0 }
    for (const sport of slate.sports) {
      bySport[sport.key] ??= blank()
      for (const m of sport.matches) {
        const mk = `${slate.slateDate}|${sport.key}|${m.id}`
        if (seenMatches.has(mk)) continue
        seenMatches.add(mk)
        totalMatches++
        if (!m.result) { pending++; day.pending++; continue }
        const st = m.result.status
        if (!GRADES.has(st)) continue
        overall[st]++
        day[st]++
        bySport[sport.key][st]++
        const src = m.result.tip?.source ?? 'unknown'
        ;(bySource[src] ??= blank())[st]++
        const market = m.result.tip?.market ?? 'Unknown'
        ;(byMarket[market] ??= blank())[st]++

        const grades = m.result.tipResults
        if (!Array.isArray(grades)) continue
        const seenTips = new Set()
        m.tips.forEach((t, i) => {
          const g = grades[i]
          if (!GRADES.has(g)) return
          const tk = `${t.source}|${t.market}|${t.pick}`.toLowerCase()
          if (seenTips.has(tk)) return
          seenTips.add(tk)
          pred.overall[g]++
          ;(pred.bySource[t.source] ??= blank())[g]++
          ;(pred.byMarket[t.market] ??= blank())[g]++
          ;(pred.bySport[sport.key] ??= blank())[g]++
        })
      }
    }
    daily.push(withAcc(day))
  }

  return {
    updatedAt: now.toISOString(),
    windowDays: RETAIN_DAYS,
    totalMatches,
    pending,
    overall: withAcc(overall),
    bySource: finalise(bySource),
    bySport: finalise(bySport),
    byMarket: finalise(byMarket),
    predictions: {
      overall: withAcc(pred.overall),
      bySource: finalise(pred.bySource),
      byMarket: finalise(pred.byMarket),
      bySport: finalise(pred.bySport),
    },
    daily: daily.sort((a, b) => a.date.localeCompare(b.date)),
    accumulators: accumulatorStats(slates),
  }
}
