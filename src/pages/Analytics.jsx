import { Info } from 'lucide-react'
import { Panel, Figure, EmptyState, ICON } from '../components/ui.jsx'
import { AccuracyBars, RollingLine } from '../components/charts.jsx'
import { toRows, rollingAccuracy, SMALL_SAMPLE } from '../lib/analytics.js'
import { fmtPct, fmtInt, fmtDateTime } from '../lib/format.js'
import { sportMeta } from '../lib/catalog.js'

const ROLL = 7

export default function Analytics({ stats, sourcesMap, params, setParams }) {
  const level = params.get('level') === 'prediction' ? 'prediction' : 'match'
  if (!stats) {
    return (
      <div className="page">
        <EmptyState title="No performance statistics available">
          Statistics come from the API or from <code>data/stats.json</code>, which the settlement run writes. Neither is available right now.
        </EmptyState>
      </div>
    )
  }
  const block = level === 'match' ? stats : stats.predictions
  const srcName = (k) => sourcesMap[k]?.name || k

  return (
    <div className="page page--analytics">
      <div className="toolbar">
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
            <Figure label="Hit rate" value={block.overall.settled ? fmtPct(block.overall.accuracy) : '—'} note={`n = ${fmtInt(block.overall.settled)} graded`} tone="lead" />
            <Figure label="Won" value={fmtInt(block.overall.won)} tone="won" />
            <Figure label="Lost" value={fmtInt(block.overall.lost)} tone="lost" />
            <Figure label="Void" value={fmtInt(block.overall.void)} note="Excluded from hit rate" />
            {level === 'match' && <Figure label="Pending" value={fmtInt(stats.pending)} note={`of ${fmtInt(stats.totalMatches)} matches`} />}
          </dl>

          <div className="analytics-grid">
            <Panel title="By provider" meta="Hit rate and won–lost record.">
              <AccuracyBars rows={toRows(block.bySource, srcName)} caption="Hit rate by provider" />
            </Panel>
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
        </>
      )}

      <p className="disclaimer-inline">
        <Info {...ICON} size={14} /> Hit rate = won ÷ (won + lost). Rows marked “small n” have fewer than {SMALL_SAMPLE} graded picks.
        Past accuracy does not predict future results. Window: last {stats.windowDays} days, computed {fmtDateTime(stats.updatedAt)}.
      </p>
    </div>
  )
}
