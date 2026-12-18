import { memo, useContext, useEffect, useId, useRef, useState } from 'react'
import { CalendarPlus, ChevronDown, ChevronUp, Star } from 'lucide-react'
import { ICON, IconButton, ExternalAnchor } from './ui.jsx'
import {
  SourceBadge, ResultBadge, ProbabilityBar, OddsDisplay, ConsensusIndicator, PredictionBreakdown,
} from './predictions.jsx'
import { kickoffDetail, fmtDateShort } from '../lib/format.js'
import { sportMeta, linkLabel } from '../lib/catalog.js'
import { AssistantFocusContext } from '../lib/assistantFocus.js'
import { MatchStats } from './MatchStats.jsx'
import { usePrefs } from '../hooks/usePrefs.js'

/**
 * One match in the ledger: kick-off/status, teams, probability strip, top pick,
 * agreement and sources. Expands in place into the full prediction breakdown.
 */
function MatchRowImpl({ match: m, showSport = false, defaultOpen = false, target = false }) {
  const [open, setOpen] = useState(defaultOpen || target)
  // Becoming the link target (?match=) opens the row, even if it was already shown.
  const [wasTarget, setWasTarget] = useState(target)
  if (wasTarget !== target) {
    setWasTarget(target)
    if (target) setOpen(true)
  }
  const ref = useRef(null)
  useEffect(() => {
    if (target) ref.current?.scrollIntoView?.({ block: 'center' })
  }, [target])
  const setFocus = useContext(AssistantFocusContext)
  // Also re-renders this memoised row when the odds format changes.
  const { isFollowed, toggleFollow } = usePrefs()
  const panelId = useId()
  const { Icon } = sportMeta(m.sportKey)
  const h = m.headline
  const settled = ['won', 'lost', 'void'].includes(m.status)

  return (
    <article ref={ref} className={`match ${open ? 'is-open' : ''} ${target ? 'is-target' : ''} match--${m.status}`} aria-label={`${m.home} vs ${m.away}`} aria-current={target ? 'true' : undefined}>
      <div className="match-main">
        <div className="match-when">
          <span className="num match-time" title={m.kickoffUtc ? 'Kick-off in your time zone' : undefined}>{m.kickoffDay && <span className="match-day">{m.kickoffDay} </span>}{m.time ?? m.kickoff}</span>
          <ResultBadge status={m.status} score={settled ? m.result.score : undefined} label={!m.result && m.postponed?.abandoned && 'Abandoned'} />
        </div>

        <div className="match-teams">
          <span className="match-sport">
            <Icon {...ICON} size={13} />
            {showSport ? m.sportName : (m.league || m.sportName)}
          </span>
          <span className="team team--home">{m.home}{isFollowed(m.home) && <FollowedMark />}</span>
          <span className="team team--away">{m.away}{isFollowed(m.away) && <FollowedMark />}</span>
        </div>

        <div className="match-prob">
          <ProbabilityBar probs={m.probs} source={m.probsSource} draws={m.draws} home={m.home} away={m.away} />
        </div>

        <div className="match-pick">
          {h ? (
            <>
              <span className="pick-market">{h.market}{settled && ' · graded'}</span>
              <span className="pick-value">{h.pick}</span>
              <span className="pick-meta">
                <SourceBadge id={h.source} />
                <OddsDisplay odds={h.odds} kind={h.oddsKind} />
              </span>
            </>
          ) : (
            <span className="muted">No prediction</span>
          )}
        </div>

        <div className="match-signals">
          <ConsensusIndicator consensus={m.consensus} home={m.home} away={m.away} />
          {m.sources.length > 0 && (
            <span className="src-list" role="group" aria-label={m.sources.length === 1 ? '1 source' : `${m.sources.length} sources`}>
              {m.sources.map((s) => <SourceBadge key={s} id={s} />)}
            </span>
          )}
        </div>

        <div className="match-actions">
          <ExternalAnchor href={m.link} label={`Open on ${linkLabel(m.link)}`} />
          <IconButton
            icon={open ? ChevronUp : ChevronDown}
            label={open ? 'Hide details' : (m.predictionCount ?? m.tips.length) ? `Show all ${m.predictionCount ?? m.tips.length} predictions` : 'Show match details'}
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => { if (!open) setFocus?.(m); setOpen(!open) }}
          />
        </div>
      </div>
      {open && (
        <div id={panelId} className="match-detail">
          <p className="match-kickoff muted">Kick-off: {kickoffDetail(m)}</p>
          <div className="follow-row" role="group" aria-label="Follow teams and reminders">
            {[m.home, m.away].map((team) => {
              const on = isFollowed(team)
              return (
                <button key={team} type="button" className={`btn btn--ghost follow-btn ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={() => toggleFollow(team)}>
                  <Star {...ICON} size={14} fill={on ? 'currentColor' : 'none'} /> {on ? `Following ${team}` : `Follow ${team}`}
                </button>
              )
            })}
            {m.kickoffUtc && m.status === 'upcoming' && (
              <button type="button" className="btn btn--ghost" onClick={() => addToCalendar(m)}>
                <CalendarPlus {...ICON} size={14} /> Add to calendar
              </button>
            )}
          </div>
          {m.postponed && !m.result && (
            <p className="match-kickoff">
              {m.postponed.source} lists this match as {m.postponed.abandoned ? 'abandoned' : 'postponed'}{m.postponed.rescheduledTo ? `, now dated ${fmtDateShort(m.postponed.rescheduledTo)}` : ''}. Its tips stay unsettled: none is graded until a result is published.
            </p>
          )}
          <PredictionBreakdown match={m} />
          <MatchStats match={m} />
        </div>
      )}
    </article>
  )
}

/** Download a calendar event for the match (with a 30-minute reminder). Code loads on use. */
export async function addToCalendar(m) {
  const [{ matchIcs, icsFileName }, { downloadText }] = await Promise.all([import('../lib/ics.js'), import('../lib/csv.js')])
  const url = `${window.location.origin}/predictions?sport=${encodeURIComponent(m.sportKey ?? '')}&match=${encodeURIComponent(m.id)}`
  const text = matchIcs(m, { url })
  if (text) downloadText(icsFileName(m), text, 'text/calendar;charset=utf-8')
}

function FollowedMark() {
  return <><Star className="followed-mark" size={12} fill="currentColor" aria-hidden="true" /><span className="sr-only"> (followed)</span></>
}

export const MatchRow = memo(MatchRowImpl)

/** The ledger list. Rows are memoised; filtering only re-renders changed rows. */
/** Rows drawn at first and per "Show more": a full slate (467 matches, about 22,600 elements)
 * took about 0.86 s to draw on a desktop after the data arrived (live, 2026-12-13). */
export const MATCH_PAGE = 60

export function MatchList({ matches, showSport, target = null }) {
  // A linked match (?match=) is always drawn, however far down the list it is.
  const targetAt = target == null ? -1 : matches.findIndex((m) => m.id === target)
  const first = Math.max(MATCH_PAGE, targetAt + 1)
  // The count belongs to one list: a new list (another filter or day) starts from the first page.
  const [paged, setPaged] = useState({ list: matches, n: first })
  const n = paged.list === matches ? Math.max(paged.n, first) : first
  const hidden = matches.length - n
  return (
    <>
      <div className="ledger" role="list">
        <div className="ledger-head" aria-hidden="true">
          <span>Kick-off</span><span>Match</span><span>Win probability</span><span>Top pick</span><span>Agreement · sources</span><span />
        </div>
        {matches.slice(0, n).map((m) => (
          <div role="listitem" key={`${m.sportKey}:${m.id}`}><MatchRow match={m} showSport={showSport} target={target != null && m.id === target} /></div>
        ))}
      </div>
      {hidden > 0 && (
        <p className="ledger-more">
          <button type="button" className="btn" onClick={() => setPaged({ list: matches, n: n + MATCH_PAGE })}>
            Show {Math.min(MATCH_PAGE, hidden)} more ({hidden} not shown)
          </button>
        </p>
      )}
    </>
  )
}
