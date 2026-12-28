import { memo, useContext, useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { SectionHeading, UnderHeading, ICON, IconButton, ExternalAnchor } from './ui.jsx'
import {
  SourceBadge, ResultBadge, ProbabilityBar, OddsDisplay, ConsensusIndicator,
} from './predictions.jsx'
import { kickoffDetail, fmtDateShort } from '../lib/format.js'
import { sportMeta, linkLabel } from '../lib/catalog.js'
import { AssistantFocusContext } from '../lib/assistantFocus.js'
import { lazyParts } from '../lib/lazyPart.jsx'
import { FollowMark, FollowButtons, MatchHeading } from './follow.jsx'
import { useFmtOdds } from '../hooks/useOddsFormat.js'
import { evText } from '../../shared/value.mjs'
import { sourceKind } from '../../shared/predictions.mjs'

/** @typedef {import('../lib/matches.js').ViewMatch} ViewMatch */

// Asked for once a list is on the page, not with the app, so an opened match has it at hand.
const details = lazyParts(() => import('./MatchDetails.jsx'), () => false)
const MatchDetails = details((m) => m.MatchDetails, <p className="muted" aria-busy="true">Loading details…</p>)

/** @type {Record<string, string>} */
const OUTCOME_WORD = { home: 'home win', draw: 'draw', away: 'away win' }

/**
 * The row's +EV marker: the strongest outcome positive across its whole 95 % interval.
 * @param {{ match: ViewMatch }} props
 */
function ValueMark({ match: m }) {
  const fmtOdds = useFmtOdds()
  const v = m.value
  if (!v) return null
  const who = v.outcome === 'home' ? m.home : v.outcome === 'away' ? m.away : 'Draw'
  const text = `+EV: ${who} (${OUTCOME_WORD[v.outcome]}) at ${fmtOdds(v.odds)}${v.book ? ` with ${v.book}` : ''}, ${evText(v.ev)} per unit staked, positive across the 95% range of the bookmakers' estimates. An estimate, not a guarantee.`
  return (
    <span className="ev-badge is-pos" title={text}>
      <span aria-hidden="true">+EV</span>
      <span className="sr-only">{text}</span>
    </span>
  )
}

/**
 * The row's sources: the experts beside their count, then the model and the bookmakers under
 * their own word, so "2 of 2 experts" is not followed by three like badges (P-4).
 * @param {{ ids: Array<string | undefined> }} props
 */
function SourceList({ ids }) {
  const own = { model: 'Model', market: 'Market' }
  const of = (/** @type {string} */ kind) => ids.filter((id) => sourceKind(id) === kind)
  const experts = ids.filter((id) => !(sourceKind(id) in own))
  return (
    <span className="src-list" role="group" aria-label={ids.length === 1 ? '1 source' : `${ids.length} sources`}>
      {experts.map((s) => <SourceBadge key={s} id={s} />)}
      {Object.entries(own).map(([kind, word]) => of(kind).length > 0 && (
        <span key={kind} className="src-own">{word} {of(kind).map((s) => <SourceBadge key={s} id={s} />)}</span>
      ))}
    </span>
  )
}

/**
 * One match in the ledger: kick-off/status, teams, probability strip, top pick,
 * agreement and sources. Expands in place into the full prediction breakdown.
 */
/** @param {{ match: ViewMatch, showSport?: boolean, defaultOpen?: boolean, target?: boolean }} props */
function MatchRowImpl({ match: m, showSport = false, defaultOpen = false, target = false }) {
  const [open, setOpen] = useState(defaultOpen || target)
  // Becoming the link target (?match=) opens the row, even if it was already shown.
  const [wasTarget, setWasTarget] = useState(target)
  if (wasTarget !== target) {
    setWasTarget(target)
    if (target) setOpen(true)
  }
  const ref = useRef(/** @type {HTMLElement | null} */ (null))
  useEffect(() => {
    if (target) ref.current?.scrollIntoView?.({ block: 'center' })
  }, [target])
  const setFocus = useContext(AssistantFocusContext)
  const panelId = useId()
  const { Icon } = sportMeta(m.sportKey)
  const h = m.headline
  const settled = ['won', 'lost', 'void'].includes(m.status)
  const unzoned = !m.kickoffUtc && Boolean(m.kickoff) && m.kickoff !== 'TBD'
  const n = m.predictionCount ?? m.tips.length
  const todo = open ? 'hide details' : n ? `show ${n === 1 ? '1 prediction' : `all ${n} predictions`}` : 'show match details'
  const score = settled ? m.result?.score : undefined

  return (
    <article ref={ref} className={`match ${open ? 'is-open' : ''} ${target ? 'is-target' : ''} match--${m.status}`} aria-label={`${m.home} vs ${m.away}`} aria-current={target ? 'true' : undefined}>
      <div className="match-main">
        <div className="match-when">
          <span className="num match-time" title={m.kickoffUtc ? 'Kick-off in your time zone' : undefined}>{m.kickoffDay && <span className="match-day">{m.kickoffDay} </span>}{m.time ?? m.kickoff}</span>
          {/* Not the viewer's clock: said here too, not only in the open row (P-5). */}
          {unzoned && <span className="match-zone" title="As the source lists it. It does not state a time zone.">source time</span>}
          <ResultBadge status={m.status} score={score} label={!m.result && m.postponed?.abandoned ? 'Abandoned' : undefined} />
        </div>

        <div className="match-teams">
          <span className="match-sport">
            <Icon {...ICON} size={13} />
            <MatchHeading match={m} showSport={showSport} />
          </span>
          <SectionHeading className="match-name">
          <span className="team team--home"><FollowMark sport={m.sportKey} name={m.home} />{m.home}</span>
          {' '}<span className="sr-only">v</span>{' '}
          <span className="team team--away"><FollowMark sport={m.sportKey} name={m.away} />{m.away}</span>
          </SectionHeading>
        </div>

        <div className="match-prob">
          <ProbabilityBar probs={m.probs} source={m.probsSource} draws={m.draws} home={m.home} away={m.away} />
        </div>

        <div className="match-pick">
          {h ? (
            <>
              <span className="pick-market">{h.market}{settled && ' · graded'}</span>
              <span className="pick-value">{String(h.pick ?? '')}</span>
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
          <ValueMark match={m} />
          {m.sources.length > 0 && <SourceList ids={m.sources} />}
        </div>

        <div className="match-actions">
          <ExternalAnchor href={m.link} label={`Open on ${linkLabel(m.link)}`} />
          <IconButton
            icon={open ? ChevronUp : ChevronDown}
            label={`${m.home} v ${m.away}: ${todo}`}
            data-tip={todo}
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => { if (!open) setFocus?.(m); setOpen(!open) }}
          />
        </div>
      </div>
      {open && (
        <div id={panelId} className="match-detail">
          <p className="match-kickoff muted">Kick-off: {kickoffDetail(m)}</p>
          {m.postponed && !m.result && (
            <p className="match-kickoff">
              {m.postponed.source} lists this match as {m.postponed.abandoned ? 'abandoned' : 'postponed'}{m.postponed.rescheduledTo ? `, now dated ${fmtDateShort(m.postponed.rescheduledTo)}` : ''}. Its tips stay unsettled: none is graded until a result is published.
            </p>
          )}
          <FollowButtons match={m} />
          <UnderHeading><MatchDetails match={m} /></UnderHeading>
        </div>
      )}
    </article>
  )
}

export const MatchRow = memo(MatchRowImpl)

/** The ledger list. Rows are memoised; filtering only re-renders changed rows. */
/** Rows drawn at first and per "Show more": a full slate (467 matches, about 22,600 elements)
 * took about 0.86 s to draw on a desktop after the data arrived (live, 2026-12-13). */
export const MATCH_PAGE = 60

/** @param {{ matches: ViewMatch[], showSport?: boolean, target?: string | null }} props */
export function MatchList({ matches, showSport, target = null }) {
  useEffect(() => { details.load() }, [])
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
