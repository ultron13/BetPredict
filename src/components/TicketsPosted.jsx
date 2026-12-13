// When the day's BetPredict tickets were posted (I-11). The API builds them at local midnight
// every day (server/auto-update.mjs, DAILY_BUILD_TIME) and freezes them for that date; this
// line is how the app "posts" them: how many, when, and when the next ones come.
import { fmtDateTime } from '../lib/format.js'

const SCHEDULE = 'New tickets are posted every day at midnight.'
// Why the day's published tickets were rebuilt (accumulatorsMeta.rebuilt.reason).
const REBUILT_REASON = {
  excluded: 'a ticket held a match taken off the slate by hand',
  invalid: 'a ticket held a match no longer on the slate, or one match twice',
}

export function postedTickets(slate) {
  const built = (slate?.accumulators || []).filter((a) => a.status === 'built')
  return { count: built.length, at: slate?.accumulatorsMeta?.builtAt ?? null }
}

// Each sentence is one <span>: .dash-line is a flex row, where bare text nodes become separate
// items and the closing "." wrapped onto a line of its own (2026-12-12).
export default function TicketsPosted({ slate, className = 'dash-line' }) {
  const { count, at } = postedTickets(slate)
  // Tomorrow's tickets, built a day ahead from the previews (I-20): rebuilt until midnight.
  if (count && slate?.accumulatorsMeta?.provisional) {
    return (
      <p className={className}><span>
        {count} provisional ticket{count === 1 ? '' : 's'} from tomorrow's previews
        {at ? <>, built <time dateTime={at}>{fmtDateTime(at)}</time></> : ''}. They change as new previews arrive. The final tickets are posted at midnight.
      </span></p>
    )
  }
  if (!count) return <p className={className}><span>No tickets posted for this date. {SCHEDULE}</span></p>
  const rebuilt = slate?.accumulatorsMeta?.rebuilt
  return (
    <p className={className}><span>
      {count} ticket{count === 1 ? '' : 's'} posted{' '}
      {at ? <time dateTime={at}>{fmtDateTime(at)}</time> : 'with the daily update'}.{' '}
      {rebuilt?.previousBuiltAt && (
        <>Rebuilt then: {REBUILT_REASON[rebuilt.reason] ?? 'a published ticket was found to be wrong'} (first posted <time dateTime={rebuilt.previousBuiltAt}>{fmtDateTime(rebuilt.previousBuiltAt)}</time>).{' '}</>
      )}
      {SCHEDULE}
    </span></p>
  )
}
