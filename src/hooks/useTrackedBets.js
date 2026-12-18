// The user's placed bets, graded: shared by the bet tracker, the dashboard and the settled
// banner. A module of its own so the tracker page can load on demand (I-09).
import { useEffect, useMemo } from 'react'
import { useSlipContext, useSlates } from './useSlip.js'
import { gradeWithStored, settleTracked, slipSummary } from '../../shared/slip.mjs'

/**
 * The user's placed bets, graded.
 * @param {import('../../scripts/lib/slate.mjs').SlSlate | null | undefined} slate the slate in view
 */
export function useTrackedBets(slate) {
  const { saved, recordResults } = useSlipContext()
  const placed = useMemo(() => saved.filter((s) => s.placedAt), [saved])
  const slates = useSlates(placed.flatMap((s) => s.legs.map((l) => l.date)), slate)
  const graded = useMemo(() => placed.map((s) => ({ s, ...gradeWithStored(s, slates) })), [placed, slates])
  // Store each leg's final result once known: the server keeps 31 days of slates, so
  // without this an older bet would drop back to pending and out of the totals.
  useEffect(() => {
    /** @type {Map<string, Record<string, string>>} */
    const updates = new Map()
    for (const g of graded) if (g.results) updates.set(g.s.id, g.results)
    if (updates.size) recordResults?.(updates)
  }, [graded, recordResults])
  return useMemo(() => graded.map(({ s, grades }) => {
    const settled = settleTracked(s, grades)
    return { ...s, ...settled, grades, summary: slipSummary(s), stake: s.stake }
  }).sort((a, b) => String(b.placedAt).localeCompare(String(a.placedAt))), [graded])
}
