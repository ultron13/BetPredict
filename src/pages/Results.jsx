/** @typedef {import('../lib/matches.js').ViewMatch} ViewMatch */
/** @typedef {import('../hooks/useAppData.js').Stats} Stats */
/** @typedef {import('../hooks/useAppData.js').DateList} DateList */
import { Panel, Figure, EmptyState, TableScroll, LoadingSkeleton } from '../components/ui.jsx'
import { DateNavigator } from '../components/filters.jsx'
import { DailyRecordChart } from '../components/charts.jsx'
import { ResultBadge, SourceBadge } from '../components/predictions.jsx'
import { slateKpis, SETTLED, countedMatches } from '../lib/matches.js'
import { fmtDateLong, fmtDateShort, fmtDateTime } from '../lib/format.js'
import { ciText, nText, ratePct, windowText } from '../lib/analytics.js'
import { sportMeta } from '../lib/catalog.js'
import '../components/cards.css'

/**
 * The Pending figure's note: what is not yet graded, and the postponed matches it leaves out.
 * @param {{ pending?: number | null, untipped?: number | null, postponed?: number | null }} k
 */
export function pendingNote(k) {
  // Nothing tipped (live 2026-12-15, Thu 17 Dec: "Pending 0 · No final score yet; 4 more have no tip").
  const tipped = k.pending == null ? null : k.pending - (k.untipped ?? 0)
  const u = k.untipped
  const parts = [!u ? 'No final score yet'
    : tipped === 0 ? `Nothing tipped; ${u} ${u === 1 ? 'match has' : 'matches have'} no tip to grade`
      : `No final score yet; ${u} more ${u === 1 ? 'has' : 'have'} no tip to grade`]
  if (k.postponed) parts.push(`${k.postponed} postponed ${k.postponed === 1 ? 'match is' : 'matches are'} not counted`)
  return parts.join('. ')
}

/**
 * The day panel's description. The daily record counts each fixture once, on its preferred
 * day (I-01), so a day's panel can show more matches than its bar (live 2026-12-13: the bar
 * read 101-115, the panel 104-115): say how many are counted on another day.
 */
/** @param {number | null | undefined} duplicates @param {boolean} [leftOut] */
export function dayMeta(duplicates, leftOut = false) {
  const base = "Match-level grading of each match's headline pick."
  if (!duplicates) return base
  const one = duplicates === 1
  const listed = `${base} ${duplicates} of this day's ${one ? 'matches is' : 'matches are'} also listed on another day and counted there in the record above`
  // With the copies named (`duplicateIds`), the figures leave them out and agree with the record
  // (live 2026-12-14: 11 Dec's figures read 58–44 under a bar of 39–29).
  return leftOut ? `${listed}; ${one ? 'it is' : 'they are'} left out of these figures and marked in the table.` : `${listed}.`
}

export { countedMatches } // kept here for callers of the page module

/**
 * `slate` null: still loading. The record and the days need no slate, so they are drawn first
 * (waiting for it cost 0.8 s of largest paint on a slow phone, 2026-12-24).
 * @param {{ matches?: ViewMatch[], slate: import('../lib/matches.js').ViewSlate | null, stats: Stats | null, dates: DateList,
 *   date?: string | null, setDate: (date: string) => void, origins?: Record<string, string> }} props
 */
export default function Results({ matches = [], slate, stats, dates, date, setDate, origins }) {
  // Daily series oldest → newest. stats.daily is preferred; the dates index is the fallback.
  const daily = stats?.daily?.length ? stats.daily : [...dates].reverse()

  return (
    <div className="page page--results">
      {/* The description stays the same while the statistics load; the span of graded days goes
          under the chart, which replaces the skeleton anyway (CLS 0.098 on a phone: the longer
          description pushed the page down when the statistics arrived, 2026-12-18). */}
      <Panel title="Settled record per day" meta={`Headline picks across the ${stats?.windowDays ?? 31}-day window. Pending and void matches are not counted as wins or losses.`}>
        {/* Still loading: the chart would say "No settled matches" for the first seconds (live 2026-12-15). */}
        {origins && !origins.stats && !daily.some((d) => d?.won + d?.lost > 0)
          ? <LoadingSkeleton rows={4} label="Loading the daily record" />
          : <DailyRecordChart daily={daily} />}
        {/* Always one line (hidden while loading), so the panel keeps its height either way. */}
        {stats?.settledDays != null
          ? <p className="note">{stats.settledDays < (stats.windowDays ?? 31) ? `Graded picks on ${windowText(stats)} so far.` : 'Graded picks on every day of the window.'}</p>
          : <p className="note is-placeholder" aria-hidden="true">Graded picks on 31 days so far.</p>}
      </Panel>

      <div className="toolbar"><DateNavigator dates={dates} value={date} onChange={setDate} /></div>

      {slate
        ? <DayPanel matches={matches} slate={slate} dates={dates} setDate={setDate} />
        : <LoadingSkeleton rows={6} label="Loading the day's results" />}
    </div>
  )
}

