// Same-match combos (iteration 157): two or three matches with three linked selections each, laid out
// like a bookmaker's "Build a Bet", with the season's results behind them (shared/match-combos.mjs).
import { useEffect, useId, useRef, useState } from 'react'
import { Check, Copy, Ticket } from 'lucide-react'
import { EmptyState, ICON } from './ui.jsx'
import { NumbersLink } from './NumbersLink.jsx'
import { ResultBadge } from './predictions.jsx'
import { gradeAccumulator, oneIn } from '../../shared/accumulators.mjs'
import { MIN_GAMES, comboSlipLegs } from '../../shared/match-combos.mjs'
import { COPY_NOTE } from '../../shared/selections.mjs'
import CalendarButton from './CalendarButton.jsx'
import { legMatches } from '../lib/calendar.js'
import ShareTicket from './ShareTicket.jsx'
import { SyncProblem } from './SyncNotice.jsx'
import { useSlipContext } from '../hooks/useSlip.js'
import { useFocusAfter } from '../hooks/useFocusAfter.js'
import { fmtDateShort, fmtDateTime, fmtKickoff } from '../lib/format.js'
import { useFmtOdds } from '../hooks/useOddsFormat.js'

/**
 * @typedef {import('../../shared/match-combos.mjs').ComboTicket} ComboTicket
 * @typedef {import('../../shared/match-combos.mjs').SideRecord} SideRecord
 */
const pct = (/** @type {number} */ p) => `${Math.round(p * 100)}%`
const perGame = (/** @type {number} */ goals, /** @type {number} */ games) => (goals / games).toFixed(1)
const record = (/** @type {string} */ team, /** @type {SideRecord} */ r) => `${team}: ${perGame(r.scored, r.games)} scored and ${perGame(r.conceded, r.games)} conceded a game (${r.games} games)`

/** @param {ComboTicket} t @param {string} date */
export const comboText = (t, date) => [
  `BetPredict same-match combo, ${t.size} matches · ${fmtDateShort(date)} — estimated chance ${oneIn(t.combinedProb)}`,
  ...t.parts.map((p) => `${p.home} v ${p.away}: ${t.legs.filter((l) => l.matchId === p.matchId).map((l) => `${l.market} — ${l.pick}`).join(' + ')}`),
  COPY_NOTE,
].join('\n')

/** `shared`: a share link named this combo, so the page opens on it.
 * @param {{ ticket: ComboTicket, slate: import('../../scripts/lib/slate.mjs').SlSlate, go?: (path: string) => void, shared: boolean }} props */
