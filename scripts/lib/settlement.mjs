// Pure helpers for grading predictions against final scores.

// Headline tip = what the card shows and what we mark won/lost.
// Mirrors the frontend: prefer a real source over the model, then highest confidence.
export const pickHeadline = (tips) =>
  [...tips].sort(
    (a, b) => (a.source === 'model') - (b.source === 'model') || b.confidence - a.confidence,
  )[0]

const has = (text, name) => text.includes(name.toLowerCase())

// Grade a single tip given the final score. Returns 'won' | 'lost' | 'void'
// ('void' = market we can't settle from a scoreline, e.g. anytime scorer/handicap).
export function settleTip(tip, hg, ag, home, away) {
  if (hg == null || ag == null) return 'void'
  const m = tip.market.toLowerCase()
  const p = tip.pick.toLowerCase()
  const total = hg + ag
  const homeWin = hg > ag
  const awayWin = ag > hg
  const draw = hg === ag

  if (/result|moneyline|winner/.test(m)) {
    if (p.includes('draw')) return draw ? 'won' : 'lost'
    if (has(p, home)) return homeWin ? 'won' : 'lost'
    if (has(p, away)) return awayWin ? 'won' : 'lost'
    return 'void'
  }
  if (/correct score/.test(m)) {
    const mm = p.match(/(\d+)\D+(\d+)/)
    if (!mm) return 'void'
    return +mm[1] === hg && +mm[2] === ag ? 'won' : 'lost'
  }
  if (/total|goals|points|over\/under/.test(m)) {
    const mm = p.match(/(\d+(?:\.\d+)?)/)
    if (!mm) return 'void'
    const line = +mm[1]
    if (p.includes('over')) return total > line ? 'won' : 'lost'
    if (p.includes('under')) return total < line ? 'won' : 'lost'
    return 'void'
  }
  if (/both teams/.test(m)) {
    const yes = hg > 0 && ag > 0
    if (p.includes('yes')) return yes ? 'won' : 'lost'
    if (p.includes('no')) return !yes ? 'won' : 'lost'
    return 'void'
  }
  return 'void'
}
