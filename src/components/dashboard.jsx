// Overview dashboard panels: quick actions, the user's tracked bets, today's featured
// BetPredict accumulator (and the latest winner), and the strongest source agreement.
// Everything comes from real data; each panel has an empty state.
import { useEffect, useState } from 'react'
import { ArrowUpRight, Calculator, Sparkles, Ticket, ListChecks, Trophy } from 'lucide-react'
import { Panel, EmptyState, ICON } from './ui.jsx'
import { ResultBadge, useSlateContext } from './predictions.jsx'
import { independentSources } from '../../shared/aggregate.mjs'
import { useSlipContext, useSlates } from '../hooks/useSlip.js'
import { useAuth } from '../hooks/useAuth.js'
import { AuthDialog } from './AccountMenu.jsx'
import { useTrackedBets } from '../hooks/useTrackedBets.js'
import { accaToSlipLegs } from '../lib/accaLegs.js'
import { fmtMoney as money } from '../../shared/slip.mjs'
import { trackerSummary, slipSummary, gradeSlip } from '../../shared/slip.mjs'
import { gradeAccumulator, oneIn, hasModelOn } from '../../shared/accumulators.mjs'
import { fetchJson } from '../lib/api.js'
import { fmtDateShort, fmtOdds, fmtPct, slateToday } from '../lib/format.js'
import { noTicketText } from '../lib/ticketText.js'
import { nText } from '../lib/analytics.js'
import TicketsPosted from './TicketsPosted.jsx'

/**
 * @typedef {import('../../scripts/lib/slate.mjs').SlSlate} ViewSlate the stored slate
 * @typedef {import('../lib/matches.js').ViewMatch} ViewMatch
 * @typedef {(path: string) => void} Go
 * @typedef {{ size: number, date: string, legacy?: boolean, fairOdds?: number | null }} Winner a won ticket from the history endpoint
 */

