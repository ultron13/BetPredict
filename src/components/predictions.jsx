// Prediction presentation components. Pure: everything is computed upstream in
// shared/predictions.mjs and src/lib/matches.js.
import { createContext, useContext, useMemo, useState } from 'react'
import {
  CircleCheck, CircleX, CircleMinus, Clock, Hourglass, CalendarClock, Split, Users, Bot, Landmark, User, Scale, Plus, Check, Banknote, CircleSlash, CalendarX,
} from 'lucide-react'
import { ICON, ExternalAnchor, TableScroll, SectionHeading } from './ui.jsx'
import { fmtOdds, fmtProb, fmtDateTime, fmtDateShort } from '../lib/format.js'
import { FDUK_DIVISIONS } from '../../shared/models/fduk-names.mjs'
import { isHighUncertainty } from '../../shared/slip.mjs'
import { nText } from '../lib/analytics.js'
import { ODDS_KIND_LABEL, KIND_LABEL } from '../lib/catalog.js'
import { OUTCOME_LABEL, sourceKind, consensusProbability, marketGroup, pickOutcome } from '../../shared/predictions.mjs'
import { tipValue, valueAt, evText } from '../../shared/value.mjs'
import { selectionOptions, hasStarted } from '../../shared/slip.mjs'
import { independentSources, MIN_PAIR_MATCHES } from '../../shared/aggregate.mjs'
import { useSlipContext } from '../hooks/useSlip.js'

/** Slate-wide context: source registry, track records, retrieval time. */
export const SlateContext = createContext({ sources: {}, trackRecord: {}, trackRecordByMarket: {}, dependence: null, consensusModel: null, generatedAt: null, slateDate: null })
export const useSlateContext = () => useContext(SlateContext)

const KIND_ICON = { expert: User, market: Landmark, model: Bot, fixtures: CalendarClock }

export function SourceBadge({ id, withName = false }) {
  const { sources } = useSlateContext()
  const s = sources[id] || { short: id?.slice(0, 2).toUpperCase() || '?', name: id, color: '#8a94a6' }
  const kind = sourceKind(id)
  return (
    <span className={`src-badge src-badge--${kind}`} title={`${s.name} — ${KIND_LABEL[kind]}`}>
      <span className="src-swatch" style={{ background: s.color }} aria-hidden="true" />
      <span className="src-short">{withName ? s.name : s.short}</span>
      {!withName && <span className="sr-only">{s.name}</span>}
    </span>
  )
}

export function KindTag({ kind }) {
  const Icon = KIND_ICON[kind] || User
  return (
    <span className={`kind-tag kind-tag--${kind}`}>
      <Icon {...ICON} size={13} />
      {KIND_LABEL[kind] || kind}
    </span>
  )
}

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

export function ResultBadge({ status, score, compact = false, label }) {
  const meta = STATUS_META[status] || STATUS_META.awaiting
  return (
    <span className={`result-badge result-badge--${status}`}>
      <meta.Icon {...ICON} size={14} />
      <span className={compact ? 'sr-only' : undefined}>{label || meta.label}</span>
      {score && <span className="num result-score">{score}</span>}
    </span>
  )
}

/** Per-tip grade from the settlement ledger. */
export function GradeBadge({ grade }) {
  if (!grade) return <span className="muted">—</span>
  return <ResultBadge status={grade} />
}

export function ProbabilityBar({ probs, source, draws, home, away, compact = false }) {
  if (!probs) return <span className="muted prob-none"><span>Model unavailable</span> · no bookmaker prices</span>
  const showDraw = draws && probs.draw > 0
  const segs = [
    ['home', probs.home, home],
    ...(showDraw ? [['draw', probs.draw, 'Draw']] : []),
    ['away', probs.away, away],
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

export function OddsDisplay({ odds, kind }) {
  if (!Number.isFinite(odds)) return <span className="odds odds--none" title="No odds published by this source">—</span>
  return (
    <span className={`odds odds--${kind}`} title={ODDS_KIND_LABEL[kind] || 'Odds'}>
      <span className="num">{fmtOdds(odds)}</span>
      {(kind === 'model-fair' || kind === 'estimate') && <span className="odds-kind">{kind === 'estimate' ? 'est.' : 'fair'}</span>}
    </span>
  )
}

const outcomeName = (o, home, away) => (o === 'home' ? home : o === 'away' ? away : o === 'draw' ? 'Draw' : '—')

/** "≈ 1.5 independent" for n agreeing sources when the sources' dependence has been measured. */
export function useIndependent(n) {
  const rho = useSlateContext().dependence?.rho ?? null
  return independentSources(n, rho)
}

/** Compact agreement indicator. Never counts the model or market as an expert vote. */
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
        <span className="num">{max}/{c.n}</span> {outcomeName(c.outcome, home, away)}
        {indep != null && <span className="cons-indep num" title="These sources often pick alike, so together they count as fewer independent opinions."> (≈ {indep} independent)</span>}
      </span>
    )
  }
  return (
    <span className="cons-wrap">
      {body}
      {c.marketDisagrees && <span className="cons-flag" title="Bookmaker favourite differs from the expert consensus"><Landmark {...ICON} size={13} />Market differs</span>}
      {c.modelDisagrees && <span className="cons-flag" title="BetPredict Model backs a different outcome"><Bot {...ICON} size={13} />Model differs</span>}
    </span>
  )
}

