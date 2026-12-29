// When the day's BetPredict tickets were posted (I-11). The API builds them at local midnight
// every day (server/auto-update.mjs, DAILY_BUILD_TIME) and freezes them for that date; this
// line is how the app "posts" them: how many, when, and when the next ones come.
import { fmtDateTime, fmtKickoff, slateToday } from '../lib/format.js'
import { slateZone, zonedToUtc } from '../../shared/dates.mjs'

/**
 * "midnight", in the slates' zone; to a viewer elsewhere also in their clock. In Tokyo the line
 * read "60 tickets posted 14 Dec, 07:06. New tickets are posted every day at midnight." (live
 * 2026-12-14): midnight in Johannesburg is 07:00 there.
 */
export function midnightText(timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone, zone = slateZone(), today = slateToday()) {
  const at = zonedToUtc(today, '00:00', zone)
  const local = at && timeZone ? fmtKickoff({ kickoffUtc: at }, timeZone) : null
  if (!local || local === '00:00') return 'midnight'
  return `midnight ${(zone.split('/').pop() ?? zone).replace(/_/g, ' ')} time (${local} your time)`
}
const schedule = () => `New accumulators are posted every day at ${midnightText()}.`
// Why the day's published tickets were rebuilt (accumulatorsMeta.rebuilt.reason).
/** @type {Record<string, string>} */
const REBUILT_REASON = {
  excluded: 'an accumulator held a match we took off the site',
  invalid: 'an accumulator held a match no longer listed, or one match twice',
}

/**
 * The slate fields read here. `accumulatorsMeta` is checked field by field: `rebuilt` is an object
 * from the fetch and `true` from `npm run rebuild-accas`.
 * @typedef {{ accumulators?: Array<{ status?: unknown }>, accumulatorsMeta?: Record<string, unknown> | null } | null | undefined} PostedSlate
 */
const str = (/** @type {unknown} */ v) => (typeof v === 'string' ? v : null)

/** @param {PostedSlate} slate */
export function postedTickets(slate) {
  const built = (slate?.accumulators || []).filter((a) => a.status === 'built')
  return { count: built.length, at: str(slate?.accumulatorsMeta?.builtAt) }
}

// Each sentence is one <span>: .dash-line is a flex row, where bare text nodes become separate
// items and the closing "." wrapped onto a line of its own (2026-12-12).
/** @param {{ slate: PostedSlate, className?: string }} props */
export default function TicketsPosted({ slate, className = 'dash-line' }) {
  const { count, at } = postedTickets(slate)
  // Tomorrow's tickets, built a day ahead from the previews (I-20): rebuilt until midnight.
  if (count && slate?.accumulatorsMeta?.provisional) {
    return (
      <p className={className}><span>
        {count} provisional accumulator{count === 1 ? '' : 's'} from tomorrow's previews
        {at ? <>, built <time dateTime={at}>{fmtDateTime(at)}</time></> : ''}. They change as new previews arrive. The final accumulators are posted at {midnightText()}.
      </span></p>
    )
  }
  if (!count) return <p className={className}><span>No accumulators posted for this date. {schedule()}</span></p>
  const r = slate?.accumulatorsMeta?.rebuilt
  const rebuilt = r && typeof r === 'object' ? { reason: str(/** @type {Record<string, unknown>} */ (r).reason), previousBuiltAt: str(/** @type {Record<string, unknown>} */ (r).previousBuiltAt) } : null
  return (
    <p className={className}><span>
      {count} accumulator{count === 1 ? '' : 's'} posted{' '}
      {at ? <time dateTime={at}>{fmtDateTime(at)}</time> : 'with the daily update'}.{' '}
      {rebuilt?.previousBuiltAt && (
        <>Rebuilt then: {(rebuilt.reason && REBUILT_REASON[rebuilt.reason]) || 'a published accumulator was found to be wrong'} (first posted <time dateTime={rebuilt.previousBuiltAt}>{fmtDateTime(rebuilt.previousBuiltAt)}</time>).{' '}</>
      )}
      {schedule()}
    </span></p>
  )
}