function ComboCard({ ticket: t, slate, go, shared }) {
  const fmtOdds = useFmtOdds()
  const [msg, setMsg] = useState('')
  const grade = gradeAccumulator(t, slate)
  const slip = useSlipContext()
  const ref = useRef(/** @type {HTMLElement | null} */ (null))
  useEffect(() => { if (shared) ref.current?.scrollIntoView?.({ block: 'start' }) }, [shared])
  const focusAfter = useFocusAfter()
  const viewRef = useRef(/** @type {HTMLButtonElement | null} */ (null))
  const trackedId = useId()
  const [tried, setTried] = useState(false) // tracked from this ticket: say here if it is not saved
  const legs = comboSlipLegs(t, slate.slateDate)
  const keysOf = (/** @type {Array<{ key?: string }>} */ ls) => ls.map((l) => l.key).sort().join('|')
  // Already tracked: a placed bet with exactly these selections.
  const tracked = slip?.saved.some((s) => s.placedAt && keysOf(s.legs) === keysOf(legs))
  const copy = async () => {
    try { await navigator.clipboard.writeText(comboText(t, slate.slateDate)); setMsg('Copied') } catch { setMsg('Copy is not available here') }
  }
  const name = `${t.size}-match combo · No. ${t.ticket}`
  return (
    <article className="acca" aria-label={name} ref={ref}>
      <header className="acca-head">
        <div>
          <h2 className="acca-title">{name}</h2>
          <p className="acca-sub">Estimated chance {pct(t.combinedProb)} ({oneIn(t.combinedProb)}) · fair odds {fmtOdds(t.fairOdds)} · every selection must win</p>
          {t.addedAt && <p className="acca-sub">Added {fmtDateTime(t.addedAt)}, after a match on an earlier combo was taken off the list or postponed.</p>}
        </div>
        <ResultBadge status={grade.status} />
      </header>
      {t.parts.map((p) => (
        <div key={p.matchId} role="group" className="combo-match" aria-label={`${p.home} v ${p.away}`}>
          <h3>{p.home} v {p.away} <span className="num"><small className="muted">fair odds</small> {fmtOdds(Math.round(100 / p.prob) / 100)}</span></h3>
          <p className="muted">{[p.competition, fmtKickoff(p), `all three ${pct(p.prob)}`].filter(Boolean).join(' · ')}</p>
          <ul>
            {t.legs.map((l, i) => (l.matchId === p.matchId ? (
              <li key={`${l.market}|${l.pick}`}><span>{l.market}: <strong>{l.pick}</strong> <span className="muted num">{pct(l.prob)}</span></span> <ResultBadge status={grade.legResults[i]} /></li>
            ) : null))}
          </ul>
          <p className="muted">This season. {record(p.home, p.records.home)}. {record(p.away, p.records.away)}.</p>
        </div>
      ))}
      <div className="acca-actions">
        <button type="button" className="btn" onClick={copy}>{msg === 'Copied' ? <Check {...ICON} /> : <Copy {...ICON} />} {msg || 'Copy selections'}</button>
        <span className="sr-only" role="status">{msg}</span>
        <ShareTicket ticket={{ date: slate.slateDate, size: t.size, ticket: t.ticket, batch: null, combo: true }} />
        <CalendarButton matches={legMatches(t.parts.map((p) => ({ ...p, date: slate.slateDate })), [slate])} />
        {slip && !tracked && (
          <button type="button" className="btn" onClick={() => { focusAfter(() => viewRef.current); setTried(true); slip.track(legs, `BetPredict ${t.size}-match combo · no. ${t.ticket} · ${fmtDateShort(slate.slateDate)}`, { source: 'betpredict' }) }}>
            <Ticket {...ICON} /> Track as placed
          </button>
        )}
        {slip && tracked && (
          <span className="acca-tracked">
            <Ticket {...ICON} size={14} /> <span id={trackedId}>Tracked. Add your bookmaker&apos;s price in the tracker.</span>
            {go && <button ref={viewRef} aria-describedby={trackedId} type="button" className="btn btn--ghost" onClick={() => go('/tracker')}>View in Bet tracker</button>}
          </span>
        )}
      </div>
      {tried && slip && <SyncProblem slipApi={slip} />}
    </article>
  )
}

/** @param {{ slate: import('../../scripts/lib/slate.mjs').SlSlate, today?: string | null, go?: (path: string) => void, asked?: { size: number, ticket: number } | null }} props `asked`: the combo a link names */
export default function MatchCombos({ slate, today, go, asked = null }) {
  const tickets = slate.combos?.tickets ?? []
  const isAsked = (/** @type {ComboTicket} */ t) => t.size === asked?.size && t.ticket === asked.ticket
  return (
    <>
      <p className="toolbar-note">
        Each match is in one combo only, with three selections: the ones this season&apos;s results favour most, against an average match in the same competition. Selections in one match are linked,
        so their chance is worked out together. Fair odds are estimates, not bookmaker prices. <NumbersLink />
      </p>
      <p className="toolbar-note">
        Because these chances come from goals scored this season, a pick&apos;s chance here can differ from its chance on Predictions or on a daily accumulator.
        The method was tested on past Premier League matches only.
        Cards, corners and &quot;2 up&quot; are not offered: no source BetPredict may use lists them, so they could not be estimated or graded.
      </p>
      {asked && !tickets.some(isAsked) && <p className="toolbar-note" role="note">The {asked.size}-match combo, number {asked.ticket}, is not here. A combo is withdrawn if one of its matches is taken off the list.</p>}
      {tickets.length ? tickets.map((t) => <ComboCard key={t.id} ticket={t} slate={slate} go={go} shared={isAsked(t)} />) : today && slate.slateDate > today ? (
        <EmptyState title="Combos are posted on the day">
          This day&apos;s combos are built after midnight (Johannesburg time), from the results up to then.
        </EmptyState>
      ) : (
        <EmptyState title="No combos for this date">
          None were posted for this day. A combo needs at least two football matches, in the 12 competitions with full results, whose teams have each played {MIN_GAMES} games this season.
        </EmptyState>
      )}
    </>
  )
}