/** What agreement among several sources is worth: the agreement-not-probability note, and "≈ n independent". */
export function IndependenceNote({ consensus: c }) {
  const dep = useSlateContext().dependence
  const lead = c.outcome ? c.counts[c.outcome] : null
  const indep = independentSources(lead ?? c.n, dep?.rho ?? null)
  return (
    <p className="note">
      Agreement is not a probability{lead ? `: ${lead} of ${c.n} sources agreeing does not mean a ${Math.round((lead / c.n) * 100)}% chance` : ''}.{' '}
      {indep != null
        ? <>These sources pick alike (measured over {dep.matchesUsed} matches), so {lead ?? c.n} of them count as about <strong className="num">{indep}</strong> independent opinions.</>
        : <>How alike these sources pick is not measured yet (it needs {dep?.minPair ?? MIN_PAIR_MATCHES} matches that two sources both picked), so treat them as fewer than {c.n} independent opinions.</>}
    </p>
  )
}

/**
 * The market price updated by the expert picks (A10): shown only when there is a market price,
 * an expert pick and a measured favourite hit rate; otherwise nothing.
 */
export function ConsensusProbability({ match }) {
  const { consensusModel, dependence, sources } = useSlateContext()
  const r = consensusProbability(match, match.consensus, consensusModel, dependence?.rho ?? null)
  if (!r) return null
  const keys = Object.keys(r.prob)
  const label = (k) => outcomeName(k, match.home, match.away)
  const line = (p) => keys.map((k) => `${label(k)} ${Math.round(p[k] * 100)}%`).join(' · ')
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
export function frequencyCounts(values, total = 10) {
  const sum = values.reduce((a, b) => a + b, 0)
  if (!(sum > 0)) return values.map(() => 0)
  const exact = values.map((v) => (v / sum) * total)
  const counts = exact.map(Math.floor)
  let left = total - counts.reduce((a, b) => a + b, 0)
  const order = exact.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1])
  for (const [, i] of order) { if (left <= 0) break; counts[i]++; left-- }
  return counts
}

/** 1X2 (or 1-2) probabilities as ten marks and a sentence: "Out of 10 matches like this: …". */
export function FrequencyGrid({ probs, draws, home, away }) {
  if (!probs) return null
  const showDraw = draws && probs.draw > 0
  const parts = [['home', probs.home, `${home} win`], ...(showDraw ? [['draw', probs.draw, 'draw']] : []), ['away', probs.away, `${away} win`]]
  const counts = frequencyCounts(parts.map(([, p]) => p))
  const phrase = parts.map(([, p, name], i) => `${name} ${counts[i] === 0 && p > 0 ? 'under 1' : counts[i]}`).join(', ')
  return (
    <div className="freq">
      <div className="freq-marks" aria-hidden="true">
        {parts.flatMap(([k], i) => Array.from({ length: counts[i] }, (_, j) => <span key={`${k}${j}`} className={`freq-mark freq-mark--${k}`} />))}
      </div>
      <p className="freq-text">Out of 10 matches like this: {phrase}.</p>
    </div>
  )
}

/** The model's own probabilities: the headline ones when it leads, else its stored forecast. */
export function modelProbs(match) {
  if (match.probsSource === 'model' && match.probs) return match.probs
  const v = match.modelInfo && match.forecasts?.model?.probs
  if (!Array.isArray(v)) return null
  return v.length === 3 ? { home: v[0], draw: v[1], away: v[2] } : { home: v[0], draw: 0, away: v[1] }
}

