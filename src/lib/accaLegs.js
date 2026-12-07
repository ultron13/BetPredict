// A published accumulator's legs as builder selections. Its own module so the Accumulators
// page can load on demand while the dashboard still uses this (I-09).
import { findSelection, selectionKey } from '../../shared/slip.mjs'

/** The accumulator's legs as slip selections (with their slate prices). */
export function accaToSlipLegs(acca, slate) {
  return acca.legs.flatMap((l) => {
    const o = findSelection(slate, selectionKey({ ...l, date: slate.slateDate }))
    return o ? [o] : []
  })
}
