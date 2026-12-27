// Prediction presentation components. Pure: everything is computed upstream in
// shared/predictions.mjs and src/lib/matches.js. What only an opened match shows is in
// MatchDetails.jsx, which loads apart from the main script.
import { createContext, useContext } from 'react'
import {
  CircleCheck, CircleX, CircleMinus, Clock, Hourglass, CalendarClock, Split, Users, Sigma, Landmark, User, Banknote, CircleSlash, CalendarX,
} from 'lucide-react'
import { ICON } from './ui.jsx'
import { fmtProb } from '../lib/format.js'
import { useFmtOdds } from '../hooks/useOddsFormat.js'
import { ODDS_KIND_LABEL, KIND_LABEL } from '../lib/catalog.js'
import { MODEL_SHORT, sourceKind } from '../../shared/predictions.mjs'
import { independentSources } from '../../shared/aggregate.mjs'

/** Slate-wide context: source registry, track records, retrieval time. */
/**
 * @typedef {ReturnType<typeof import('../../scripts/lib/stats.mjs').computeStats>} Stats
 * @typedef {{ name?: string, short?: string, color?: string, kind?: string, [k: string]: unknown }} SourceInfo
 * @typedef {{ sources: Record<string, SourceInfo>, trackRecord: Record<string, unknown>, trackRecordByMarket: Record<string, unknown>,
 *   statsLoading?: boolean, dependence: Stats['dependence'] | null, consensusModel: Stats['consensusModel'] | null,
 *   generatedAt?: string | null, slateDate?: string | null }} SlateCtx
 */
export const SlateContext = createContext(/** @type {SlateCtx} */ ({ sources: {}, trackRecord: {}, trackRecordByMarket: {}, dependence: null, consensusModel: null, generatedAt: null, slateDate: null }))
export const useSlateContext = () => useContext(SlateContext)

/**
 * @typedef {import('../lib/matches.js').ViewMatch} ViewMatch
 * @typedef {ViewMatch['consensus']} Consensus
 * @typedef {import('../../shared/predictions.mjs').Tip} Tip
 * @typedef {{ home?: number, draw?: number, away?: number }} Probs
 */

/** @type {Record<string, import('lucide-react').LucideIcon>} */
const KIND_ICON = { expert: User, market: Landmark, model: Sigma, fixtures: CalendarClock }

/** @param {{ id?: string | null, withName?: boolean }} props */
export function SourceBadge({ id, withName = false }) {
  const { sources } = useSlateContext()
  const s = (id ? sources[id] : null) || { short: id?.slice(0, 2).toUpperCase() || '?', name: id, color: '#8a94a6' }
  const kind = sourceKind(id ?? undefined)
  return (
    <span className={`src-badge src-badge--${kind}`} title={`${s.name} — ${/** @type {Record<string, string>} */ (KIND_LABEL)[kind]}`}>
      <span className="src-swatch" style={{ background: s.color }} aria-hidden="true" />
      <span className="src-short">{withName ? s.name : id === 'model' ? MODEL_SHORT : s.short}</span>
      {!withName && <span className="sr-only">{s.name}</span>}
    </span>
  )
}

/** @param {{ kind: string }} props */
export function KindTag({ kind }) {
  const Icon = KIND_ICON[kind] || User
  return (
    <span className={`kind-tag kind-tag--${kind}`}>
      <Icon {...ICON} size={13} />
      {/** @type {Record<string, string>} */ (KIND_LABEL)[kind] || kind}
    </span>
  )
}

/** @type {Record<string, { Icon: import('lucide-react').LucideIcon, label: string }>} */
const STATUS_META = {
  won: { Icon: CircleCheck, label: 'Won' },
  lost: { Icon: CircleX, label: 'Lost' },
  void: { Icon: CircleMinus, label: 'Void' },
  upcoming: { Icon: Clock, label: 'Upcoming' },
  awaiting: { Icon: Hourglass, label: 'Awaiting result' },
  no_source: { Icon: CircleSlash, label: 'No result source' },
  postponed: { Icon: CalendarX, label: 'Postponed' },
  scheduled: { Icon: CalendarClock, label: 'Time TBC' },
  pending: { Icon: Hourglass, label: 'Pending' },
  cashed: { Icon: Banknote, label: 'Cashed out' },
  'half-won': { Icon: CircleCheck, label: 'Half won' },
  'half-lost': { Icon: CircleMinus, label: 'Half lost' },
}

/** @param {{ status: string, score?: string | null, compact?: boolean, label?: string }} props */
export function ResultBadge({ status, score, compact = false, label }) {
  const meta = STATUS_META[status] || STATUS_META.awaiting || { Icon: Hourglass, label: 'Awaiting result' }
  return (
    <span className={`result-badge result-badge--${status}`}>
      <meta.Icon {...ICON} size={14} />
      <span className={compact ? 'sr-only' : undefined}>{label || meta.label}</span>
      {score && <span className="num result-score">{score}</span>}
    </span>
  )
}