const seasonLabel = (y) => (Number.isInteger(y) ? `${y}/${String((y + 1) % 100).padStart(2, '0')}` : null)

/**
 * Where a model forecast comes from (M-13): the fit, the backtest that let it on the site, and
 * the data credit.
 */
export function ModelProvenance({ info }) {
  const league = FDUK_DIVISIONS[info.div] ?? info.div
  const season = seasonLabel(info.testSeason)
  return (
    <p className="note model-provenance">
      {info.blend
        ? <>A {Math.round(info.blend * 100)}/{Math.round((1 - info.blend) * 100)} blend of the market and a Dixon–Coles model fitted to {league} results up to {fmtDateShort(info.fitDate)}.</>
        : <>Dixon–Coles model fitted to {league} results up to {fmtDateShort(info.fitDate)}.</>}
      {Number.isFinite(info.skill) && season && <> {info.blend ? 'The blend' : 'It'} beat the closing market in a {season} backtest ({info.n} matches; log-loss skill {(info.skill * 100).toFixed(1)}%).</>}
      {' '}Data: <a href="https://www.football-data.co.uk" target="_blank" rel="noreferrer">football-data.co.uk</a>.
    </p>
  )
}

const VERDICT = {
  positive: { label: '+EV', cls: 'is-pos', note: 'positive across the whole 95 % interval' },
  negative: { label: '−EV', cls: 'is-neg', note: 'negative across the whole 95 % interval' },
  uncertain: { label: 'Unclear', cls: 'is-unc', note: 'the 95 % interval spans zero' },
  unrated: { label: 'No interval', cls: 'is-unr', note: 'no interval: too few bookmakers or a model probability' },
}
const pctText = (p) => `${(p * 100).toFixed(1)}%`
const rangeText = (iv, fmt) => (iv ? `${fmt(iv[0])} to ${fmt(iv[1])}` : null)

/** EV of one price with its interval and verdict badge; a dash without a value. */
export function EvCell({ value }) {
  if (!value) return <span className="muted">—</span>
  const v = VERDICT[value.verdict]
  const iv = rangeText(value.evInterval, evText)
  const title = `Expected value ${evText(value.ev)} per unit staked${iv ? ` (95 % interval ${iv})` : ''}; ${v.note}. Win probability ${pctText(value.p)} against ${pctText(value.implied)} implied by the price.`
  return (
    <span className="ev-cell" title={title}>
      <span className="num">{evText(value.ev)}</span>
      <span className={`ev-badge ${v.cls}`}>{v.label}</span>
      <span className="sr-only">{title}</span>
    </span>
  )
}

/**
 * The best price on offer for each outcome against the market's margin-free probability:
 * implied vs estimated probability (with the 95 % interval across bookmakers), fair odds and EV.
 */
export function MarketValue({ match }) {
  const { market, probs, home, away } = match
  const outcomes = match.draws ? ['home', 'draw', 'away'] : ['home', 'away']
  const rows = outcomes.map((k) => {
    const best = market?.best?.[k]
    const v = best && probs ? valueAt({ p: probs[k], odds: best.price, interval: market?.intervals?.[k] ?? null }) : null
    return { k, best, v }
  }).filter((r) => r.v)
  if (!rows.length) return null
  return (
    <div className="market-value">
      <table className="mini-table value-table">
        <caption className="sr-only">Best price value for {home} vs {away}</caption>
        <thead>
          <tr>
            <th scope="col">Outcome</th>
            <th scope="col" className="ta-r">Best price</th>
            <th scope="col" className="ta-r">Implied</th>
            <th scope="col" className="ta-r">Estimate (95 %)</th>
            <th scope="col" className="ta-r">Fair odds</th>
            <th scope="col" className="ta-r">EV</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ k, best, v }) => (
            <tr key={k}>
              <th scope="row">{outcomeName(k, home, away)}</th>
              <td className="num ta-r" title={best.book}>{fmtOdds(best.price)}<span className="value-book">{best.book}</span></td>
              <td className="num ta-r">{pctText(v.implied)}</td>
              <td className="num ta-r">{pctText(v.p)}{v.probInterval && <span className="value-range">{rangeText(v.probInterval, pctText)}</span>}</td>
              <td className="num ta-r">{fmtOdds(v.fairOdds)}</td>
              <td className="ta-r"><EvCell value={v} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">
        EV is the average return per unit staked at the best price if the margin-free consensus is right.
        The range is a 95 % interval across {market?.intervalBooks ? `${market.intervalBooks} bookmakers` : 'the bookmakers'}; +EV only when the whole range is above zero.
        An estimate, not a guarantee.
      </p>
    </div>
  )
}

