// An opened match (iteration 150): what each source, the market and the model say, with expected
// value and statistics. Loaded apart from the main script, as soon as a match list is on the page
// (MatchRow.jsx), so opening a match does not wait for it.
import { useMemo, useState } from 'react'
import { Users, Sigma, Landmark, Scale, Plus, Check } from 'lucide-react'
import { ICON, ExternalAnchor, TableScroll, SectionHeading } from './ui.jsx'
import { NumbersLink } from './NumbersLink.jsx'
import { fmtDateTime } from '../lib/format.js'
import { nText, ratePct } from '../lib/analytics.js'
import { sourceKind, consensusProbability, marketGroup } from '../../shared/predictions.mjs'
import { isHighUncertainty, selectionOptions, hasStarted } from '../../shared/selections.mjs'
import { marketMove } from '../../shared/closing.mjs'
import { independentSources, MIN_PAIR_MATCHES } from '../../shared/aggregate.mjs'
import { useSlipContext } from '../hooks/useSlip.js'
import { SourceBadge, KindTag, GradeBadge, ProbabilityBar, OddsDisplay, outcomeName, useSlateContext } from './predictions.jsx'
import { TipEv, ModelProvenance, MarketValue, MarketMove } from './value.jsx'
import { MatchStats } from './MatchStats.jsx'
import { TipSeen } from './TipSeen.jsx'
import { YourCall } from './YourCall.jsx'
import './cards.css'

/**
 * @typedef {import('../lib/matches.js').ViewMatch} ViewMatch
 * @typedef {ViewMatch['consensus']} Consensus
 * @typedef {import('../../shared/predictions.mjs').Tip} Tip
 * @typedef {import('./TipSeen.jsx').SeenTip} SeenTip
 * @typedef {import('./predictions.jsx').Probs} Probs
 * @typedef {import('./predictions.jsx').SourceInfo} SourceInfo
 * @typedef {{ div: string, fitDate?: string | null, testSeason?: number | null, blend?: number | null, skill?: number | null, n?: number | null,
 *   intervals?: Record<string, [number, number]> | null, draws?: number | null }} ModelInfo
 * @typedef {{ settled?: number, accuracy?: number | null }} Record_
 */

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

/** Side-by-side comparison of expert votes, the market and the model. */
/** @param {{ match: ViewMatch, started?: boolean }} props */
export function SignalComparison({ match, started = false }) {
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
          <p className="muted">{marketMove(match) ? 'No current bookmaker prices for this match.' : 'No bookmaker prices for this match.'}</p>
        )}
        <MarketMove match={match} started={started || Boolean(match.result)} />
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
      <span aria-hidden="true">{on ? 'Added' : 'Add'}</span>
    </button>
  )
}

/** Footnote for hidden placeholder picks (B12 browser check: they were listed as model picks). */
/** @param {number} n */
const retiredNote = (n) => (n === 0 ? null
  : n === 1 ? ' One pick from the retired placeholder model is hidden: it was not a real prediction.'
    : ` ${n} picks from the retired placeholder model are hidden: they were not real predictions.`)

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
  // Only a model gives one; without any, the column would be empty.
  const confident = rows.some(({ t }) => t.confidence != null)
  return (
    <div className="breakdown">
      <SignalComparison match={match} started={started} />
      <YourCall key={match.id} match={match} started={started} model={modelProbs(match)} />
      {rows.length === 0 ? <p className="muted breakdown-empty">No source has a prediction for this match.</p> : (
      <TableScroll className="table-scroll">
        <table className="data-table breakdown-table cards-table">
          <caption className="sr-only">All predictions for {match.home} vs {match.away}</caption>
          <thead>
            <tr>
              <th scope="col">Source</th>
              <th scope="col">Type</th>
              <th scope="col">Market</th>
              <th scope="col">Pick</th>
              <th scope="col" className="ta-r">Odds</th>
              <th scope="col" className="ta-r"><abbr title="Expected value per unit staked">EV</abbr></th>
              {confident && <th scope="col" className="ta-r">Confidence</th>}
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
                  <td className="card-top"><SourceBadge id={t.source} withName /></td>
                  <td className="card-top"><KindTag kind={kind} /></td>
                  <td className="card-market">{t.market}</td>
                  <td className="strong card-full">{String(t.pick ?? '')}{isHighUncertainty(t.market) && <span className="tag-uncertain">High uncertainty</span>}{t.note && <span className="tip-note">{t.note}</span>}<TipSeen tip={t} kickoffUtc={match.kickoffUtc} /></td>
                  <td className="ta-r" data-label="Odds"><OddsDisplay odds={t.odds} kind={t.oddsKind} /></td>
                  <td className="ta-r" data-label="EV"><TipEv tip={t} match={match} /></td>
                  {confident && <td className="ta-r num" data-label="Confidence">{t.confidence != null ? `${t.confidence}/5` : <span className="muted">—</span>}</td>}
                  <td className="num" data-label="Track record" title={tr?.settled ? trNote : undefined}>{tr?.settled ? <>{`${ratePct(tr)} (${nText(tr.settled)})`}{!mr?.settled && <span className="muted"> all markets</span>}</> : statsLoading ? <span className="muted" aria-busy="true">Loading…</span> : <span className="muted">No sample</span>}</td>
                  <td><GradeBadge grade={grades?.[i]} /></td>
                  <td>{link && <ExternalAnchor href={link.href} label={link.label} />}</td>
                  {options.size > 0 && <td className="card-end"><SlipToggle option={options.get(`${t.market}|${t.pick}`)} match={match} /></td>}
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableScroll>
      )}
      <TipChanges tips={/** @type {{ tipHistory?: SeenTip[] }} */ (match).tipHistory} />
      <p className="breakdown-foot">
        <Scale {...ICON} size={13} />
        <span>
        Retrieved {fmtDateTime(generatedAt)}. {confident && 'Confidence is shown only where it is calculated (model). '}Odds marked “fair” are the model’s own price, not a bookmaker’s.
        EV (expected value) compares a result pick’s price with the match probability shown above; with bookmaker prices it carries a 95% interval across bookmakers, and “+EV” means the whole interval is above zero. EV is an estimate, never a promise of profit. Track record is the source’s hit rate over the last 31 days.{' '}
        <NumbersLink />
        {retiredNote(match.tips.length - rows.length)}
        </span>
      </p>
    </div>
  )
}

/** All of an opened match. @param {{ match: ViewMatch }} props */
export function MatchDetails({ match }) {
  return <><PredictionBreakdown match={match} /><MatchStats match={match} /></>
}