/**
 * Per-tip grade from the settlement ledger.
 * @param {{ grade?: string | null }} props
 */
export function GradeBadge({ grade }) {
  if (!grade) return <span className="muted">—</span>
  return <ResultBadge status={grade} />
}

/**
 * @param {{ probs?: Probs | null, source?: string | null, draws?: boolean, home?: string | null, away?: string | null, compact?: boolean }} props
 */
export function ProbabilityBar({ probs, source, draws, home, away, compact = false }) {
  if (!probs) return <span className="muted prob-none"><span>Model unavailable</span> · no bookmaker prices</span>
  const showDraw = draws && (probs.draw ?? 0) > 0
  /** @type {Array<[string, number, string]>} */
  const segs = [
    ['home', probs.home ?? 0, home ?? 'Home'],
    ...(showDraw ? /** @type {Array<[string, number, string]>} */ ([['draw', probs.draw ?? 0, 'Draw']]) : []),
    ['away', probs.away ?? 0, away ?? 'Away'],
  ]
  const label = source === 'market' ? 'Market-implied' : 'Model estimate'
  const desc = segs.map(([, p, n]) => `${n} ${fmtProb(p)}`).join(', ')
  return (
    <div className={`probbar ${compact ? 'probbar--compact' : ''}`}>
      <div className="probbar-track" role="img" aria-label={`${label}: ${desc}`}>
        {segs.map(([k, p]) => (
          <span key={k} className={`probbar-seg probbar-seg--${k}`} style={{ flexGrow: Math.max(p, 0.001) }} />
        ))}
      </div>
      <div className="probbar-legend" aria-hidden="true">
        {segs.map(([k, p]) => (
          <span key={k} className={`probbar-val probbar-val--${k}`}>{fmtProb(p)}</span>
        ))}
      </div>
      {!compact && <span className={`prob-source prob-source--${source}`}>{label}</span>}
    </div>
  )
}

/** @param {{ odds?: number | null, kind?: string | null }} props */
export function OddsDisplay({ odds, kind }) {
  const fmtOdds = useFmtOdds()
  if (typeof odds !== 'number' || !Number.isFinite(odds)) return <span className="odds odds--none" title="No odds published by this source">—</span>
  return (
    <span className={`odds odds--${kind}`} title={(kind && /** @type {Record<string, string>} */ (ODDS_KIND_LABEL)[kind]) || 'Odds'}>
      <span className="num">{fmtOdds(odds)}</span>{' '}
      {(kind === 'model-fair' || kind === 'estimate') && <span className="odds-kind">{kind === 'estimate' ? 'est.' : 'fair'}</span>}
    </span>
  )
}

/** @param {string | null | undefined} o @param {string | null | undefined} home @param {string | null | undefined} away */
export const outcomeName = (o, home, away) => (o === 'home' ? home : o === 'away' ? away : o === 'draw' ? 'Draw' : '—')

/** "≈ 1.5 independent" for n agreeing sources when the sources' dependence has been measured. */
/** @param {number} n */
export function useIndependent(n) {
  const rho = useSlateContext().dependence?.rho ?? null
  return independentSources(n, rho)
}

/** Compact agreement indicator. Never counts the model or market as an expert vote. */
/** @param {{ consensus: Consensus, home?: string | null, away?: string | null }} props */
export function ConsensusIndicator({ consensus: c, home, away }) {
  const max = c.outcome ? c.counts[c.outcome] : 0
  const indep = useIndependent(max)
  let body
  if (c.status === 'none') {
    body = <span className="cons cons--none">No external verdict</span>
  } else if (c.status === 'split') {
    body = (
      <span className="cons cons--split">
        <Split {...ICON} size={14} /> Experts split {c.counts.home}–{c.counts.draw ? `${c.counts.draw}–` : ''}{c.counts.away}
      </span>
    )
  } else {
    body = (
      <span className={`cons cons--${c.status}`}>
        <Users {...ICON} size={14} />
        <span className="num">{c.n === 1 ? '1 expert' : `${max} of ${c.n} experts`}:</span> {outcomeName(c.outcome, home, away)}
        {indep != null && <span className="cons-indep num" title="These sources often pick alike, so together they count as fewer independent opinions."> (≈ {indep} independent)</span>}
      </span>
    )
  }
  return (
    <span className="cons-wrap">
      {body}
      {c.marketDisagrees && <span className="cons-flag" title="Bookmaker favourite differs from the expert consensus"><Landmark {...ICON} size={13} />Market differs</span>}
      {c.modelDisagrees && <span className="cons-flag" title="BetPredict Model backs a different outcome"><Sigma {...ICON} size={13} />Model differs</span>}
    </span>
  )
}
