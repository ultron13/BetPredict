// Prediction presentation components. Pure: everything is computed upstream in
// shared/predictions.mjs and src/lib/matches.js.
import { createContext, lazy, Suspense, useContext, useMemo, useState } from 'react'
import {
  CircleCheck, CircleX, CircleMinus, Clock, Hourglass, CalendarClock, Split, Users, Sigma, Landmark, User, Scale, Plus, Check, Banknote, CircleSlash, CalendarX,
} from 'lucide-react'
import { ICON, ExternalAnchor, TableScroll, SectionHeading } from './ui.jsx'
import { fmtProb, fmtDateTime, fmtDateShort } from '../lib/format.js'
import { useFmtOdds } from '../hooks/useOddsFormat.js'
import { FDUK_DIVISIONS } from '../../shared/models/fduk-names.mjs'
import { isHighUncertainty } from '../../shared/slip.mjs'
import { nText, ratePct } from '../lib/analytics.js'
import { ODDS_KIND_LABEL, KIND_LABEL } from '../lib/catalog.js'
import { MODEL_SHORT, OUTCOME_LABEL, sourceKind, consensusProbability, marketGroup } from '../../shared/predictions.mjs'
import { selectionOptions, hasStarted } from '../../shared/slip.mjs'
import { independentSources, MIN_PAIR_MATCHES } from '../../shared/aggregate.mjs'
import { useSlipContext } from '../hooks/useSlip.js'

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
 * @typedef {{ div: string, fitDate?: string | null, testSeason?: number | null, blend?: number | null, skill?: number | null, n?: number | null,
 *   intervals?: Record<string, [number, number]> | null, draws?: number | null }} ModelInfo
 * @typedef {{ settled?: number, accuracy?: number | null }} Record_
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
const outcomeName = (o, home, away) => (o === 'home' ? home : o === 'away' ? away : o === 'draw' ? 'Draw' : '—')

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

/** What agreement among several sources is worth: the agreement-not-probability note, and "≈ n independent". */
/** @param {{ consensus: Consensus }} props */
export function IndependenceNote({ consensus: c }) {
  const dep = useSlateContext().dependence
  const lead = c.outcome ? c.counts[c.outcome] : null
  const indep = independentSources(lead ?? c.n, dep?.rho ?? null)
  return (
    <p className="note">
      Agreement is not a probability{lead ? `: ${lead} of ${c.n} sources agreeing does not mean a ${Math.round((lead / c.n) * 100)}% chance` : ''}.{' '}
      {indep != null
        ? <>These sources pick alike (measured over {dep?.matchesUsed} matches), so {lead ?? c.n} of them count as about <strong className="num">{indep}</strong> independent opinions.</>
        : <>How alike these sources pick is not measured yet (it needs {dep?.minPair ?? MIN_PAIR_MATCHES} matches that two sources both picked), so treat them as fewer than {c.n} independent opinions.</>}
    </p>
  )
}

/**
 * The market price updated by the expert picks (A10): shown only when there is a market price,
 * an expert pick and a measured favourite hit rate; otherwise nothing.
 */
/** @param {{ match: ViewMatch }} props */
export function ConsensusProbability({ match }) {
  const { consensusModel, dependence, sources } = useSlateContext()
  const r = consensusProbability(match, match.consensus, consensusModel, dependence?.rho ?? null)
  if (!r) return null
  const keys = Object.keys(r.prob)
  /** @param {string} k */
  const label = (k) => outcomeName(k, match.home, match.away)
  /** @param {Record<string, number>} p */
  const line = (p) => keys.map((k) => `${label(k)} ${Math.round((p[k] ?? 0) * 100)}%`).join(' · ')
  return (
    <div className="cons-prob">
      <p><strong>Market updated by the experts:</strong> <span className="num">{line(r.prob)}</span></p>
      <p className="note">
        Market alone: <span className="num">{line(r.prior)}</span>. Each expert's pick is weighted by its settled record
        ({Object.entries(r.settledPicks).map(([s, n]) => `${sources?.[s]?.name ?? s}: ${n} settled ${n === 1 ? 'pick' : 'picks'}`).join(', ')}), pulled toward how often the bookmaker favourite wins
        ({Math.round(r.favouriteRate * 100)}% of {r.favouriteN}).{' '}
        {r.assumedDependent
          ? `How alike the sources pick is not measured, so the ${r.n} picks count as one.`
          : `The ${r.n} picks count as about ${Math.round(r.nEff * 10) / 10} independent ones.`}{' '}
        An estimate, not a guarantee.
      </p>
    </div>
  )
}