/** One day's figures and its settled matches. */
/** @param {{ matches: ViewMatch[], slate: import('../lib/matches.js').ViewSlate, dates: DateList, setDate: (date: string) => void }} props */
function DayPanel({ matches, slate, dates, setDate }) {
  const row = dates.find((d) => d.date === slate.slateDate)
  const counted = countedMatches(matches, row)
  const elsewhere = counted.length !== matches.length ? new Set(row?.duplicateIds) : null
  const k = slateKpis(counted)
  const settled = matches.filter((m) => SETTLED.has(m.status))
  // The newest earlier day with graded picks, offered when this day has none (live 2026-12-13:
  // Results opened on a morning slate with nothing settled while yesterday had 211).
  const lastSettled = settled.length ? null : dates.find((d) => d.date < slate.slateDate && d.won + d.lost > 0)

  return (
    <Panel title={fmtDateLong(slate.slateDate)} meta={dayMeta(row?.duplicates, Boolean(elsewhere))}>
      <dl className="figures figures--inline">
        <Figure label="Won" value={k.won} tone="won" />
        <Figure label="Lost" value={k.lost} tone="lost" />
        <Figure label="Void" value={k.void} note="Market not gradable from the score" />
        <Figure label="Pending" value={k.pending - k.untipped} note={pendingNote(k)} />
        <Figure label="Hit rate" value={ratePct(k)} note={k.won + k.lost ? `${nText(k.won + k.lost)} · ${ciText(k)}` : 'No graded picks'} />
      </dl>
      {settled.length ? (
        <TableScroll className="table-scroll">
          <table className="data-table cards-table">
            <thead>
              <tr>
                <th scope="col">Match</th>
                <th scope="col">Sport</th>
                <th scope="col">Graded pick</th>
                <th scope="col">Source</th>
                <th scope="col" className="ta-r">Score</th>
                <th scope="col">Score from</th>
                <th scope="col">Result</th>
                <th scope="col">Settled</th>
              </tr>
            </thead>
            <tbody>
              {settled.map((m) => (
                <tr key={`${m.sportKey}:${m.id}`}>
                  <th scope="row" className="strong card-first">
                    {m.home} <span className="muted">v</span> {m.away}
                    {elsewhere?.has(`${m.sportKey}|${m.id}`) && <span className="muted results-elsewhere"> · counted on another day</span>}
                  </th>
                  <td>{sportMeta(m.sportKey).name}</td>
                  <td className="card-full"><span className="muted">{m.result?.tip?.market}:</span> {String(m.result?.tip?.pick ?? '')}</td>
                  <td><SourceBadge id={m.result?.tip?.source} withName /></td>
                  <td className="ta-r num strong card-top">{m.result?.score}</td>
                  <td data-label="Score from">{m.result?.source ?? <span className="muted">Not recorded</span>}</td>
                  <td className="card-top"><ResultBadge status={m.status} /></td>
                  <td className="num" data-label="Settled">{fmtDateTime(m.result?.settledAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      ) : (
        <EmptyState title="No settled matches for this day">
          Results appear after the settlement run finds final scores.{' '}
          {k.pending - k.untipped === 0
            ? `No match on this day has a tip to grade${k.untipped ? ` (${k.untipped} ${k.untipped === 1 ? 'has' : 'have'} none)` : ''}`
            : <>{k.pending - k.untipped} tipped match{k.pending - k.untipped === 1 ? ' is' : 'es are'} still pending
              {k.untipped ? `; ${k.untipped} ${k.untipped === 1 ? 'has' : 'have'} no tip to grade` : ''}</>}
          {k.postponed ? `; ${k.postponed} ${k.postponed === 1 ? 'was' : 'were'} postponed` : ''}.
          {lastSettled && (
            <>
              {' '}
              <button type="button" className="btn btn--ghost" onClick={() => setDate(lastSettled.date)}>
                See {fmtDateShort(lastSettled.date)}: {lastSettled.won} won, {lastSettled.lost} lost
              </button>
            </>
          )}
        </EmptyState>
      )}
    </Panel>
  )
}
