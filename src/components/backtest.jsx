// Backtesting dashboard (ENTERPRISE_PROGRESS.md, Phase 3): the stored track record filtered by
// sport, league, market, provider and date range, with hit rate and flat-stake yield
// (GET /api/backtest, scripts/lib/track-record.mjs). Filters live in the URL (bt_*), so a
// filtered view can be shared.
import { useEffect, useState } from 'react'
import { Panel, Figure, EmptyState, LoadingSkeleton, TableScroll } from './ui.jsx'
import './backtest.css'
import './cards.css'
import { Select } from './filters.jsx'
import { Plot } from './charts.jsx'
import { fetchJson } from '../lib/api.js'
import { fmtInt, fmtDayMonth } from '../lib/format.js'
import { sportMeta } from '../lib/catalog.js'
import { ciPct, nText, pctRange, ratePct, rateTone } from '../lib/analytics.js'

/**
 * @typedef {import('../../scripts/lib/track-record.mjs').BacktestFilters} BacktestFilters
 * @typedef {{ archive: 'ok' | 'none' | 'unavailable', archivedDays: number, windowFrom: string | null }} BacktestHistory
 * @typedef {ReturnType<typeof import('../../scripts/lib/track-record.mjs').backtestReport>
 *   & { windowDays?: number, history?: BacktestHistory }} BacktestReport what /api/backtest returns
 * @typedef {BacktestReport['bySource'][number]} BreakdownRow
 * @typedef {keyof typeof BT_PARAMS} FilterKey
 */

export const BT_PARAMS = { sport: 'bt_sport', league: 'bt_league', market: 'bt_market', source: 'bt_source', from: 'bt_from', to: 'bt_to' }
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * The backtest filters held in the URL; malformed dates are ignored.
 * @param {URLSearchParams} params
 * @returns {BacktestFilters}
 */
export function backtestFilters(params) {
  /** @type {BacktestFilters} */
  const out = {}
  for (const [k, p] of /** @type {Array<[FilterKey, string]>} */ (Object.entries(BT_PARAMS))) {
    const v = params.get(p)
    if (!v) continue
    if ((k === 'from' || k === 'to') && !DATE_RE.test(v)) continue
    out[k] = v
  }
  return out
}

export const backtestUrl = (/** @type {BacktestFilters} */ filters) => {
  const qs = new URLSearchParams(/** @type {Array<[string, string]>} */ (Object.entries(filters).filter(([, v]) => v)))
  const s = qs.toString()
  return `/api/backtest${s ? `?${s}` : ''}`
}

/** "+3.2%" / "−4.0%" for a proportion; '—' without one. */
export const yieldText = (/** @type {number | null | undefined} */ y) => (typeof y === 'number' && Number.isFinite(y) ? `${y > 0 ? '+' : y < 0 ? '−' : ''}${Math.abs(y * 100).toFixed(1)}%` : '—')
const unitsText = (/** @type {number | null | undefined} */ u) => (typeof u === 'number' && Number.isFinite(u) ? `${u > 0 ? '+' : u < 0 ? '−' : ''}${Math.abs(u).toFixed(2)} u` : '—')
const rateText = (/** @type {number | null | undefined} */ r) => (typeof r === 'number' && Number.isFinite(r) ? `${(r * 100).toFixed(1)}%` : '—')
/** @param {number[] | null | undefined} ci @param {(x: number) => string} f */
const rangeText = (ci, f) => (ci && ci.length === 2 ? `${f(ci[0] ?? 0)} to ${f(ci[1] ?? 0)}` : null)

/** "44–97%" for a hit rate's interval. @param {{ ci?: number[] | null }} r */
const hitRange = (r) => {
  const c = r.ci?.length === 2 ? ciPct({ ci: [r.ci[0] ?? 0, r.ci[1] ?? 0] }) : null
  return c ? pctRange(...c) : null
}

/** "3 Dec 2026" for a slate date (the archive can span years). @param {string} iso */
const dayText = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/**
 * Where the record comes from, in words: the retained slates, plus the archived days before
 * them when there are any. Null when the API did not say (an older response).
 * @param {BacktestReport} data
 */
