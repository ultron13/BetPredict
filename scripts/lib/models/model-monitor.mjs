// The live monitor of the published football model (M-30): per division, an e-process of
// model-vs-market Brier differences on settled matches (shared/models/evalue.mjs). Once it
// reaches 1/α = 20 the market has been shown, at level α = 5 %, to beat the model on live
// matches, and the gate (football-model.mjs) turns that division off until the next fit.
//
// Counted: settled football matches whose stored forecasts include both the model (with
// `modelInfo` for this division and this fit date) and the market, both made before kick-off
// (as far as the slate records it), with a final score. A new fit starts a new monitor.
import { brierLoss, eProcess, THRESHOLD } from '../../../shared/models/evalue.mjs'
import { outcomeIndex, isPreKickoff } from '../../../shared/forecasts.mjs'

/** Matches in the order they were played: kick-off, then slate date, then id. */
const order = (a, b) => String(a.kickoffUtc ?? a.slateDate).localeCompare(String(b.kickoffUtc ?? b.slateDate)) || String(a.id).localeCompare(String(b.id))

/**
 * { E0: { n, e, max, tripped, rejectedAt } } from stored slates, for the divisions of `model`.
 * A match listed on more than one slate counts once.
 */
export function monitorModel(slates, model, { threshold = THRESHOLD } = {}) {
  if (!model) return {}
  const rows = []
  const seen = new Set()
  for (const s of slates) {
    for (const sp of s?.sports ?? []) {
      if (sp.key !== 'football') continue
      for (const m of sp.matches ?? []) {
        const info = m.modelInfo
        const fc = m.forecasts
        const div = info && model.divisions[info.div]
        if (!div || info.fitDate !== div.fitDate) continue
        const mv = fc?.model?.probs
        const kv = fc?.market?.probs
        if (!Array.isArray(mv) || !Array.isArray(kv) || mv.length !== 3 || kv.length !== 3) continue
        const sc = String(m.result?.score ?? '').match(/^(\d+)-(\d+)$/)
        if (!sc) continue
        const start = fc.market.commenceAt ?? m.kickoffUtc
        if (isPreKickoff({ ...fc.model, commenceAt: start }) === false || isPreKickoff({ ...fc.market, commenceAt: fc.market.commenceAt ?? m.kickoffUtc }) === false) continue
        const key = `${info.div}|${m.home}|${m.away}|${m.kickoffUtc ?? s.slateDate}`
        if (seen.has(key)) continue
        seen.add(key)
        const o = outcomeIndex(+sc[1], +sc[2], true)
        rows.push({ div: info.div, id: m.id, slateDate: s.slateDate, kickoffUtc: m.kickoffUtc, d: brierLoss(mv, o) - brierLoss(kv, o) })
      }
    }
  }
  const out = {}
  for (const div of Object.keys(model.divisions)) {
    const diffs = rows.filter((r) => r.div === div).sort(order).map((r) => r.d)
    const p = eProcess(diffs, { threshold })
    out[div] = { n: p.n, e: p.e, max: p.max, tripped: p.rejected, rejectedAt: p.rejectedAt }
  }
  return out
}
