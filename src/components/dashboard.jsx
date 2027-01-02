// Overview dashboard panels: quick actions, the user's tracked bets, today's featured
// BetPredict accumulator (with the accumulators' record), and the strongest source agreement.
// Everything comes from real data; each panel has an empty state.
import { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, Calculator, Sparkles, Ticket, ListChecks } from 'lucide-react'
import { Panel, EmptyState, ICON } from './ui.jsx'
import { NumbersLink } from './NumbersLink.jsx'
import { ResultBadge, SourceBadge, useSlateContext } from './predictions.jsx'
import { independentSources } from '../../shared/aggregate.mjs'
import { SAVED_KEY, useSlipContext } from '../hooks/useSlip.js'
import { useAccountAway, useAuth } from '../hooks/useAuth.js'
import { AuthDialog } from './AccountMenu.jsx'
import { lazyParts } from '../lib/lazyPart.jsx'
import { TIER_LABEL, gradeAccumulator, oneIn, hasModelOn, probFromLabel, strongestPicks } from '../../shared/accumulators.mjs'
import { fmtDateShort, slateToday } from '../lib/format.js'
import { useFmtOdds } from '../hooks/useOddsFormat.js'
import { noTicketText } from '../lib/ticketText.js'
import { nText, ratePct } from '../lib/analytics.js'
import TicketsPosted from './TicketsPosted.jsx'

/**
 * @typedef {import('../../scripts/lib/slate.mjs').SlSlate} ViewSlate the stored slate
 * @typedef {import('../lib/matches.js').ViewMatch} ViewMatch
 * @typedef {(path: string) => void} Go
 * @typedef {{ accumulators?: Record<string, { won: number, lost: number }>, mixedAccumulators?: Record<string, { won: number, lost: number }> }} AccaRecordStats the part of /api/stats the record line reads
 */

/**
 * The strongest picks still to start, first on the page (O-3, 2026-12-22: a new visitor saw six
 * counters and had to click twice to find out what BetPredict likes). A past day has none.
 * @param {{ matches: ViewMatch[], date: string, go: (path: string, params?: Record<string, string>) => void }} props
 */
export function TopPicksPanel({ matches, date, go }) {
  const byKey = useMemo(() => new Map(matches.filter((m) => m.status === 'upcoming' || m.status === 'scheduled').map((m) => [`${m.sportKey}|${m.id}`, m])), [matches])
  const picks = useMemo(() => strongestPicks([...byKey.values()]), [byKey])
  const today = slateToday()
  if (date < today) return null
  return (
    <Panel
      title={date === today ? "Today's top picks" : `Top picks for ${fmtDateShort(date)}`}
      meta="The strongest picks still to start: expert and model agreement first, then the estimated chance."
      id="dash-top"
      actions={<button type="button" className="btn btn--ghost" onClick={() => go('/analytics')}>Performance</button>}
    >
      {picks.length ? (
        <ol className="compact-list">
          {picks.map((p) => {
            const m = byKey.get(`${p.sport}|${p.matchId}`)
            const q = `${p.home} v ${p.away}`
            return (
              <li key={`${p.sport}|${p.matchId}`}>
                <span>
                  <strong>{String(p.pick)}</strong> <span className="muted">{p.market}</span><br />
                  <a href={`/predictions?${new URLSearchParams({ date, q })}`} onClick={(e) => { e.preventDefault(); go('/predictions', { q }) }}>{q}</a>{' '}
                  <span className="muted num">{[m?.kickoffDay, m?.time ?? 'time to be confirmed'].filter(Boolean).join(' ')}</span>
                </span>
                <span className="compact-meta" style={{ flexWrap: 'wrap' }}>
                  <strong className="num" style={{ whiteSpace: 'nowrap' }}>{p.prob != null ? `${Math.round(p.prob * 100)}% chance` : 'No estimate'}</strong>
                  {p.prob != null && <span className="muted">{probFromLabel(p.probFrom)}</span>}
                  {p.backers.map((b) => <SourceBadge key={b} id={b} />)}
                  <span>{TIER_LABEL[p.tier]}</span>
                </span>
              </li>
            )
          })}
        </ol>
      ) : <EmptyState title="No picks left to start">No match still to start has a pick from an expert or the model.</EmptyState>}
      {picks.length > 0 && <p className="dash-note">Chances are estimates. Any of these picks can lose. <NumbersLink /></p>}
    </Panel>
  )
}

/**
 * `onAsk`: opens the assistant; null when there is none; undefined while that is not known yet,
 * when the action's room is kept (hidden) so its arrival does not push the page down (CLS 0.02
 * on the overview, 2026-12-18).
 */
