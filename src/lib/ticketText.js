// Wording for a date without a built ticket, in the right tense: a slate of today or a day ahead
// is still taking predictions (live 2026-12-15, Thu 17 Dec: "Only 0 matches had a selection that
// qualifies", and "or this day is from before BetPredict made accumulators" on a day still to come).

const RULE = 'gradable, and either estimated at 50% or better or picked by an expert'

/** Why a size has no ticket: `qualifying` matches had a selection that qualifies. */
/** @param {unknown} qualifying @param {string} slateDate @param {string} today */
export function shortfallText(qualifying, slateDate, today) {
  const q = Number(qualifying) || 0
  const open = slateDate >= today
  if (q === 0) return `No match ${open ? 'has' : 'had'} a selection that qualifies (${RULE}) on this date${open ? ' yet' : ''}.`
  const verb = open ? (q === 1 ? 'has' : 'have') : 'had'
  return `Only ${q} ${q === 1 ? 'match' : 'matches'} ${verb} a selection that qualifies (${RULE}) on this date${open ? ' so far' : ''}.`
}

/** The Overview's empty accumulator panel: { title, body }. */
/** @param {string} slateDate @param {string} today */
export function noTicketText(slateDate, today) {
  if (slateDate > today) return { title: 'No accumulator for this date yet', body: 'They are built from the predictions in by midnight before it; none qualify yet.' }
  if (slateDate === today) return { title: 'No accumulator for this date', body: 'Not enough selections qualified at midnight to build one.' }
  return { title: 'No accumulator for this date', body: 'There were not enough qualifying selections, or this day is from before BetPredict made accumulators.' }
}

/**
 * A label or reason stored with a day's accumulators. Those stored before iteration 185 said "legs" and
 * "tickets"; they are shown for 31 days.
 * @param {unknown} text
 */
export const storedText = (text) => String(text ?? '').replace(/\blegs\b/g, 'selections').replace(/\btickets\b/g, 'accumulators')