export function historyText(data) {
  const h = data.history
  if (!h) return null
  const span = data.facets.from && data.facets.to ? `Graded predictions from ${dayText(data.facets.from)} to ${dayText(data.facets.to)}: ` : ''
  const window = `the last ${data.windowDays ?? 31} days`
  if (h.archive === 'unavailable') return `${span}${window} only. The archive of earlier days could not be read just now.`
  if (!h.archivedDays) return `${span}${window}. Earlier days join from the archive as they leave that window.`
  return `${span}${window}, and ${fmtInt(h.archivedDays)} earlier ${h.archivedDays === 1 ? 'day' : 'days'} from the archive, kept as they were last graded.`
}

/** "120 picks · 54.0% beat the close" @param {{ clvN: number, beatClose: number | null }} r */
export const clvNote = (r) => `${fmtInt(r.clvN)} ${r.clvN === 1 ? 'pick' : 'picks'} · ${rateText(r.beatClose)} beat the close`

/** @typedef {{ url?: string | null, status: 'loading' | 'ready' | 'error', data: BacktestReport | null }} BacktestState */

/** @param {BacktestFilters} filters @returns {BacktestState} */
function useBacktest(filters) {
  const url = backtestUrl(filters)
  const [state, setState] = useState(/** @type {BacktestState} */ ({ url: null, status: 'loading', data: null }))
  useEffect(() => {
    const ctrl = new AbortController()
    fetchJson(url, { signal: ctrl.signal })
      // The report as the API builds it (backtestReport); one without `overall` is an error.
      .then((raw) => {
        const d = /** @type {BacktestReport | null} */ (raw)
        if (!ctrl.signal.aborted) setState({ url, status: d?.overall ? 'ready' : 'error', data: d?.overall ? d : null })
      })
      .catch((/** @type {unknown} */ e) => { if (!(e && typeof e === 'object' && 'name' in e && e.name === 'AbortError')) setState({ url, status: 'error', data: null }) })
    return () => ctrl.abort()
  }, [url])
  return state.url === url ? state : { status: 'loading', data: null }
}

/**
 * Cumulative flat-stake profit over the days with a priced pick, with a units scale and its
 * numbers for screen readers. Days without a priced pick are left out: they drew a flat line
 * that read as breaking even (AN-2, 2026-12-22).
 * @param {{ daily: BacktestReport['daily'] }} props
 */