/** @param {{ go: Go, onAsk?: (() => void) | null }} props */
export function QuickActions({ go, onAsk }) {
  return (
    <nav className="quick-actions" aria-label="Quick actions">
      <button type="button" className="quick-action" onClick={() => go('/builder')}>
        <Calculator {...ICON} /> <span><strong>Build an accumulator</strong><small>Pick selections, see odds and returns</small></span>
      </button>
      {onAsk && (
        <button type="button" className="quick-action" onClick={onAsk}>
          <Sparkles {...ICON} /> <span><strong>Ask the assistant</strong><small>Build or edit an accumulator by chat</small></span>
        </button>
      )}
      {onAsk === undefined && (
        <div className="quick-action is-placeholder" aria-hidden="true">
          <Sparkles {...ICON} /> <span><strong>Ask the assistant</strong><small>Build or edit an accumulator by chat</small></span>
        </div>
      )}
      <button type="button" className="quick-action" onClick={() => go('/tracker')}>
        <Ticket {...ICON} /> <span><strong>Track your bets</strong><small>Profit / loss, ROI and results</small></span>
      </button>
      <button type="button" className="quick-action" onClick={() => go('/predictions')}>
        <ListChecks {...ICON} /> <span><strong>Browse predictions</strong><small>Every match, source and market</small></span>
      </button>
    </nav>
  )
}

// A visitor's own bets, with their odds and grading (slip.mjs), are for those who have some, so they load apart from
// the main script; early when this browser holds any (iteration 213). Each keeps the room it will fill.
const yourBets = lazyParts(() => import('./YourBets.jsx'), () => {
  try { return window.location.pathname === '/' && Number(window.localStorage.getItem(SAVED_KEY)?.length) > 2 } catch { return false }
})
const TrackedBets = yourBets((m) => m.TrackedBets, (
  <div>
    <span className="sr-only">Loading your bets</span>
    <dl className="mini-figures is-placeholder" aria-hidden="true">
      {['Profit / loss', 'ROI', 'Hit rate', 'Pending'].map((t, i) => <div key={t}><dt>{t}</dt><dd>0{i === 1 || i === 2 ? <> <small>n = 0</small></> : null}</dd></div>)}
    </dl>
    <p className="dash-line is-placeholder" aria-hidden="true">Latest settled bet</p>
  </div>
))
const SavedList = yourBets((m) => m.SavedList, ({ shown }) => (
  <ul aria-label="Latest saved accumulators">
    {shown.map((s) => (
      <li key={s.id}>
        <span><strong>{s.name}</strong> <span className="muted">{s.legs.length} {s.legs.length === 1 ? 'selection' : 'selections'} <span className="is-placeholder" aria-hidden="true">· odds 10.00</span></span></span>
        <span className="dash-saved-end is-placeholder" aria-hidden="true"><ResultBadge status="pending" /><button type="button" className="btn btn--ghost" tabIndex={-1}>Open</button></span>
      </li>
    ))}
  </ul>
))

/**
 * The user's tracked bets. Renders nothing outside a slip provider.
 * @param {{ slate: ViewSlate, go: Go }} props
 */
export function YourBetsPanel({ slate, go }) {
  const slip = useSlipContext()
  const away = useAccountAway(slip)
  if (!slip) return null
  return (
    <Panel
      title="Your bets"
      meta="Accumulators you track as placed, graded from final scores."
      id="dash-bets"
      actions={<button type="button" className="btn btn--ghost" onClick={() => go('/tracker')}>Open tracker <ArrowUpRight {...ICON} size={14} /></button>}
    >
      {slip.saved.some((s) => s.placedAt) ? <TrackedBets slate={slate} /> : away
        ? <EmptyState title="No tracked bets to show">Bets kept in an account are not shown until it can be reached.</EmptyState>
        : (
          <EmptyState title="No tracked bets" action={<button type="button" className="btn" onClick={() => go('/builder')}>Open the builder</button>}>
            Save an accumulator and mark it as placed to follow its result, profit and ROI here.
          </EmptyState>
        )}
      <SavedAccumulators slip={slip} slate={slate} go={go} />
    </Panel>
  )
}

export const DASH_SAVED = 3

/**
 * The latest saved accumulators that are not tracked as placed, each graded from final
 * scores (in the account when signed in). Signed out, a prompt to sign in so they are kept
 * in the account; it is hidden where accounts are unavailable (a static host).
 */