/** @param {number} n @param {string | undefined} c */
const signed = (n, c) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${money(Math.abs(n), c)}`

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
          <Sparkles {...ICON} /> <span><strong>Ask the assistant</strong><small>Build or edit a slip from chat</small></span>
        </button>
      )}
      {onAsk === undefined && (
        <div className="quick-action is-placeholder" aria-hidden="true">
          <Sparkles {...ICON} /> <span><strong>Ask the assistant</strong><small>Build or edit a slip from chat</small></span>
        </div>
      )}
      <button type="button" className="quick-action" onClick={() => go('/tracker')}>
        <Ticket {...ICON} /> <span><strong>Track your bets</strong><small>Profit / loss, ROI and winners</small></span>
      </button>
      <button type="button" className="quick-action" onClick={() => go('/predictions')}>
        <ListChecks {...ICON} /> <span><strong>Browse predictions</strong><small>Every match, source and market</small></span>
      </button>
    </nav>
  )
}

/** @param {{ slate: ViewSlate, go: Go }} props */
function YourBetsBody({ slate, go }) {
  const bets = useTrackedBets(slate)
  const sum = trackerSummary(bets)
  const currency = bets.find((b) => b.currency)?.currency ?? ''
  const mixed = new Set(bets.filter((b) => b.stake).map((b) => b.currency)).size > 1
  const lastWin = bets.find((b) => b.status === 'won')
  if (!bets.length) {
    return (
      <EmptyState title="No tracked bets" action={<button type="button" className="btn" onClick={() => go('/builder')}>Open the builder</button>}>
        Save an accumulator and mark it as placed to follow its result, profit and ROI here.
      </EmptyState>
    )
  }
  const settled = sum.won + sum.lost
  return (
    <>
      <dl className="mini-figures">
        <div>
          <dt>Profit / loss</dt>
          {mixed
            ? <dd className="num">— <small className="muted">mixed currencies</small></dd>
            : <dd className={`num ${sum.profit > 0 ? 'pos' : sum.profit < 0 ? 'neg' : ''}`}>{signed(sum.profit, currency)}</dd>}
        </div>
        <div><dt>ROI</dt><dd className="num">{sum.roi != null ? fmtPct(sum.roi) : '—'} <small className="muted">{nText(sum.settledWithStake)}</small></dd></div>
        <div><dt>Hit rate</dt><dd className="num">{sum.hitRate != null ? fmtPct(sum.hitRate) : '—'} <small className="muted">{nText(settled)}</small></dd></div>
        <div><dt>Pending</dt><dd className="num">{sum.pending}</dd></div>
      </dl>
      <p className="dash-line">
        {lastWin
          ? <>Latest win: <strong>{lastWin.name}</strong>{lastWin.returns != null && <> · returned {money(lastWin.returns, lastWin.currency)}</>}</>
          : <span className="muted">No tracked bet has won yet.</span>}
      </p>
    </>
  )
}

/**
 * The user's tracked bets. Renders nothing outside a slip provider.
 * @param {{ slate: ViewSlate, go: Go }} props
 */
export function YourBetsPanel({ slate, go }) {
  const slip = useSlipContext()
  if (!slip) return null
  return (
    <Panel
      title="Your bets"
      meta="Accumulators you track as placed, graded from final scores."
      id="dash-bets"
      actions={<button type="button" className="btn btn--ghost" onClick={() => go('/tracker')}>Open tracker <ArrowUpRight {...ICON} size={14} /></button>}
    >
      <YourBetsBody slate={slate} go={go} />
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
  const slates = useSlates(shown.flatMap((s) => (s.legs || []).map((l) => l.date)), slate)
  const prompt = auth?.available && !auth.user
  if (!open.length && !prompt) return null
  return (
    <div className="dash-saved">
      <h3 className="dash-sub">Saved accumulators <span className="muted num">({open.length})</span></h3>
      {shown.length > 0 && (
        <ul aria-label="Latest saved accumulators">
          {shown.map((s) => {
            const sum = slipSummary(s)
            const { status } = gradeSlip(s, slates)
            return (
              <li key={s.id}>
                <span><strong>{s.name}</strong> <span className="muted">{sum.legs} selections · {sum.combinedOdds != null ? `odds ${fmtOdds(sum.combinedOdds)}` : 'not every leg has a price'}</span></span>
                <span className="dash-saved-end">
                  <ResultBadge status={status} />
                  <button type="button" className="btn btn--ghost" aria-label={`Open ${s.name} in the builder`} onClick={() => { slip.open(s.id); go('/builder') }}>Open</button>
                </span>
              </li>
            )
          })}
        </ul>
      )}
      {prompt && (
        <p className="dash-line">
          <span className="muted">{open.length ? 'Saved in this browser only. ' : 'Nothing saved yet. '}Sign in to keep accumulators in your account, on any device.</span>{' '}
          <button type="button" className="btn btn--ghost" onClick={() => setSignIn(true)}>Sign in</button>
        </p>
      )}
      {signIn && <AuthDialog onClose={() => setSignIn(false)} />}
    </div>
  )
}

/** The latest winning BetPredict accumulator in the retained window (live API only). */
function useLatestWinner() {
  // undefined while loading, null when none has won.
  const [win, setWin] = useState(/** @type {Winner | null | undefined} */ (undefined))
  useEffect(() => {
    const ctrl = new AbortController()
    fetchJson('/api/accumulators/history?status=won', { signal: ctrl.signal })
      .then((rows) => { if (!ctrl.signal.aborted) setWin(Array.isArray(rows) && rows.length ? /** @type {Winner} */ (rows[0]) : null) })
      .catch((/** @type {unknown} */ e) => { if (!(e && typeof e === 'object' && 'name' in e && e.name === 'AbortError')) setWin(null) })
    return () => ctrl.abort()
  }, [])
  return win
}

/** @param {{ slate: ViewSlate, go: Go }} props */
export function FeaturedAccaPanel({ slate, go }) {
  const slip = useSlipContext()
  const winner = useLatestWinner()
  // A built ticket as the pipeline stored it (ticketEntry, shared/accumulators.mjs); `legacy`
  // marks one from the retired placeholder model.
  const acca = /** @type {(import('../../shared/accumulators.mjs').BuiltTicket & { legacy?: boolean }) | undefined} */ (
    (slate.accumulators || []).find((a) => a.status === 'built'))
  const grade = acca ? gradeAccumulator(acca, slate) : null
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
            <div><dt>Legs won</dt><dd className="num">{grade.won} of {acca.size} <small className="muted">{grade.lost} lost · {grade.pending} pending</small></dd></div>
          </dl>
          {unestimated && (
            <p className="dash-note">
              {acca.unestimatedLegs} of {acca.size} legs are expert picks with no probability estimate, so the chance is not shown rather than guessed.
            </p>
          )}
          {slip && (
            <button type="button" className="btn" onClick={() => { slip.loadLegs(accaToSlipLegs(acca, slate), `BetPredict ${acca.size}-selection`); go('/builder') }}>
              <Calculator {...ICON} /> Open in builder
            </button>
          )}
        </>
      ) : (
        <EmptyState title={noTicketText(slate.slateDate, slateToday()).title}>{noTicketText(slate.slateDate, slateToday()).body}</EmptyState>
      )}
      <TicketsPosted slate={slate} className="dash-line muted" />
      <p className="dash-line dash-line--icon">
        <Trophy {...ICON} size={14} />
        <span>
          {winner === undefined && <span className="muted">Checking for recent winners…</span>}
          {winner === null && <span className="muted">No BetPredict accumulator has won in the last 31 days yet.</span>}
          {winner && <>Latest winner: <strong>{winner.size}-selection</strong> of {fmtDateShort(winner.date)}{winner.legacy || typeof winner.fairOdds !== 'number' || !Number.isFinite(winner.fairOdds) ? '' : ` at fair odds ${fmtOdds(winner.fairOdds)}`}{' '}
            <button type="button" className="btn btn--ghost" onClick={() => go('/tracker')}>See history</button></>}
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
          : <EmptyState title="No multi-source agreement today">No match has two or more expert sources picking a result on this slate.</EmptyState>
      )}
      <p className="dash-note">
        Agreement between sources is not a probability: 3 of 3 sources agreeing does not mean a 100% chance.{' '}
        {rho != null ? 'Sources that pick alike count as fewer independent opinions (shown as ≈ n independent).' : 'How alike the sources pick is not measured yet, so read agreement as weaker than the count suggests.'}
      </p>
    </Panel>
  )
}