/**
 * Probabilities as whole counts out of `total` that add up to it (largest remainder; ties go
 * to the earlier outcome). M-35: people read "6 in 10" better than 0.58 (Wilke, ch. 16).
 */
/** @param {number[]} values @param {number} [total] @returns {number[]} */
export function frequencyCounts(values, total = 10) {
  const sum = values.reduce((a, b) => a + b, 0)
  if (!(sum > 0)) return values.map(() => 0)
  const exact = values.map((v) => (v / sum) * total)
  const counts = exact.map(Math.floor)
  let left = total - counts.reduce((a, b) => a + b, 0)
  const order = exact.map((x, i) => /** @type {[number, number]} */ ([x - Math.floor(x), i])).sort((a, b) => b[0] - a[0] || a[1] - b[1])
  for (const [, i] of order) { if (left <= 0) break; counts[i] = (counts[i] ?? 0) + 1; left-- }
  return counts
}

/** 1X2 (or 1-2) probabilities as ten marks and a sentence: "Out of 10 matches like this: …". */
/** @param {{ probs?: Probs | null, draws?: boolean, home?: string | null, away?: string | null }} props */
export function FrequencyGrid({ probs, draws, home, away }) {
  if (!probs) return null
  const showDraw = draws && (probs.draw ?? 0) > 0
  /** @type {Array<[string, number, string]>} */
  const parts = [['home', probs.home ?? 0, `${home} win`], ...(showDraw ? /** @type {Array<[string, number, string]>} */ ([['draw', probs.draw ?? 0, 'draw']]) : []), ['away', probs.away ?? 0, `${away} win`]]
  const counts = frequencyCounts(parts.map(([, p]) => p))
  const phrase = parts.map(([, p, name], i) => `${name} ${counts[i] === 0 && p > 0 ? 'under 1' : counts[i] ?? 0}`).join(', ')
  return (
    <div className="freq">
      <div className="freq-marks" aria-hidden="true">
        {parts.flatMap(([k], i) => Array.from({ length: counts[i] ?? 0 }, (_, j) => <span key={`${k}${j}`} className={`freq-mark freq-mark--${k}`} />))}
      </div>
      <p className="freq-text">Out of 10 matches like this: {phrase}.</p>
    </div>
  )
}

/**
 * The model's own probabilities: the headline ones when it leads, else its stored forecast.
 * @param {import('../../shared/predictions.mjs').PredMatch} match
 * @returns {Probs | null}
 */
export function modelProbs(match) {
  if (match.probsSource === 'model' && match.probs) return match.probs
  const v = match.modelInfo && match.forecasts?.model?.probs
  if (!Array.isArray(v)) return null
  return v.length === 3 ? { home: v[0], draw: v[1], away: v[2] } : { home: v[0], draw: 0, away: v[1] }
}

/** @param {number | null | undefined} y */
const seasonLabel = (y) => (typeof y === 'number' && Number.isInteger(y) ? `${y}/${String((y + 1) % 100).padStart(2, '0')}` : null)

/**
 * Where a model forecast comes from (M-13): the fit, the backtest that let it on the site, and
 * the data credit.
 */
/** @param {{ info: ModelInfo }} props */
export function ModelProvenance({ info }) {
  const league = /** @type {Record<string, string>} */ (FDUK_DIVISIONS)[info.div] ?? info.div
  const season = seasonLabel(info.testSeason)
  return (
    <p className="note model-provenance">
      {info.blend
        ? <>A {Math.round(info.blend * 100)}/{Math.round((1 - info.blend) * 100)} blend of the market and a Dixon–Coles model fitted to {league} results up to {fmtDateShort(info.fitDate)}.</>
        : <>Dixon–Coles model fitted to {league} results up to {fmtDateShort(info.fitDate)}.</>}
      {typeof info.skill === 'number' && Number.isFinite(info.skill) && season && <> {info.blend ? 'The blend' : 'It'} beat the closing market in a {season} backtest ({info.n} matches; log-loss skill {(info.skill * 100).toFixed(1)}%).</>}
      {info.intervals && typeof info.draws === 'number' && <> Its 95% ranges come from {info.draws} refits on resampled matches: how far the fit could move with other matches like these, not with changes to the teams since.</>}
      {' '}Data: <a href="https://www.football-data.co.uk" target="_blank" rel="noreferrer">football-data.co.uk</a>.
    </p>
  )
}