export function ProfitLine({ daily }) {
  const pts = daily.filter((d) => d.staked > 0)
  const first = pts[0]
  const last = pts[pts.length - 1]
  if (!first || !last) return <p className="muted chart-empty">No running profit to draw: none of these picks had a real price.</p>
  if (pts.length < 2) return <p className="muted chart-empty">The running profit needs at least two days with priced picks; there is one so far.</p>
  const ys = pts.map((d) => d.cumulative)
  const lo = Math.min(0, ...ys)
  const hi = Math.max(0, ...ys)
  const span = hi - lo || 1
  const x = (/** @type {number} */ i) => (i / (pts.length - 1)) * 100
  const y = (/** @type {number} */ v) => ((hi - v) / span) * 100
  const path = pts.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)},${y(d.cumulative).toFixed(2)}`).join(' ')
  // Zero is always labelled; the highest and lowest only where they do not sit on top of it.
  const ticks = [[y(0), '0 u'], ...[hi, lo].filter((v) => Math.abs(v) / span > 0.12).map((v) => [y(v), unitsText(v)])]
  return (
    <figure className="chart bt-profit">
      <Plot
        ticks={ticks}
        xLabels={[fmtDayMonth(first.date), fmtDayMonth(last.date)]}
        label={`Running profit at one unit per priced pick: ${unitsText(last.cumulative)} after ${pts.length} days with priced picks`}
      >
        <line x1="0" x2="100" y1={y(0)} y2={y(0)} className="zero" vectorEffect="non-scaling-stroke" />
        <path d={path} className={`line ${last.cumulative >= 0 ? 'line--pos' : 'line--neg'}`} vectorEffect="non-scaling-stroke" />
      </Plot>
      <table className="sr-only">
        <caption>Running profit by day</caption>
        <thead><tr><th scope="col">Day</th><th scope="col">Profit</th><th scope="col">Running total</th></tr></thead>
        <tbody>{pts.map((d) => <tr key={d.date}><th scope="row">{d.date}</th><td>{unitsText(d.profit)}</td><td>{unitsText(d.cumulative)}</td></tr>)}</tbody>
      </table>
    </figure>
  )
}

/**
 * One breakdown (by provider, market, league or sport) as a table of hit rate and yield.
 * `money` false leaves out the price columns, for a source that gives no prices.
 * @param {{ title: string, rows?: BreakdownRow[] | null, labelOf?: (key: string) => string, money?: boolean }} props
 */
export function BreakdownTable({ title, rows, labelOf = (k) => k, money = true }) {
  if (!rows?.length) return null
  return (
    <TableScroll className="table-scroll">
      {/* Without prices its three columns fit a phone as they are. */}
      <table className={`data-table bt-table ${money ? 'cards-table cards-table--figures' : ''}`}>
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Group</th>
            <th scope="col" className="ta-r">Graded</th>
            <th scope="col" className="ta-r">Hit rate (95%)</th>
            {money && <>
              <th scope="col" className="ta-r">Priced bets</th>
              <th scope="col" className="ta-r">Profit</th>
              <th scope="col" className="ta-r">Yield (95%)</th>
              <th scope="col" className="ta-r">Closing line</th>
            </>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th scope="row" className="card-first">{labelOf(r.key)}</th>
              <td className="num ta-r" data-label="Graded">{fmtInt(r.n)}{r.small && r.n > 0 && <span className="muted"> small</span>}</td>
              <td className="num ta-r" data-label="Hit rate (95%)">{r.hitRate == null ? '—' : ratePct({ settled: r.n, accuracy: r.hitRate * 100 })}{r.ci && <span className="value-range">{hitRange(r)}</span>}</td>
              {money && <>
                <td className="num ta-r" data-label="Priced bets">{fmtInt(r.staked)}</td>
                <td className="num ta-r" data-label="Profit">{r.staked ? unitsText(r.profit) : '—'}</td>
                <td className="num ta-r" data-label="Yield (95%)">{yieldText(r.yield)}{r.yieldCi && <span className="value-range">{rangeText(r.yieldCi, yieldText)}</span>}</td>
                <td className="num ta-r" data-label="Closing line">{yieldText(r.clv)}{r.clvN > 0 && <span className="value-range">{clvNote(r)}</span>}</td>
              </>}
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  )
}

/** Hit rate, yield, profit, closing line and counts of one record. @param {{ o: BacktestReport['overall'], runs?: { longest: number, current: number } | null }} props `runs`: one source's losing runs */
export function RecordFigures({ o, runs }) {
  return (
    <dl className="figures">
      <Figure label="Hit rate" value={o.hitRate == null ? '—' : ratePct({ settled: o.n, accuracy: o.hitRate * 100 })} note={`${nText(o.n)}${o.ci ? ` · 95% CI ${hitRange(o)}` : ''}`} tone={rateTone({ settled: o.n })} />
      <Figure label="Yield" value={yieldText(o.yield)} note={o.staked ? `${fmtInt(o.staked)} priced bets${o.yieldCi ? ` · 95% CI ${rangeText(o.yieldCi, yieldText)}` : ''}` : 'No priced picks'} tone={o.yieldCi ? ((o.yieldCi[0] ?? 0) > 0 ? 'won' : (o.yieldCi[1] ?? 0) < 0 ? 'lost' : undefined) : undefined} />
      <Figure label="Profit" value={o.staked ? unitsText(o.profit) : '—'} note="One unit per priced pick" />
      <Figure label="Closing line" value={yieldText(o.clv)} note={o.clvN ? clvNote(o) : 'No closing prices yet'} tone={o.clvN && !o.small ? ((o.clv ?? 0) > 0 ? 'won' : (o.clv ?? 0) < 0 ? 'lost' : undefined) : undefined} />
      <Figure label="Won · lost · void" value={`${fmtInt(o.won)} · ${fmtInt(o.lost)} · ${fmtInt(o.void)}`} />
      {runs && o.n > 0 && <Figure label="Longest losing run" value={fmtInt(runs.longest)} note={runs.current ? `Wrong in a row now: ${fmtInt(runs.current)}` : 'Its latest settled pick was right'} />}
    </dl>
  )
}

/**
 * @param {{ params: URLSearchParams, setParams: (patch: Record<string, string | null>) => void,
 *   sourcesMap?: Record<string, { name?: string } | undefined> }} props
 */
export function BacktestDashboard({ params, setParams, sourcesMap = {} }) {
  const filters = backtestFilters(params)
  const { status, data } = useBacktest(filters)
  const srcName = (/** @type {string} */ k) => sourcesMap[k]?.name || k
  const set = (/** @type {FilterKey} */ k) => (/** @type {string} */ v) => setParams({ [BT_PARAMS[k]]: v || null })
  const facets = data?.facets
  /** @param {string} anyLabel @param {string[]} [values] @param {(v: string) => string} [label] */
  const opts = (anyLabel, values = [], label = (v) => v) => [['', anyLabel], ...values.map((v) => [v, label(v)])]
  const active = Object.keys(filters).length > 0
  const o = data?.overall

  return (
    <Panel title="Backtest" id="backtest" meta="Every graded prediction in the stored history, filtered your way. Profit assumes one unit on each pick that had a real price.">
      <div className="toolbar bt-filters" role="group" aria-label="Backtest filters">
        <Select label="Sport" value={filters.sport ?? ''} options={opts('Any sport', facets?.sports, (k) => sportMeta(k).name)} onChange={set('sport')} />
        <Select label="League" value={filters.league ?? ''} options={opts('Any league', facets?.leagues)} onChange={set('league')} />
        <Select label="Market" value={filters.market ?? ''} options={opts('Any market', facets?.markets)} onChange={set('market')} />
        <Select label="Source" value={filters.source ?? ''} options={opts('Any source', facets?.sources, srcName)} onChange={set('source')} />
        <label className="bt-date">From <input type="date" value={filters.from ?? ''} min={facets?.from ?? undefined} max={filters.to ?? facets?.to ?? undefined} onChange={(e) => set('from')(e.target.value)} /></label>
        <label className="bt-date">To <input type="date" value={filters.to ?? ''} min={filters.from ?? facets?.from ?? undefined} max={facets?.to ?? undefined} onChange={(e) => set('to')(e.target.value)} /></label>
        {active && <button type="button" className="btn btn--ghost" onClick={() => setParams(Object.fromEntries(Object.values(BT_PARAMS).map((p) => [p, null])))}>Clear filters</button>}
      </div>

      {status === 'loading' && <LoadingSkeleton rows={4} label="Loading the backtest" />}
      {status === 'error' && <EmptyState title="The backtest needs live data">It is worked out on BetPredict's server, which cannot be reached right now.</EmptyState>}
      {status === 'ready' && o && !o.n && !o.void && <EmptyState title="No graded predictions match these filters">Widen the date range or clear a filter.</EmptyState>}
      {status === 'ready' && data && o && (o.n > 0 || o.void > 0) && (
        <>
          <RecordFigures o={o} />
          <ProfitLine daily={data.daily} />
          <div className="bt-grid">
            <BreakdownTable title="By source" rows={data.bySource} labelOf={srcName} />
            <BreakdownTable title="By market" rows={data.byMarket} />
            <BreakdownTable title="By league" rows={data.byLeague} />
            {!filters.sport && <BreakdownTable title="By sport" rows={data.bySport} labelOf={(k) => sportMeta(k).name} />}
          </div>
          {historyText(data) && <p className="note bt-history">{historyText(data)}</p>}
          <p className="note">
            Yield = profit ÷ priced bets, at the price published with each pick (a bookmaker&rsquo;s or one quoted by the source; the
            model&rsquo;s own fair price is never staked). Voids return the stake and are not counted. The ranges are 95% intervals: a yield
            range that includes 0% cannot tell an edge from luck. Closing line = the price taken against the margin-free bookmaker
            consensus just before kick-off, for result picks and over/under picks on the closing totals line that had a real price: above 0%
            the pick beat the price the market closed at.
            Past results do not predict future returns.
          </p>
        </>
      )}
    </Panel>
  )
}
