// The shape every reader of a stored slate relies on (Phase 2, data integrity). A slate read back
// from Redis was typed as whatever JSON.parse returned: a truncated or hand-edited value reached
// normalizeSlate, settlement and the API as is, and a sport without a `matches` list threw in all
// of them. The store checks each slate against this on save (a bad one is refused) and on read
// (a bad one is logged and treated as missing, like an expired day).
//
// Only what readers depend on is checked: the date, the list of sports and their matches (id and
// teams), and that the ticket lists are lists. Everything else a slate carries passes through untouched.

/**
 * A stored slate as far as storedSlateProblems checks it; everything else it carries is
 * kept, unchecked.
 * @typedef {{ id: string, home: string, away: string, tips?: unknown[], [k: string]: unknown }} StoredMatch
 * @typedef {{ key: string, matches: StoredMatch[], [k: string]: unknown }} StoredSport
 * @typedef {{ slateDate: string, sports: StoredSport[], accumulators?: unknown[],
 *   mixed?: { batches?: unknown[], [k: string]: unknown } | null, [k: string]: unknown }} StoredSlate
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/
/** Problems listed at most: enough to find the fault, not a dump of every match. */
export const MAX_PROBLEMS = 5

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isRec = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)
/** @param {unknown} v */
const isText = (v) => typeof v === 'string' && v.trim() !== ''

/**
 * What makes `value` unusable as the stored slate for `date`; [] when it has the shape every
 * reader relies on. At most MAX_PROBLEMS, then one line saying how many more.
 * @param {unknown} value
 * @param {string | null} [date] the date it is stored under; checked against its `slateDate`
 * @returns {string[]}
 */
export function storedSlateProblems(value, date = null) {
  if (!isRec(value)) return [`not an object (${value === null ? 'null' : Array.isArray(value) ? 'an array' : typeof value})`]
  /** @type {string[]} */
  const out = []
  const { slateDate, sports, accumulators, mixed } = value
  if (typeof slateDate !== 'string' || !DATE.test(slateDate)) out.push('slateDate is not a YYYY-MM-DD date')
  else if (date && slateDate !== date) out.push(`slateDate ${slateDate} is not the date it is stored under (${date})`)
  if (!Array.isArray(sports)) out.push('sports is not a list')
  for (const [i, sport] of (Array.isArray(sports) ? sports : []).entries()) {
    if (!isRec(sport)) { out.push(`sports[${i}] is not an object`); continue }
    const name = isText(sport.key) ? String(sport.key) : `sports[${i}]`
    if (!isText(sport.key)) out.push(`sports[${i}] has no key`)
    if (!Array.isArray(sport.matches)) { out.push(`${name}: matches is not a list`); continue }
    for (const [j, m] of sport.matches.entries()) {
      if (!isRec(m)) { out.push(`${name} match ${j} is not an object`); continue }
      const missing = ['id', 'home', 'away'].filter((k) => !isText(m[k]))
      if (missing.length) out.push(`${name} match ${isText(m.id) ? m.id : j}: no ${missing.join(', ')}`)
      if (m.tips !== undefined && !Array.isArray(m.tips)) out.push(`${name} match ${isText(m.id) ? m.id : j}: tips is not a list`)
    }
  }
  if (accumulators !== undefined && !Array.isArray(accumulators)) out.push('accumulators is not a list')
  if (mixed !== undefined && mixed !== null && !isRec(mixed)) out.push('mixed is not an object')
  else if (isRec(mixed) && mixed.batches !== undefined && !Array.isArray(mixed.batches)) out.push('mixed.batches is not a list')
  return out.length > MAX_PROBLEMS ? [...out.slice(0, MAX_PROBLEMS), `and ${out.length - MAX_PROBLEMS} more`] : out
}

/**
 * `value` as a stored slate when it has the shape readers rely on, or the problems.
 * @param {unknown} value
 * @param {string | null} [date]
 * @returns {{ ok: true, slate: StoredSlate } | { ok: false, problems: string[] }}
 */
export function checkStoredSlate(value, date = null) {
  const problems = storedSlateProblems(value, date)
  // storedSlateProblems checked every field StoredSlate requires.
  return problems.length ? { ok: false, problems } : { ok: true, slate: /** @type {StoredSlate} */ (value) }
}
