// One source's public record (iteration 131): what it got right and wrong, whether following it
// paid where it gave real prices, and its latest graded picks with when BetPredict first had each.
// From GET /api/source-record, the same graded picks the Performance page's backtest counts.
import { useEffect, useState } from 'react'
import { Panel, EmptyState, ErrorState, LoadingSkeleton, TableScroll } from '../components/ui.jsx'
import { NumbersLink } from '../components/NumbersLink.jsx'
import '../components/backtest.css'
import { Select } from '../components/filters.jsx'
import { GradeBadge, KindTag, OddsDisplay } from '../components/predictions.jsx'
import { TipSeen } from '../components/TipSeen.jsx'
import { BreakdownTable, ProfitLine, RecordFigures, historyText } from '../components/backtest.jsx'
import { fetchJson } from '../lib/api.js'
import { fmtDateShort, fmtInt } from '../lib/format.js'
import { SMALL_SAMPLE, ciPct, pctRange, ratePct } from '../lib/analytics.js'
import { sportMeta } from '../lib/catalog.js'
import { PROVIDERS } from '../lib/providers.js'

export const RECORD_PATH = '/source-record'
const TOP_LEAGUES = 10

/** The hand-collected sources share one row on Data sources, so each needs its own name here. @type {Record<string, string>} */
const CURATED = { fw: 'FootballWhispers', ds: 'DailySports', jb: 'JohnnyBet' }
/** Every source that gives picks, in Data sources' order. */
export const RECORD_SOURCES = PROVIDERS.flatMap((p) => p.tipSources.map((id) => ({ id, name: CURATED[id] ?? p.name, kind: p.kind })))
/** Data sources' link text: the source's name when a provider has several. @param {string} id */
export const recordName = (id) => RECORD_SOURCES.find((s) => s.id === id)?.name ?? id

/**
 * @typedef {import('../components/backtest.jsx').BacktestReport} BacktestReport
 * @typedef {{ date: string, sport: string, id: string, home: string | null, away: string | null, kickoffUtc: string | null, market: string | null,
 *   pick: string, odds: number | null, grade: string, score: string | null, firstSeenAt: string | null }} RecentPick
 * @typedef {BacktestReport & { source: string, recent: RecentPick[], runs?: { longest: number, current: number },
 *   chances?: ReturnType<typeof import('../../scripts/lib/track-record.mjs').sourceReport>['chances'] }} SourceReport what /api/source-record returns
 * @typedef {{ source: string | null, data?: SourceReport, error?: unknown }} Loaded
 * @typedef {(path: string, extra?: Record<string, string | null>) => void} Go
 */

