// Same-match combos (iteration 157): two or three matches with three linked selections each, laid out
// like a bookmaker's "Build a Bet", with the season's results behind them (shared/match-combos.mjs).
import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { EmptyState, ICON } from './ui.jsx'
import { ResultBadge } from './predictions.jsx'
import { gradeAccumulator, oneIn } from '../../shared/accumulators.mjs'
import { MIN_GAMES } from '../../shared/match-combos.mjs'
import { fmtDateShort, fmtKickoff } from '../lib/format.js'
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
].join('\n')

/** @param {{ ticket: ComboTicket, slate: import('../../scripts/lib/slate.mjs').SlSlate }} props */
function ComboCard({ ticket: t, slate }) {
  const fmtOdds = useFmtOdds()
  const [msg, setMsg] = useState('')
  const grade = gradeAccumulator(t, slate)
  const copy = async () => {
    try { await navigator.clipboard.writeText(comboText(t, slate.slateDate)); setMsg('Copied') } catch { setMsg('Copy is not available here') }
  }
  const name = `${t.size}-match combo · Ticket ${t.ticket}`
  return (
    <article className="acca" aria-label={name}>
      <header className="acca-head">
        <div>
          <h2 className="acca-title">{name}</h2>
          <p className="acca-sub">Estimated chance {pct(t.combinedProb)} ({oneIn(t.combinedProb)}) · fair odds {fmtOdds(t.fairOdds)} · every selection must win</p>
        </div>
        <ResultBadge status={grade.status} />
      </header>
      {t.parts.map((p) => (
        <section key={p.matchId} className="combo-match" aria-label={`${p.home} v ${p.away}`}>
          <h3>{p.home} v {p.away} <span className="num"><small className="muted">fair odds</small> {fmtOdds(Math.round(100 / p.prob) / 100)}</span></h3>
          <p className="muted">{[p.competition, fmtKickoff(p), `all three ${pct(p.prob)}`].filter(Boolean).join(' · ')}</p>
          <ul>
            {t.legs.map((l, i) => (l.matchId === p.matchId ? (
              <li key={`${l.market}|${l.pick}`}><span>{l.market}: <strong>{l.pick}</strong> <span className="muted num">{pct(l.prob)}</span></span> <ResultBadge status={grade.legResults[i]} /></li>
            ) : null))}
          </ul>
          <p className="muted">This season. {record(p.home, p.records.home)}. {record(p.away, p.records.away)}.</p>
        </section>
      ))}
      <div className="acca-actions">
        <button type="button" className="btn" onClick={copy}>{msg === 'Copied' ? <Check {...ICON} /> : <Copy {...ICON} />} {msg || 'Copy selections'}</button>
        <span className="sr-only" role="status">{msg}</span>
      </div>
    </article>
  )
}

/** @param {{ slate: import('../../scripts/lib/slate.mjs').SlSlate, today?: string | null }} props */
export default function MatchCombos({ slate, today }) {
  const tickets = slate.combos?.tickets ?? []
  return (
    <>
      <p className="toolbar-note">
        Three selections per match: the ones this season&apos;s results favour most, against an average match in the same competition. Selections in one match are linked,
        so their chance is worked out together. Fair odds are estimates, not bookmaker prices.
        The method was tested on past Premier League matches only.
        Cards, corners and &quot;2 up&quot; are not offered: no source BetPredict may use lists them, so they could not be estimated or graded.
      </p>
      {tickets.length ? tickets.map((t) => <ComboCard key={t.id} ticket={t} slate={slate} />) : today && slate.slateDate > today ? (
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
