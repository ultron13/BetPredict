// A published accumulator's legs as builder selections. Its own module so the Accumulators
// page can load on demand while the dashboard still uses this (I-09).
import { selectionKey } from '../../shared/slip.mjs'
import { findSelection } from '../../shared/selections.mjs'

/**
 * The accumulator's legs as slip selections (with their slate prices). A mixed ticket's leg
 * on another day (I-21) is found in that day's slate from `others` (a Map date → slate).
 * @typedef {import('../../shared/slip.mjs').SlipSlate} SlipSlate
 * @param {{ legs: import('../../shared/accumulators.mjs').LegRef[] }} acca
 * @param {SlipSlate} slate
 * @param {Map<string | null | undefined, SlipSlate> | null} [others]
 */
export function accaToSlipLegs(acca, slate, others = null) {
  return acca.legs.flatMap((l) => {
    const day = l.date && l.date !== slate.slateDate ? others?.get(l.date) : slate
    if (!day) return []
    const o = findSelection(day, selectionKey({ ...l, date: day.slateDate }))
    return o ? [o] : []
  })
}