// The EV figures (Phase 3) load with the first opened match details, not with the app:
// src/components/value.jsx.
const loadValue = () => import('./value.jsx')
const LazyTipEv = lazy(() => loadValue().then((m) => ({ default: m.TipEv })))
const LazyMarketValue = lazy(() => loadValue().then((m) => ({ default: m.MarketValue })))
/** @param {import('react').ComponentProps<typeof LazyTipEv>} p */
const TipEv = (p) => <Suspense fallback={<span className="muted">…</span>}><LazyTipEv {...p} /></Suspense>
/** @param {import('react').ComponentProps<typeof LazyMarketValue>} p */
const MarketValue = (p) => <Suspense fallback={null}><LazyMarketValue {...p} /></Suspense>

/** Side-by-side comparison of expert votes, the market and the model. */
/** @param {{ match: ViewMatch }} props */
export function SignalComparison({ match }) {
  const { consensus: c, home, away, probs, probsSource } = match
  const mp = modelProbs(match)
  /** @param {import('../../shared/predictions.mjs').Outcome} k */
  const pct = (k) => (c.n ? Math.round((c.counts[k] / c.n) * 100) : 0)
  /** @type {import('../../shared/predictions.mjs').Outcome[]} */
  const outcomes = match.draws ? ['home', 'draw', 'away'] : ['home', 'away']
  return (
    <div className="signals">
      <div className="signal">
        <SectionHeading className="signal-title"><Users {...ICON} size={14} /> Expert consensus</SectionHeading>
        {c.n ? (
          <table className="mini-table">
            <tbody>
              {outcomes.map((k) => (
                <tr key={k} className={c.outcome === k ? 'is-lead' : ''}>
                  <th scope="row">{outcomeName(k, home, away)}</th>
                  <td className="num">{c.counts[k]} of {c.n}</td>
                  <td className="num">{pct(k)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">No expert gave a match-result verdict.</p>
        )}
        {c.conflicted.length > 0 && <p className="note">A source published conflicting result tips; its first tip is counted.</p>}
        {c.n >= 2 && <IndependenceNote consensus={c} />}
        <ConsensusProbability match={match} />
      </div>
      <div className="signal">
        <SectionHeading className="signal-title"><Landmark {...ICON} size={14} /> Bookmaker market</SectionHeading>
        {probsSource === 'market' ? (
          <>
            <p>Favourite: <strong>{outcomeName(c.market, home, away)}</strong></p>
            <ProbabilityBar probs={probs} source="market" draws={match.draws} home={home} away={away} compact />
            <FrequencyGrid probs={probs} draws={match.draws} home={home} away={away} />
            <p className="note">Implied by prices, margin removed. Not an expert opinion.</p>
            <MarketValue match={match} />
          </>
        ) : (
          <p className="muted">No bookmaker prices for this match.</p>
        )}
      </div>
      <div className="signal">
        <SectionHeading className="signal-title"><Sigma {...ICON} size={14} /> BetPredict Model</SectionHeading>
        {c.model ? (
          <>
            <p>Backs <strong>{outcomeName(c.model, home, away)}</strong>{c.modelDisagrees && <span className="cons-flag">differs</span>}</p>
            {mp && <ProbabilityBar probs={mp} source="model" draws={match.draws} home={home} away={away} compact />}
            {mp && <FrequencyGrid probs={mp} draws={match.draws} home={home} away={away} />}
            {match.modelInfo ? <ModelProvenance info={/** @type {ModelInfo} */ (match.modelInfo)} /> : null}
          </>
        ) : (
          <p className="muted">The model does not cover this match.</p>
        )}
      </div>
    </div>
  )
}

/**
 * @param {Tip} tip @param {ViewMatch} match @param {Record<string, SourceInfo & { url?: string }>} sources
 * @returns {{ href: string, label: string } | null}
 */
function tipLink(tip, match, sources) {
  /** @param {string} u */
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return null } }
  const src = tip.source ? sources[tip.source] : undefined
  if (src?.url && match.link && host(match.link) === host(src.url)) return { href: match.link, label: `Open this match on ${src.name}` }
  if (src?.url) return { href: src.url, label: `Open ${src.name}` }
  return null
}

/** Every prediction for a match, grouped by provenance. */
/** Add / remove one prediction on the user's accumulator. Renders nothing without a slip. */
/** @param {{ option?: import('../../shared/slip.mjs').Selection, match: ViewMatch }} props */
function SlipToggle({ option, match }) {
  const slip = useSlipContext()
  if (!slip || !option) return null
  const on = slip.has(option.key)
  return (
    <button
      type="button"
      className={`slip-toggle ${on ? 'is-on' : ''}`}
      aria-pressed={on}
      aria-label={`${on ? 'Remove from' : 'Add to'} accumulator: ${match.home} v ${match.away}, ${option.market} ${option.pick}`}
      onClick={() => slip.toggle(option)}
    >
      {on ? <Check {...ICON} size={14} /> : <Plus {...ICON} size={14} />}
      <span aria-hidden="true">{on ? 'In slip' : 'Slip'}</span>
    </button>
  )
}

/** Footnote for hidden placeholder picks (B12 browser check: they were listed as model picks). */
/** @param {number} n */
const retiredNote = (n) => (n === 0 ? null
  : n === 1 ? ' One pick from the retired placeholder model is hidden: it was not a real prediction.'
    : ` ${n} picks from the retired placeholder model are hidden: they were not real predictions.`)

/** @typedef {Tip & { firstSeenAt?: string | null, retrievedAt?: string | null, replacedAt?: string, withdrawnAt?: string, lateAt?: string }} SeenTip */

/**
 * When BetPredict first had a tip (iteration 122), and whether that was after kick-off. The
 * hand-collected tips carry only a day.
 * @param {{ tip: SeenTip, kickoffUtc?: string | null }} props
 */
function TipSeen({ tip, kickoffUtc }) {
  const at = tip.firstSeenAt ?? tip.retrievedAt ?? ''
  const t = Date.parse(at)
  if (!Number.isFinite(t)) return null
  const dayOnly = at.length === 10
  const late = !dayOnly && t >= Date.parse(kickoffUtc ?? '')
  return <span className="tip-note">First seen {dayOnly ? fmtDateShort(at) : fmtDateTime(at)}{late && ', after kick-off'}</span>
}

/**
 * Picks their source changed or removed before kick-off, or first gave after it (`tipHistory`,
 * scripts/lib/slate.mjs and pick-lock.mjs).
 * @param {{ tips?: SeenTip[] }} props
 */
function TipChanges({ tips = [] }) {
  const { sources } = useSlateContext()
  if (!tips.length) return null
  return (
    <div>
      <SectionHeading className="detail-title">Picks that are not graded</SectionHeading>
      <ul className="prose-list">
        {tips.map((t, i) => (
          <li key={i}>
            {sources[t.source ?? '']?.name ?? t.source}: {t.market}, {String(t.pick ?? '')}. {t.lateAt ? `First seen ${fmtDateTime(t.lateAt)}, after kick-off` : `${t.replacedAt ? 'Changed' : 'Removed'} by the source ${fmtDateTime(t.replacedAt ?? t.withdrawnAt)}`}.
          </li>
        ))}
      </ul>
    </div>
  )
}

/** @param {{ match: ViewMatch }} props */
export function PredictionBreakdown({ match }) {
  const { sources, trackRecord, trackRecordByMarket, statsLoading, generatedAt, slateDate } = useSlateContext()
  const grades = match.result?.tipResults
  // Selections this match offers the slip (open matches only), by market + pick. Not once it
  // has kicked off: the builder and the assistant refuse a started game (live 2026-12-14: the
  // details still offered "Add to accumulator" for games in play). Checked when opened.
  const [openedAt] = useState(() => Date.now())
  const started = hasStarted(match, openedAt, slateDate)
  const options = useMemo(() => {
    if (match.result || started || !slateDate || !match.sportKey) return new Map()
    return new Map(selectionOptions(match, match.sportKey, slateDate).map((o) => [`${o.market}|${o.pick}`, o]))
  }, [match, slateDate, started])
  /** @type {Record<string, number>} */
  const order = { expert: 0, market: 1, model: 2 }
  const rows = match.tips
    .map((t, i) => ({ t, i, kind: sourceKind(t.source) }))
    .filter(({ t }) => !t.retired) // the retired placeholder's picks were never predictions
    .sort((a, b) => (order[a.kind] ?? 3) - (order[b.kind] ?? 3) || a.i - b.i)
  return (
    <div className="breakdown">
      <SignalComparison match={match} />
      {rows.length === 0 ? <p className="muted breakdown-empty">No source has a prediction for this match.</p> : (
      <TableScroll className="table-scroll">
        <table className="data-table breakdown-table">
          <caption className="sr-only">All predictions for {match.home} vs {match.away}</caption>
          <thead>
            <tr>
              <th scope="col">Provider</th>
              <th scope="col">Type</th>
              <th scope="col">Market</th>
              <th scope="col">Pick</th>
              <th scope="col" className="ta-r">Odds</th>
              <th scope="col" className="ta-r"><abbr title="Expected value per unit staked">EV</abbr></th>
              <th scope="col" className="ta-r">Confidence</th>
              <th scope="col">Track record</th>
              <th scope="col">Result</th>
              <th scope="col"><span className="sr-only">Source link</span></th>
              {options.size > 0 && <th scope="col"><span className="sr-only">Accumulator</span></th>}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ t, i, kind }) => {
              // The source's record on this tip's market (2026-12-13: every row showed the
              // source's all-markets rate, 39 % for a SoccerVital correct score and for its
              // match-result pick, which hit 59 %); the all-markets rate, labelled, without one.
              const group = marketGroup(t, match.home, match.away)
              const src = t.source ?? ''
              const byMarket = /** @type {Record<string, Record<string, Record_> | undefined>} */ (trackRecordByMarket)
              const mr = byMarket?.[src]?.[group]
              const tr = mr?.settled ? mr : /** @type {Record<string, Record_ | undefined>} */ (trackRecord)[src]
              const name = sources[src]?.name ?? src
              const trNote = mr?.settled ? `${name} on ${group} tips` : `${name}, all markets: no ${group} tips graded yet`
              const link = tipLink(t, match, sources)
              return (
                <tr key={i}>
                  <td><SourceBadge id={t.source} withName /></td>
                  <td><KindTag kind={kind} /></td>
                  <td>{t.market}</td>
                  <td className="strong">{String(t.pick ?? '')}{isHighUncertainty(t.market) && <span className="tag-uncertain">High uncertainty</span>}{t.note && <span className="tip-note">{t.note}</span>}<TipSeen tip={t} kickoffUtc={match.kickoffUtc} /></td>
                  <td className="ta-r"><OddsDisplay odds={t.odds} kind={t.oddsKind} /></td>
                  <td className="ta-r"><TipEv tip={t} match={match} /></td>
                  <td className="ta-r num">{t.confidence != null ? `${t.confidence}/5` : <span className="muted">—</span>}</td>
                  <td className="num" title={tr?.settled ? trNote : undefined}>{tr?.settled ? <>{`${ratePct(tr)} (${nText(tr.settled)})`}{!mr?.settled && <span className="muted"> all markets</span>}</> : statsLoading ? <span className="muted" aria-busy="true">Loading…</span> : <span className="muted">No sample</span>}</td>
                  <td><GradeBadge grade={grades?.[i]} /></td>
                  <td>{link && <ExternalAnchor href={link.href} label={link.label} />}</td>
                  {options.size > 0 && <td><SlipToggle option={options.get(`${t.market}|${t.pick}`)} match={match} /></td>}
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableScroll>
      )}
      <TipChanges tips={/** @type {{ tipHistory?: SeenTip[] }} */ (match).tipHistory} />
      <p className="breakdown-foot">
        <Scale {...ICON} size={13} /> Retrieved {fmtDateTime(generatedAt)}. Confidence is shown only where it is calculated (model).
        Odds marked “fair” are the model’s own price, not a bookmaker’s.
        EV (expected value) compares a result pick’s price with the match probability shown above; with bookmaker prices it carries a 95% interval across bookmakers, and “+EV” means the whole interval is above zero. EV is an estimate, never a promise of profit. Track record is the provider’s settled hit rate over the retained window.
        {retiredNote(match.tips.length - rows.length)}
      </p>
    </div>
  )
}