/** Side-by-side comparison of expert votes, the market and the model. */
export function SignalComparison({ match }) {
  const { consensus: c, home, away, probs, probsSource } = match
  const pct = (k) => (c.n ? Math.round((c.counts[k] / c.n) * 100) : 0)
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
        <SectionHeading className="signal-title"><Bot {...ICON} size={14} /> BetPredict Model</SectionHeading>
        {c.model ? (
          <>
            <p>Backs <strong>{outcomeName(c.model, home, away)}</strong>{c.modelDisagrees && <span className="cons-flag">differs</span>}</p>
            {modelProbs(match) && <ProbabilityBar probs={modelProbs(match)} source="model" draws={match.draws} home={home} away={away} compact />}
            {modelProbs(match) && <FrequencyGrid probs={modelProbs(match)} draws={match.draws} home={home} away={away} />}
            {match.modelInfo && <ModelProvenance info={match.modelInfo} />}
          </>
        ) : (
          <p className="muted">Model unavailable: no fitted model yet.</p>
        )}
      </div>
    </div>
  )
}

function tipLink(tip, match, sources) {
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return null } }
  const src = sources[tip.source]
  if (src?.url && match.link && host(match.link) === host(src.url)) return { href: match.link, label: `Open this match on ${src.name}` }
  if (src?.url) return { href: src.url, label: `Open ${src.name}` }
  return null
}

/** Every prediction for a match, grouped by provenance. */
/** Add / remove one prediction on the user's accumulator. Renders nothing without a slip. */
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
const retiredNote = (n) => (n === 0 ? null
  : n === 1 ? ' One pick from the retired placeholder model is hidden: it was not a real prediction.'
    : ` ${n} picks from the retired placeholder model are hidden: they were not real predictions.`)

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
              const mr = trackRecordByMarket?.[t.source]?.[group]
              const tr = mr?.settled ? mr : trackRecord[t.source]
              const trNote = mr?.settled ? `${sources[t.source]?.name ?? t.source} on ${group} tips` : `${sources[t.source]?.name ?? t.source}, all markets: no ${group} tips graded yet`
              const link = tipLink(t, match, sources)
              // EV only for a real price (a bookmaker's or a quoted one), never the model's own fair price.
              const value = ['bookmaker', 'quoted'].includes(t.oddsKind) ? tipValue(t, match, pickOutcome(t, match.home, match.away)) : null
              return (
                <tr key={i}>
                  <td><SourceBadge id={t.source} withName /></td>
                  <td><KindTag kind={kind} /></td>
                  <td>{t.market}</td>
                  <td className="strong">{t.pick}{isHighUncertainty(t.market) && <span className="tag-uncertain">High uncertainty</span>}{t.note && <span className="tip-note">{t.note}</span>}</td>
                  <td className="ta-r"><OddsDisplay odds={t.odds} kind={t.oddsKind} /></td>
                  <td className="ta-r"><EvCell value={value} /></td>
                  <td className="ta-r num">{t.confidence != null ? `${t.confidence}/5` : <span className="muted">—</span>}</td>
                  <td className="num" title={tr?.settled ? trNote : undefined}>{tr?.settled ? <>{`${tr.accuracy}% (${nText(tr.settled)})`}{!mr?.settled && <span className="muted"> all markets</span>}</> : statsLoading ? <span className="muted" aria-busy="true">Loading…</span> : <span className="muted">No sample</span>}</td>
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
      <p className="breakdown-foot">
        <Scale {...ICON} size={13} /> Retrieved {fmtDateTime(generatedAt)}. Confidence is shown only where it is calculated (model).
        Odds marked “fair” are the model’s own price, not a bookmaker’s.
        EV (expected value) compares a result pick’s price with the match probability shown above; with bookmaker prices it carries a 95 % interval across bookmakers, and “+EV” means the whole interval is above zero. EV is an estimate, never a promise of profit. Track record is the provider’s settled hit rate over the retained window.
        {retiredNote(match.tips.length - rows.length)}
      </p>
    </div>
  )
}
