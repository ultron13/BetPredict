import { useEffect, useState } from 'react'
import { Info } from 'lucide-react'
import { Panel, Figure, EmptyState, ICON, LoadingSkeleton } from '../components/ui.jsx'
import { AccuracyBars } from '../components/AccuracyBars.jsx'
import { RollingLine, ReliabilityChart } from '../components/charts.jsx'
import { ProbabilityScores } from '../components/scores.jsx'
import { BacktestDashboard } from '../components/backtest.jsx'
import { toRows, rollingAccuracy, ciText, SMALL_SAMPLE, windowText, rateValue, rateTone, ratePct, pricedText } from '../lib/analytics.js'
import { fmtInt, fmtDateTime } from '../lib/format.js'
import { sportMeta } from '../lib/catalog.js'
import { fetchJson } from '../lib/api.js'

export const PERIODS = [7, 14, 31]

/** @typedef {import('../hooks/useAppData.js').Stats} Stats */
/** @typedef {{ days?: number | null, status: 'idle' | 'loading' | 'ready' | 'error', stats: Stats | null }} PeriodState */

/**
 * Stats for a shorter period come from the API; the full window is what the app already loaded.
 * @param {number} days @param {Stats | null | undefined} base
 * @returns {PeriodState}
 */
function usePeriodStats(days, base) {
  const [state, setState] = useState(/** @type {PeriodState} */ ({ days: null, status: 'idle', stats: null }))
  const full = !base || days >= (base.windowDays ?? 31)
  useEffect(() => {
    if (full) return undefined
    const ctrl = new AbortController()
    fetchJson(`/api/stats?days=${days}`, { signal: ctrl.signal })
      .then((raw) => {
        // The API's statistics (computeStats); one without `overall` is an error.
        const s = /** @type {Stats | null} */ (raw)
        if (!ctrl.signal.aborted) setState({ days, status: s?.overall ? 'ready' : 'error', stats: s?.overall ? s : null })
      })
      .catch((/** @type {unknown} */ e) => { if (!(e && typeof e === 'object' && 'name' in e && e.name === 'AbortError')) setState({ days, status: 'error', stats: null }) })
    return () => ctrl.abort()
  }, [days, full, base])
  if (full) return { status: 'ready', stats: base ?? null }
  return state.days === days ? state : { status: 'loading', stats: null }
}

const ROLL = 7

/**
 * @param {{ stats?: Stats | null, sourcesMap: import('../components/predictions.jsx').SlateCtx['sources'], params: URLSearchParams,
 *   setParams: (patch: Record<string, string | null>) => void, origins?: Record<string, string> }} props
 */