/** @param {{ slip: import('../hooks/useSlip.js').SlipState, slate: ViewSlate, go: Go }} props */
function SavedAccumulators({ slip, slate, go }) {
  const auth = useAuth()
  const [signIn, setSignIn] = useState(false)
  const open = (slip.saved || []).filter((s) => !s.placedAt)
  const shown = open.slice(0, DASH_SAVED)
  const prompt = auth?.available && !auth.user
  if (!open.length && !prompt) return null
  return (
    <div className="dash-saved">
      <h3 className="dash-sub">Saved accumulators <span className="muted num">({open.length})</span></h3>
      {shown.length > 0 && <SavedList shown={shown} slip={slip} slate={slate} go={go} />}
      {prompt && (
        <p className="dash-line">
          <span className="muted">{open.length ? 'Saved in this browser only. ' : 'Nothing saved yet. '}Sign in to keep accumulators in your account, on any device.</span>{' '}
          <button type="button" className="btn btn--ghost" onClick={() => setSignIn(true)}>Sign in</button>
        </p>
      )}
      {open.length > 0 && auth?.unreachable && <p className="dash-line muted">Those kept in an account are not shown until it can be reached.</p>}
      {signIn && <AuthDialog onClose={() => setSignIn(false)} />}
    </div>
  )
}

/**
 * The accumulators' record in the retained window, wins and losses together (iteration 89: this
 * line showed only the latest winner, with a trophy), the mixed ones named apart (iteration 132).
 * @param {{ stats?: AccaRecordStats | null }} props
 */
function AccaRecord({ stats }) {
  const { statsLoading } = useSlateContext()
  if (!stats) return statsLoading ? 'Loading the accumulator record…' : 'The accumulator record could not be loaded.'
  const text = (/** @type {AccaRecordStats['accumulators'] | undefined} */ bySize, /** @type {string} */ name) => {
    const rows = Object.values(bySize ?? {})
    const won = rows.reduce((n, r) => n + r.won, 0)
    const settled = rows.reduce((n, r) => n + r.won + r.lost, 0)
    return settled ? `${won} of ${settled} settled ${name} accumulators won (${ratePct({ won, lost: settled - won })}, ${nText(settled)})` : null
  }
  const parts = [text(stats.accumulators, 'daily'), text(stats.mixedAccumulators, 'mixed')].filter(Boolean)
  return parts.length ? `Last 31 days: ${parts.join('; ')}.` : 'No BetPredict accumulator has settled in the last 31 days.'
}

/** An accumulator's selections, for the builder: fetched when asked for, not with the main script (iteration 206). */
const loadAccaLegs = () => import('../lib/accaLegs.js')

/** @param {{ slate: ViewSlate, stats?: AccaRecordStats | null, go: Go }} props */
export function FeaturedAccaPanel({ slate, stats, go }) {
  const fmtOdds = useFmtOdds()
  const slip = useSlipContext()
  const [failed, setFailed] = useState(false)
  // A built ticket as the pipeline stored it (ticketEntry, shared/accumulators.mjs); `legacy`
  // marks one from the retired placeholder model.
  const acca = /** @type {(import('../../shared/accumulators.mjs').BuiltTicket & { legacy?: boolean }) | undefined} */ (
    (slate.accumulators || []).find((a) => a.status === 'built'))
  const grade = acca ? gradeAccumulator(acca, slate) : null
  // Asked for once the page is drawn, so the button answers at once.
  const canOpen = Boolean(slip && acca)
  useEffect(() => { if (canOpen) loadAccaLegs().catch(() => {}) }, [canOpen])
  const openInBuilder = async () => {
    if (!slip || !acca) return
    try {
      const { accaToSlipLegs } = await loadAccaLegs()
      slip.loadLegs(accaToSlipLegs(acca, slate), `BetPredict ${acca.size}-selection`)
      go('/builder')
    } catch { setFailed(true) }
  }
  // Same wording as the Accumulators page: a ticket with an unpriced leg shows no chance.
  const unestimated = Boolean(acca && !acca.legacy && acca.unestimatedLegs > 0 && !((acca.combinedProb ?? 0) > 0))
  return (
    <Panel
      title="BetPredict accumulator"
      meta={`The smallest accumulator built from the predictions for ${fmtDateShort(slate.slateDate)}.`}
      id="dash-acca"
      actions={<button type="button" className="btn btn--ghost" onClick={() => go('/accumulators')}>All sizes <ArrowUpRight {...ICON} size={14} /></button>}
    >
      {acca && grade ? (
        <>
          <div className="dash-acca-head">
            <strong>{acca.size} selections</strong>
            <ResultBadge status={grade.status} />
          </div>
          {acca.legacy && <p className="dash-note">Built with the retired placeholder model: its chance and fair odds are not shown.</p>}
          <dl className="mini-figures">
            <div><dt>Estimated chance</dt><dd className="num">{acca.legacy ? '—' : unestimated ? 'Not available' : oneIn(acca.combinedProb)}</dd></div>
            <div><dt>Fair odds</dt><dd className="num">{acca.legacy ? '—' : unestimated ? 'Not available' : fmtOdds(acca.fairOdds)}</dd></div>
            <div><dt>Expert + model agree</dt><dd className="num">{acca.legacy ? '—' : hasModelOn([slate]) ? `${acca.agreeLegs} of ${acca.size}` : 'No model yet'}</dd></div>
            <div><dt>Selections won</dt><dd className="num">{grade.won} of {acca.size} <small className="muted">{grade.lost} lost · {grade.pending} pending</small></dd></div>
          </dl>
          {unestimated && (
            <p className="dash-note">
              {acca.unestimatedLegs} of {acca.size} selections are expert picks with no probability estimate, so the chance is not shown rather than guessed.
            </p>
          )}
          {slip && (
            <button type="button" className="btn" onClick={openInBuilder}>
              <Calculator {...ICON} /> {failed ? 'Could not open. Try again' : 'Open in builder'}
            </button>
          )}
        </>
      ) : (
        <EmptyState title={noTicketText(slate.slateDate, slateToday()).title}>{noTicketText(slate.slateDate, slateToday()).body}</EmptyState>
      )}
      <TicketsPosted slate={slate} className="dash-line muted" />
      <p className="dash-line dash-line--icon">
        <ListChecks {...ICON} size={14} />
        <span>
          <span className="muted"><AccaRecord stats={stats} /></span>{' '}
          <button type="button" className="btn btn--ghost" onClick={() => go('/tracker')}>See history</button>
        </span>
      </p>
    </Panel>
  )
}

