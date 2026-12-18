/**
 * Self-exclusion ("take a break", ENTERPRISE_PROGRESS.md Phase 4): a signed-in user chooses a
 * period, and until it ends the server refuses that account every prediction, statistic,
 * accumulator and assistant route (server/app.mjs). It is a commitment, so it can be made
 * longer but never shorter or ended early from the account; it ends by itself.
 *
 * No imports: shared by the server (enforcement) and the browser (the break screen and the
 * dialog), and kept in the strict type-check.
 */

const DAY = 24 * 60 * 60 * 1000

/** The periods offered, in order; `ms` is the length. */
export const EXCLUSION_PERIODS = /** @type {const} */ ([
  { id: '24h', label: '24 hours', ms: DAY },
  { id: '7d', label: '7 days', ms: 7 * DAY },
  { id: '30d', label: '30 days', ms: 30 * DAY },
  { id: '6m', label: '6 months', ms: 182 * DAY },
  { id: '1y', label: '1 year', ms: 365 * DAY },
])

/** @typedef {typeof EXCLUSION_PERIODS[number]['id']} ExclusionPeriod */

/** @param {unknown} id @returns {id is ExclusionPeriod} */
export const isExclusionPeriod = (id) => EXCLUSION_PERIODS.some((p) => p.id === id)

/**
 * When an exclusion chosen now for `period` ends, never earlier than one already running:
 * choosing a shorter period during a longer break keeps the longer one.
 * @param {ExclusionPeriod} period
 * @param {string | null | undefined} currentUntil the running exclusion's end (ISO), if any
 * @param {number} [now]
 * @returns {string} ISO instant
 */
export function exclusionEnd(period, currentUntil, now = Date.now()) {
  const p = EXCLUSION_PERIODS.find((x) => x.id === period)
  if (!p) throw new RangeError(`unknown self-exclusion period: ${period}`)
  const next = now + p.ms
  const cur = Date.parse(currentUntil ?? '')
  return new Date(Number.isFinite(cur) && cur > next ? cur : next).toISOString()
}

/**
 * The end of the account's running exclusion (ISO), or null when there is none or it is over.
 * @param {{ excludedUntil?: string | null } | null | undefined} user
 * @param {number} [now]
 * @returns {string | null}
 */
export function activeExclusion(user, now = Date.now()) {
  const until = user?.excludedUntil
  const t = Date.parse(until ?? '')
  return until && Number.isFinite(t) && t > now ? until : null
}