export default function Analytics({ stats: base, sourcesMap, params, setParams, origins }) {
  const level = params.get('level') === 'prediction' ? 'prediction' : 'match'
  const days = PERIODS.includes(Number(params.get('days'))) ? Number(params.get('days')) : 31
  const period = usePeriodStats(days, base)
  const stats = period.stats
  // No origin yet: the statistics are still loading (live 2026-12-15: a slow /api/stats read as
  // "No performance statistics available … Neither is available right now").
  // A page-level skeleton (it fills the screen, src/styles.css): a shorter one showed the footer,
  // which the loaded page then pushed off screen (CLS 0.18 on a phone, 2026-12-18).
  if (!base && origins && !origins.stats) return <div className="page"><LoadingSkeleton rows={5} label="Loading statistics" /></div>
  if (!base) {
    return (
      <div className="page">
        <EmptyState title="No performance statistics available">
          Statistics come from the API or from <code>data/stats.json</code>, which the settlement run writes. Neither is available right now.
        </EmptyState>
      </div>
    )
  }
  const periodPicker = (
    <div className="segmented" role="group" aria-label="Period">
      {PERIODS.map((d) => (
        <button key={d} type="button" aria-pressed={days === d} className={days === d ? 'is-on' : ''} onClick={() => setParams({ days: d === 31 ? null : String(d) })}>
          {d} days
        </button>
      ))}
    </div>
  )
  if (!stats) {
    return (
      <div className="page page--analytics">
        <div className="toolbar">{periodPicker}</div>
        {period.status === 'loading'
          ? <LoadingSkeleton rows={5} label={`Loading the last ${days} days`} />
          : <EmptyState title={`The ${days}-day view needs the live API`}>Shorter periods are computed by the BetPredict API, which is not reachable right now. The 31-day view still works.</EmptyState>}
      </div>
    )
  }
  const block = level === 'match' ? stats : stats.predictions
  // Each provider's match-result record (2026-12-13), when at least two providers have one.
  const resultBySource = (() => {
    const rows = Object.fromEntries(Object.entries(stats.predictions?.bySourceMarket ?? {})
      .map(([id, byM]) => /** @type {const} */ ([id, byM['Match Result'] ?? byM.Moneyline]))
      .filter(([, r]) => (r?.settled ?? 0) > 0))
    return Object.keys(rows).length > 1 ? rows : null
  })()
  const srcName = (/** @type {string} */ k) => sourcesMap[k]?.name || k
  // Each forecaster's calibrationReport (stats.scores is built by computeScores).
  const calibration = stats.scores?.calibration

  return (
    <div className="page page--analytics">
      <div className="toolbar">
        {periodPicker}
        <div className="segmented" role="group" aria-label="Accuracy level">
          <button type="button" aria-pressed={level === 'match'} className={level === 'match' ? 'is-on' : ''} onClick={() => setParams({ level: null })}>Match level</button>
          <button type="button" aria-pressed={level === 'prediction'} className={level === 'prediction' ? 'is-on' : ''} onClick={() => setParams({ level: 'prediction' })}>Individual predictions</button>
        </div>
        <p className="toolbar-note">
          {level === 'match'
            ? 'One graded headline pick per match — what each match card leads with.'
            : 'Every tip graded against the final score; repeated identical tips count once.'}
        </p>
      </div>

      {!block ? (
        <EmptyState title="No per-prediction grades yet">Per-prediction grades are recorded from the next settlement run onward.</EmptyState>
      ) : (
        <>
          <dl className="figures">
            <Figure label="Hit rate" value={rateValue(block.overall)} note={`n = ${fmtInt(block.overall.settled)} graded${block.overall.settled ? ` · ${block.overall.settled < SMALL_SAMPLE ? `${ratePct(block.overall)} · ` : ''}${ciText(block.overall)} · ${pricedText(block.overall) || 'No published prices to compare with'}` : ''}`} tone={rateTone(block.overall)} />
            <Figure label="Won" value={fmtInt(block.overall.won)} tone="won" />
            <Figure label="Lost" value={fmtInt(block.overall.lost)} tone="lost" />
            <Figure label="Void" value={fmtInt(block.overall.void)} note="Excluded from hit rate" />
            {level === 'match' && <Figure label="Pending" value={fmtInt(stats.pending)} note={`Tipped, no final score yet · of ${fmtInt(stats.totalMatches)} matches${stats.untipped ? `, ${fmtInt(stats.untipped)} with no tip` : ''}${stats.postponed ? `, ${fmtInt(stats.postponed)} postponed` : ''}`} />}
          </dl>

          <div className="analytics-grid">
            <Panel title="By provider" meta="Hit rate and won–lost record.">
              <AccuracyBars rows={toRows(block.bySource, srcName)} caption="Hit rate by provider" />
            </Panel>
            {level === 'prediction' && resultBySource && (
              <Panel title="By provider, match-result picks" meta="Like for like: the providers tip different markets, and a correct score rarely hits, so the overall rates above do not rank them.">
                <AccuracyBars rows={toRows(resultBySource, srcName)} caption="Hit rate by provider on match-result picks" />
              </Panel>
            )}
            <Panel title="By sport">
              <AccuracyBars rows={toRows(block.bySport, (k) => sportMeta(k).name)} caption="Hit rate by sport" />
            </Panel>
            <Panel title="By prediction type" meta="Market of the graded pick.">
              <AccuracyBars rows={toRows(block.byMarket)} caption="Hit rate by market" />
            </Panel>
            {level === 'match' && (
              <Panel title={`${ROLL}-day rolling hit rate`} meta="Headline picks; days without settled matches break the line.">
                <RollingLine points={rollingAccuracy(stats.daily, ROLL)} window={ROLL} />
              </Panel>
            )}
          </div>
          {level === 'match' && (
            <Panel title="Probability scores" meta="How good the probabilities were, not just the picks: proper scoring rules on the match result.">
              <ProbabilityScores scores={stats.scores} />
            </Panel>
          )}
          {level === 'match' && (
            <Panel title="Calibration" meta="When a forecaster says 70%, does it happen about 70% of the time? Closer to the diagonal is better." id="calibration">
              <div className="calib-grid">
                <ReliabilityChart report={calibration?.market} name="Market" />
                <ReliabilityChart report={calibration?.model} name="BetPredict Model" />
              </div>
            </Panel>
          )}
        </>
      )}

      <BacktestDashboard params={params} setParams={setParams} sourcesMap={sourcesMap} />

      <p className="disclaimer-inline">
        <Info {...ICON} size={14} /> Hit rate = won ÷ (won + lost). The range after each rate (and the thin line over each bar) is its 95% Wilson
        interval: the hit rates the record is consistent with. A hit rate alone does not show skill: picks at odds of 1.50 should win
        about 67% of the time anyway. “Odds implied” is that expected rate (the average of 1 ÷ odds, bookmaker margin included) for the picks that had a
        published price, beside how many of those same picks won. Telling a real 5-point difference from luck takes about 600 graded picks. Rows marked “small n” have fewer than {SMALL_SAMPLE} graded picks.
        Past accuracy does not predict future results. Window: last {stats.windowDays} days{stats.settledDays != null && stats.settledDays < stats.windowDays ? ` (graded picks on ${windowText(stats)} so far)` : ''}, computed {fmtDateTime(stats.updatedAt)}.
      </p>
    </div>
  )
}
