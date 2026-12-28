// Match statistics (B12): league table, form and this season's meetings from
// football-data.org. Every field without data says "Not available" and why; nothing is
// estimated or filled in.
import { fmtDateTime, fmtDayMonth } from '../lib/format.js'
import { TableScroll, SectionHeading } from './ui.jsx'

/**
 * The statistics the pipeline stores on a match (`m.stats`, scripts/lib/match-stats.mjs).
 * @typedef {typeof import('../../scripts/lib/match-stats.mjs')} StatsModule
 * @typedef {{ team: string, table: ReturnType<StatsModule['tableRow']>, form: ReturnType<StatsModule['teamForm']> }} StatsSide
 * @typedef {{ provider: string, retrievedAt: string, competition: { code?: string | null, name?: string | null },
 *   home: StatsSide | null, away: StatsSide | null, h2h: ReturnType<StatsModule['headToHead']> | null }} MatchStatsData
 */

/** @type {Record<string, string>} */
const REASON = {
  not_supported: 'Statistics are collected for football only.',
  not_configured: 'This site has no source of match statistics yet.',
  disabled: 'The source of match statistics is switched off.',
  error: 'The source of match statistics could not be reached at the last update.',
}
/** Why a match has no statistics, from the slate's provider status. */
/** @param {string | null | undefined} status */
export function unavailableReason(status) {
  return (status && REASON[status]) || 'football-data.org does not cover this match (its free plan covers 12 competitions), or the match could not be matched to its listing.'
}

const NA = <span className="muted">Not available</span>
const signed = (/** @type {number} */ n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0')

/** @type {Record<string, string>} */
const RESULT_WORD = { W: 'won', D: 'drew', L: 'lost' }

/** @param {{ form: NonNullable<StatsSide['form']> }} props */
function FormChips({ form }) {
  return (
    <span className="form-chips" aria-label={`Last ${form.games.length}, newest first: ${form.games.map((g) => RESULT_WORD[g.result]).join(', ')}`}>
      {form.games.map((g, i) => (
        <abbr key={i} className={`form-chip form-chip--${g.result}`} title={`${fmtDayMonth(g.date)} ${g.venue === 'H' ? 'v' : '@'} ${g.opponent} ${g.goalsFor}-${g.goalsAgainst}`}>{g.result}</abbr>
      ))}
    </span>
  )
}

/** @param {{ label?: string | null, side: StatsSide | null }} props */
function Side({ label, side }) {
  const t = side?.table
  const f = side?.form
  return (
    <tr>
      <th scope="row">{side?.team ?? label}</th>
      <td>{t ? <>{t.position} <span className="muted">of {t.tableSize}{t.group ? ` (${t.group.replace('GROUP_', 'Group ')})` : ''}</span></> : NA}</td>
      <td className="num">{t ? `${t.points} pts / ${t.played}` : NA}</td>
      <td className="num">{t ? `${t.goalsFor}–${t.goalsAgainst} (${signed(t.goalDifference)})` : NA}</td>
      <td>{f ? <><FormChips form={f} /> <span className="muted">{f.goalsFor}–{f.goalsAgainst}</span></> : NA}</td>
    </tr>
  )
}

/** @param {{ match: { home?: string | null, away?: string | null, stats?: MatchStatsData | null, statsStatus?: string } }} props */
export function MatchStats({ match: m }) {
  const s = m.stats
  // Several matches can be open at once: each region needs its own name (axe landmark-unique).
  const label = `Match statistics: ${m.home} v ${m.away}`
  const title = <SectionHeading className="detail-title">Match statistics</SectionHeading>
  if (!s) {
    return (
      <section className="match-stats" aria-label={label}>
        {title}
        <dl className="stats-na">
          {['League position', 'Points', 'Goals for–against', 'Form (last 5)', 'Head-to-head'].map((k) => <div key={k}><dt>{k}</dt><dd>Not available</dd></div>)}
        </dl>
        <p className="muted stats-note">{unavailableReason(m.statsStatus)}</p>
      </section>
    )
  }
  const h = s.h2h
  return (
    <section className="match-stats" aria-label={label}>
      {title}
      <TableScroll className="table-scroll">
        <table className="data-table">
          <caption className="sr-only">{`${s.competition.name}: league table and form`}</caption>
          <thead><tr><th scope="col">{s.competition.name}</th><th scope="col">Position</th><th scope="col">Points / played</th><th scope="col">Goals (diff.)</th><th scope="col">Form, last 5 <span className="muted">(goals)</span></th></tr></thead>
          <tbody><Side label={m.home} side={s.home} /><Side label={m.away} side={s.away} /></tbody>
        </table>
      </TableScroll>
      <p className="stats-h2h">
        <strong>Head-to-head this season: </strong>
        {!h ? NA : h.matches.length === 0 ? 'No meeting yet this season in this competition.' : (
          <>
            {m.home} {h.homeWins} · draws {h.draws} · {m.away} {h.awayWins}
            <span className="muted"> ({h.matches.map((x) => `${fmtDayMonth(x.date)} ${x.home} ${x.score} ${x.away}`).join('; ')})</span>
          </>
        )}
      </p>
      <p className="muted stats-note">
        Form and head-to-head count this season&apos;s {s.competition.name} matches only. Source: {s.provider}, retrieved {fmtDateTime(s.retrievedAt)}. Past results do not predict this match.
      </p>
    </section>
  )
}