// A match that has kicked off (status 'awaiting'): its pre-match agreement can no longer be acted on.
/** @param {ViewMatch} m */
const started = (m) => m.status === 'awaiting'
/** @param {ViewMatch} m */
const agreed = (m) => m.consensus.n >= 2 && m.consensus.outcome != null

/**
 * Matches where the most expert sources agree on the result (≥ 2 sources), not yet kicked off
 * (live 2026-12-13, 22:58: the panel led with Real Madrid v Osasuna and Ajax v Cambuur, in play).
 */
/** @param {ViewMatch[]} matches @param {number} [limit] */
export function strongestConsensus(matches, limit = 6) {
  return matches
    .filter((m) => agreed(m) && !started(m))
    .sort((a, b) => (b.consensus.agreement ?? 0) - (a.consensus.agreement ?? 0) || b.consensus.n - a.consensus.n || String(a.home ?? '').localeCompare(String(b.home ?? '')))
    .slice(0, limit)
}

/** @param {{ matches: ViewMatch[], go: Go }} props */
export function ConsensusPanel({ matches, go }) {
  const rows = strongestConsensus(matches)
  const rho = useSlateContext().dependence?.rho ?? null
  /** @param {ViewMatch} m */
  const name = (m) => {
    const o = m.consensus.outcome
    return o === 'home' ? m.home : o === 'away' ? m.away : o === 'draw' ? 'Draw' : null
  }
  return (
    <Panel
      title="Strongest source agreement"
      meta="Matches where two or more expert sources back the same result."
      id="dash-consensus"
      actions={<button type="button" className="btn btn--ghost" onClick={() => go('/insights')}>Compare <ArrowUpRight {...ICON} size={14} /></button>}
    >
      {rows.length ? (
        <ul className="compact-list">
          {rows.map((m) => {
            const c = m.consensus
            const lead = c.outcome ? c.counts[c.outcome] : 0
            return (
              <li key={`${m.sportKey}:${m.id}`}>
                <span className="compact-match">{m.home} <span className="muted">v</span> {m.away}</span>
                <span className="compact-meta"><strong>{name(m)}</strong> <span className="num">{lead} of {c.n} sources{rho != null ? ` (≈ ${independentSources(lead, rho)} independent)` : ''}</span></span>
              </li>
            )
          })}
        </ul>
      ) : (
        matches.some((m) => agreed(m) && started(m))
          ? <EmptyState title="No agreement left to act on">Every match where two or more expert sources pick the same result has kicked off.</EmptyState>
          : <EmptyState title="No multi-source agreement today">No match has two or more expert sources picking a result on this day.</EmptyState>
      )}
      <p className="dash-note">
        Agreement between sources is not a probability: 3 of 3 sources agreeing does not mean a 100% chance.{' '}
        {rho != null ? 'Sources that pick alike count as fewer independent opinions (shown as ≈ n independent).' : 'How alike the sources pick is not measured yet, so read agreement as weaker than the count suggests.'}
      </p>
    </Panel>
  )
}
