// Match statistics (B12): league table, form and this season's meetings from
// football-data.org. Every field without data says "Not available" and why; nothing is
// estimated or filled in.
import { fmtDateTime, fmtDayMonth } from '../lib/format.js'
import { MIN_GAMES } from '../../shared/match-combos.mjs'
import { TableScroll, SectionHeading } from './ui.jsx'

/**
 * The statistics the pipeline stores on a match (`m.stats`, scripts/lib/match-stats.mjs).
 * @typedef {typeof import('../../scripts/lib/match-stats.mjs')} StatsModule
 * @typedef {{ team: string, table: ReturnType<StatsModule['tableRow']>, form: ReturnType<StatsModule['teamForm']>,
 *   trends?: ReturnType<StatsModule['goalTrends']> }} StatsSide `trends`: missing on a day saved before iteration 191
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

/** @type {Array<[string, 'over25' | 'btts' | 'cleanSheets']>} */
const TRENDS = [['Over 2.5 goals', 'over25'], ['Both teams scored', 'btts'], ['Conceded no goal', 'cleanSheets']]

/**
 * How often each team's games this season went over 2.5 goals, saw both score, or left it without a
 * goal against (iteration 191): counts, never a percentage, as a season has few games. The teams
 * are the columns, so it fits a phone.
 * @param {{ sides: Array<{ label?: string | null, side: StatsSide | null, at: string }>, competition?: string | null }} props
 */
function GoalTrends({ sides, competition }) {
  if (sides.every(({ side }) => side?.trends === undefined)) return null
  const few = sides.some(({ side }) => side?.trends && side.trends.all.games < MIN_GAMES)
  return (
    <>
      <TableScroll className="table-scroll stats-trends">
        <table className="data-table">
          <caption className="sr-only">{`Goals in ${competition} games this season`}</caption>
          <thead><tr><th scope="col">Games with</th>{sides.map(({ label, side }) => <th key={label} scope="col">{side?.team ?? label}</th>)}</tr></thead>
          <tbody>
            {TRENDS.map(([name, k]) => (
              <tr key={k}>
                <th scope="row">{name}</th>
                {sides.map(({ label, side, at }) => {
                  const t = side?.trends
                  return (
                    <td key={label} className="num">
                      {t?.all.games ? <>{t.all[k]} of {t.all.games}{t.venue?.games ? <span className="value-range">{at} {t.venue[k]} of {t.venue.games}</span> : null}</> : NA}
                    </td>
                  )
                })}
              </tr>
            ))}
            <tr>
              <th scope="row">Days since last game</th>
              {sides.map(({ label, side }) => <td key={label} className="num">{side?.trends ? side.trends.rest : NA}</td>)}
            </tr>
          </tbody>
        </table>
      </TableScroll>
      <p className="muted stats-note">
        Goals are counted over 90 minutes. Games in other competitions are not counted, so a team may have played more recently.
        {few && ` Fewer than ${MIN_GAMES} games is a small sample: it says very little.`}
      </p>
    </>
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
      <GoalTrends competition={s.competition.name} sides={[{ label: m.home, side: s.home, at: 'home' }, { label: m.away, side: s.away, at: 'away' }]} />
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
        Form, goals and head-to-head count this season&apos;s {s.competition.name} matches only. Source: {s.provider}, retrieved {fmtDateTime(s.retrievedAt)}. Past results do not predict this match.
      </p>
    </section>
  )
}