/** @param {{ picks: RecentPick[], go?: Go }} props */
function RecentPicks({ picks, go }) {
  if (!picks.length) return <p className="muted">None of the days we still keep in full has a graded pick from this source.</p>
  return (
    <TableScroll className="table-scroll">
      <table className="data-table" aria-label="Latest graded picks">
        <thead>
          <tr>
            <th scope="col">Match</th>
            <th scope="col">Pick</th>
            <th scope="col">Result</th>
          </tr>
        </thead>
        <tbody>
          {picks.map((p) => {
            const to = { date: p.date, sport: p.sport, match: p.id }
            return (
              <tr key={`${p.date}|${p.sport}|${p.id}|${p.market}|${p.pick}`}>
                <th scope="row"><a href={`/predictions?${new URLSearchParams(to)}`} onClick={go && ((e) => { e.preventDefault(); go('/predictions', to) })}>{p.home} v {p.away}</a><span className="cell-note num">{fmtDateShort(p.date)}</span></th>
                <td>{p.pick}<span className="cell-note">{p.market}{p.odds != null && <> at <OddsDisplay odds={p.odds} /></>}</span><span className="cell-note"><TipSeen tip={{ source: '', firstSeenAt: p.firstSeenAt }} kickoffUtc={p.kickoffUtc} /></span></td>
                <td><GradeBadge grade={p.grade} />{p.score && <span className="cell-note num">{p.score}</span>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </TableScroll>
  )
}

/** @typedef {NonNullable<SourceReport['chances']>['bands'][number]} ChanceBand */
const whole = (/** @type {number} */ p) => `${Math.round(p * 100)}%`
const wonText = (/** @type {Omit<ChanceBand, 'from'>} */ c) => ratePct({ settled: c.n, won: c.won, lost: c.n - c.won, accuracy: c.rate * 100 })
const rangeOf = (/** @type {Omit<ChanceBand, 'from'>} */ c) => pctRange(...(ciPct({ ci: c.ci }) ?? [0, 0]))

/** What the overall figures say, in a sentence. @param {Omit<ChanceBand, 'from'>} c */
function verdict(c) {
  if (c.small) return `Too early to judge: with fewer than ${SMALL_SAMPLE} picks, luck decides most of this.`
  if (c.stated > c.ci[1]) return 'So far its picks have won less often than it says.'
  if (c.stated < c.ci[0]) return 'So far its picks have won more often than it says.'
  return 'That is close enough that luck could explain the difference.'
}

/** Do the source's own percentages come true (iteration 147)? @param {{ chances: NonNullable<SourceReport['chances']>, name: string }} props */
function StatedChances({ chances, name }) {
  const o = chances.overall
  if (!o) {
    return (
      <p className="muted">
        {chances.statesChance
          ? `${name} gives each pick a percentage. We started keeping them in December 2026, and none of those picks has a result yet.`
          : `${name} gives picks without saying how likely they are, so there is no percentage to check.`}
      </p>
    )
  }
  return (
    <>
      <p>
        On average {name} gave its picks a <strong className="num">{whole(o.stated)}</strong> chance, and{' '}
        <strong className="num">{fmtInt(o.won)} of {fmtInt(o.n)}</strong> won ({wonText(o)}; 95% interval {rangeOf(o)}). {verdict(o)}
      </p>
      <TableScroll className="table-scroll">
        <table className="data-table" aria-label="Stated chance against how often the picks won">
          <thead>
            <tr>
              <th scope="col">Chance it gave</th>
              <th scope="col" className="ta-r">Picks</th>
              <th scope="col" className="ta-r">Average</th>
              <th scope="col" className="ta-r">Won (95%)</th>
            </tr>
          </thead>
          <tbody>
            {chances.bands.map((b) => (
              <tr key={b.from}>
                <th scope="row" className="num">{pctRange(b.from, b.from + 9)}</th>
                <td className="num ta-r">{fmtInt(b.n)}{b.small && <span className="muted"> small</span>}</td>
                <td className="num ta-r">{whole(b.stated)}</td>
                <td className="num ta-r">{wonText(b)}<span className="value-range">{rangeOf(b)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
      <p className="note">If its percentages are right, the last two columns are close. The percentages are {name}&apos;s own, for the result it tipped; we only check them. Only picks made since we started keeping them, in December 2026, are counted.</p>
    </>
  )
}

/** @param {{ data: SourceReport, name: string, go?: Go }} props */
function Report({ data, name, go }) {
  const o = data.overall
  const money = o.priced > 0 || o.clvN > 0
  if (!o.n && !o.void) return <EmptyState title={`No graded picks from ${name} yet`}>Its record starts when the first match it tipped has a final score.</EmptyState>
  return (
    <>
      <Panel title="Overall" meta={historyText(data)}>
        <RecordFigures o={o} runs={data.runs} />
        {o.small && <p className="note"><strong>Too early to judge.</strong> {name} has {fmtInt(o.n)} graded {o.n === 1 ? 'pick' : 'picks'}. With fewer than {SMALL_SAMPLE}, luck decides most of the hit rate.</p>}
        {o.staked > 0 ? <ProfitLine daily={data.daily} /> : <p className="note">None of its picks came with a price we could check, so there is no profit or yield to show, only how often it was right.</p>}
        <p className="note">
          A high hit rate does not mean a source makes money: short-priced favourites win often and pay little. The ranges are 95%
          intervals, so the true figure could be anywhere inside them. Past results do not predict future ones.
        </p>
        {data.runs && o.n > 0 && (
          <p className="note">
            The losing run counts wrong picks in a row, by kick-off time, leaving void ones out. Picks that start together are put in a
            fixed order that ignores their results. Long runs happen to good sources too, and one never means a win is due.
          </p>
        )}
      </Panel>
      {/* Absent from an answer cached before iteration 147. */}
      {data.chances && <Panel id="chances" title="Do its percentages come true?"><StatedChances chances={data.chances} name={name} /></Panel>}
      <Panel title="Latest graded picks" meta={data.recent.length ? `The last ${fmtInt(data.recent.length)}, newest first, wrong ones included.` : undefined}><RecentPicks picks={data.recent} go={go} /></Panel>
      <Panel title="Where its picks were" meta="The same record, split up. Small groups say little.">
        <div className="bt-grid">
          <BreakdownTable title="By market" rows={data.byMarket} money={money} />
          {data.bySport.length > 1 && <BreakdownTable title="By sport" rows={data.bySport} labelOf={(k) => sportMeta(k).name} money={money} />}
          <BreakdownTable title={data.byLeague.length > TOP_LEAGUES ? `By league: the ${TOP_LEAGUES} with the most picks, of ${fmtInt(data.byLeague.length)}` : 'By league'} rows={data.byLeague.slice(0, TOP_LEAGUES)} money={money} />
        </div>
      </Panel>
    </>
  )
}

/** @param {{ params?: URLSearchParams, go?: Go }} props */
export default function SourceRecord({ params, go }) {
  const asked = params?.get('source') ?? null
  const source = RECORD_SOURCES.find((s) => s.id === asked) ?? null
  const id = source?.id ?? null
  const [loaded, setLoaded] = useState(/** @type {Loaded} */ ({ source: null }))
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!id) return undefined
    const ctrl = new AbortController()
    fetchJson(`/api/source-record?source=${id}`, { signal: ctrl.signal })
      .then((raw) => {
        const data = /** @type {SourceReport | null} */ (raw)
        if (!data?.overall) throw new Error('The record came back empty.')
        if (!ctrl.signal.aborted) setLoaded({ source: id, data })
      })
      .catch((/** @type {unknown} */ error) => { if (!ctrl.signal.aborted) setLoaded({ source: id, error }) })
    return () => ctrl.abort()
  }, [id, attempt])
  const state = loaded.source === id ? loaded : null
  const link = (/** @type {string} */ path, /** @type {string} */ text) => <a href={path} onClick={go && ((e) => { e.preventDefault(); go(path) })}>{text}</a>

  return (
    <div className="page">
      <Panel title={source ? source.name : 'Choose a source'} actions={source && <KindTag kind={source.kind} />}>
        {asked && !source && <p role="status">We don&apos;t know a source called &ldquo;{asked.slice(0, 40)}&rdquo;.</p>}
        <div className="toolbar">
          <Select label="Source" value={id ?? ''} options={[...(id ? [] : [['', 'Choose…']]), ...RECORD_SOURCES.map((s) => [s.id, s.name])]} onChange={(/** @type {string} */ v) => v && go?.(RECORD_PATH, { source: v })} />
        </div>
        <p className="note">
          Every pick is graded against the final score, the wrong ones too: see {link('/how-we-grade', 'How we grade')}. Sources tip
          different markets, so their hit rates are not a ranking; {link('/analytics', 'Performance')} compares them. <NumbersLink />
        </p>
      </Panel>
      {source && !state && <LoadingSkeleton rows={8} label={`Loading ${source.name}'s record`} />}
      {source && state?.error !== undefined && <ErrorState title="The record could not be loaded" error={/** @type {{ details?: unknown[] } | null} */ (state.error)} onRetry={() => { setLoaded({ source: null }); setAttempt((n) => n + 1) }} />}
      {source && state?.data && <Report data={state.data} name={source.name} go={go} />}
    </div>
  )
}
