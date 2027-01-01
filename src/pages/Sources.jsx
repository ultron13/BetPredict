import { Panel, ExternalAnchor, ICON, TableScroll } from '../components/ui.jsx'
import { KindTag } from '../components/predictions.jsx'
import { sportMeta } from '../lib/catalog.js'
import { PROVIDERS } from '../lib/providers.js'
import { fmtDateShort, fmtDateTime, fmtAgo, fmtInt } from '../lib/format.js'
import { SMALL_SAMPLE, ciText, nText, pricedText, rateValue, sumRates, windowText } from '../lib/analytics.js'
import { DATA_SOURCES } from '../../shared/sources.mjs'
import { RECORD_PATH, recordName } from './SourceRecord.jsx'

export { ProviderStatus, providerRows } from '../components/ProviderStatus.jsx'
import { ProviderStatus, providerRows, ATTEMPTED } from '../components/ProviderStatus.jsx'
import '../components/cards.css'

/**
 * Which competitions' tipped matches a result source lists (I-03), over the 31-day window,
 * each fixture once. A match no source lists can never be settled.
 * @param {{ coverage?: ReturnType<typeof import('../../shared/coverage.mjs').settlementCoverage> | null, loading?: boolean }} props
 */
export function SettlementCoverage({ coverage, loading = false }) {
  // Still loading (live 2026-12-15: a slow /api/stats read as "not reported by this server").
  if (!coverage && loading) return <p className="muted panel-pad" role="status">Loading result coverage…</p>
  if (!coverage) return <p className="muted panel-pad">Result coverage could not be loaded.</p>
  const { totals, rows } = coverage
  return (
    <>
      <p className="panel-pad">
        {totals.noSource
          ? `${fmtInt(totals.noSource)} tipped ${totals.noSource === 1 ? 'match has' : 'matches have'} no result source: none of the sources in use (football-data.org's free plan; OpenLigaDB (Champions, Europa and Conference League); SoccerVital match pages; Statarea date pages (league matches only, when enabled); The Odds API for basketball and cricket when switched on) lists ${totals.noSource === 1 ? 'it' : 'them'}, so ${totals.noSource === 1 ? 'it' : 'they'} cannot be graded. ${fmtInt(totals.noSourceFinal)} ${totals.noSourceFinal === 1 ? 'is' : 'are'} 48 h past kick-off and shown as "No result source" instead of pending.`
          : 'Every tipped match is listed by a result source, or is still waiting for its first check.'}
      </p>
      <p className="panel-pad muted">
        {/* ODbL 1.0 attribution, as www.openligadb.de/lizenz asks (I-24). */}
        Data from OpenLigaDB, licensed under ODbL 1.0.{' '}
        <span lang="de">Daten von OpenLigaDB (<a href="https://www.openligadb.de" target="_blank" rel="noreferrer">www.openligadb.de</a>), lizenziert unter ODbL 1.0</span>
      </p>
      <TableScroll className="table-scroll">
        <table className="data-table cards-table cards-table--figures" aria-label="Result coverage per competition">
          <thead>
            <tr>
              <th scope="col">Sport</th>
              <th scope="col">Competition</th>
              <th scope="col" className="ta-r">Tipped</th>
              <th scope="col" className="ta-r">Settled</th>
              <th scope="col" className="ta-r">Listed, not settled yet</th>
              <th scope="col" className="ta-r">No result source</th>
              <th scope="col" className="ta-r">Not checked yet</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.sport}|${r.competition}`}>
                <td data-label="Sport">{sportMeta(r.sport).name || r.sport}</td>
                <th scope="row" className="card-first">{r.competition}</th>
                <td className="ta-r num" data-label="Tipped">{fmtInt(r.tipped)}</td>
                <td className="ta-r num" data-label="Settled">{fmtInt(r.settled)}</td>
                <td className="ta-r num" data-label="Listed, not settled yet">{fmtInt(r.listed)}</td>
                <td className="ta-r num" data-label="No result source">{fmtInt(r.noSource)}</td>
                <td className="ta-r num" data-label="Not checked yet">{fmtInt(r.unchecked)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </>
  )
}

/**
 * Credit for the data the model is fitted on (M-13). Only derived statistics are shown on the
 * site; the downloaded files stay private.
 */
export function ModelDataSources() {
  return (
    <>
      {DATA_SOURCES.map((d) => (
        <p key={d.id} className="panel-pad">
          <ExternalAnchor href={d.url} label={`Open ${d.name}`}>{d.name}</ExternalAnchor>
          {': '}football results and closing odds, used to fit and backtest the Dixon–Coles football model. BetPredict shows only statistics derived from them (fitted team strengths and probabilities), never the files.
        </p>
      ))}
    </>
  )
}

/**
 * How often a provider's graded picks won (S-2, 2026-12-22): every tip against the final score, as
 * in the match rows. A provider that gives no picks has no record to show.
 * @param {{ sources: string[], stats?: import('../hooks/useAppData.js').Stats | null, loading?: boolean }} props
 */
export function TrackRecord({ sources, stats, loading = false }) {
  if (!sources.length) return <span className="muted">Gives no picks</span>
  if (!stats) return <span className="muted">{loading ? 'Loading…' : 'Not available'}</span>
  const p = stats.predictions?.bySource
  const by = /** @type {Record<string, import('../lib/analytics.js').RateRow>} */ (p && Object.keys(p).length ? p : stats.bySource ?? {})
  const row = sumRates(sources.map((id) => by[id]))
  if (!row?.settled) return <span className="muted">No graded picks yet</span>
  const note = [row.settled < SMALL_SAMPLE ? 'Small sample' : `${nText(row.settled)} · ${ciText(row)}`, pricedText(row)].filter(Boolean)
  return <><strong className="num">{rateValue(row)}</strong>{note.map((t) => <span key={t} className="cell-note num">{t}</span>)}</>
}

/**
 * @param {{ slate: import('../../scripts/lib/slate.mjs').SlSlate, matches: import('../lib/matches.js').ViewMatch[], origin?: string | null,
 *   stats?: import('../hooks/useAppData.js').Stats | null, origins?: Record<string, string>, go?: (path: string, extra?: Record<string, string | null>) => void }} props
 */
export default function Sources({ slate, matches, origin, stats, origins, go }) {
  // No origin for the statistics yet: they are still loading (one is set when they load or fail).
  const statsLoading = Boolean(origins) && !origins?.stats
  const rows = providerRows(slate, matches)
  const reported = Boolean(slate?.ingest)
  return (
    <div className="page page--sources">
      <Panel
        title="Sources"
        meta={reported
          ? `The last update for ${fmtDateShort(slate.slateDate)} (finished ${fmtDateTime(/** @type {{ finishedAt?: string } | undefined} */ (slate.ingest)?.finishedAt)}).`
          : `No update status was kept for ${fmtDateShort(slate.slateDate)}. The counts below come from its matches.`}
      >
        <p className="muted">
          “Picks won” counts every graded pick against the final score. Sources tip different markets, and a correct score rarely
          hits, so it does not rank them: <a href="/analytics?level=prediction" onClick={go && ((e) => { e.preventDefault(); go('/analytics?level=prediction') })}>Performance compares match-result picks like for like</a>.
        </p>
        <TableScroll className="table-scroll">
          <table className="data-table cards-table">
            <thead>
              <tr>
                <th scope="col">Source</th>
                <th scope="col">Picks won, {windowText(stats)}</th>
                <th scope="col">Role</th>
                <th scope="col" style={{ minWidth: 240 }}>Supplies</th>
                <th scope="col">Status</th>
                <th scope="col" className="ta-r">Items this day</th>
                <th scope="col">Last attempt</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <th scope="row" className="strong card-first">
                    {p.url ? <ExternalAnchor href={p.url} label={`Open ${p.name}`}>{p.name}</ExternalAnchor> : p.name}
                  </th>
                  <td className="card-full" data-label="Picks won">
                    <TrackRecord sources={p.tipSources} stats={stats} loading={statsLoading} />
                    {p.tipSources.map((id) => (
                      <span key={id} className="cell-note">
                        {/* ext-link: at least 24 px high, as these links stack (WCAG 2.5.8). */}
                        <a className="ext-link" href={`${RECORD_PATH}?source=${id}`} onClick={go && ((e) => { e.preventDefault(); go(RECORD_PATH, { source: id }) })}>
                          {p.tipSources.length > 1 ? `${recordName(id)} record` : <span>Full record<span className="sr-only"> of {recordName(id)}</span></span>}
                        </a>
                      </span>
                    ))}
                  </td>
                  <td className="card-top"><KindTag kind={p.kind} /></td>
                  <td className="card-full" data-label="Supplies">{p.supplies}<span className="cell-note">{[p.sports, p.method].filter((x) => x !== '—').join(' · ')}</span></td>
                  <td className="card-top">
                    <ProviderStatus status={p.status} />
                    {p.error && <span className="cell-note">{p.error}</span>}
                    {p.note && <span className="cell-note">{p.note}</span>}
                  </td>
                  <td className="ta-r num" data-label="Items this day">{fmtInt(p.items)}</td>
                  <td className="num" data-label="Last attempt">{p.at && ATTEMPTED.has(p.status) ? fmtAgo(p.at) : <span className="muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </Panel>

      <Panel title="Result coverage" meta="Tipped matches over the last 31 days, each fixture once, by whether a result source lists them.">
        {/* Its terms (clause 7.1) ask for this. Outside SettlementCoverage, which can be empty. */}
        <p className="panel-pad muted">Football fixtures, results and match statistics include data provided by <a href="https://www.football-data.org" target="_blank" rel="noreferrer">football-data.org</a>.</p>
        <SettlementCoverage coverage={stats?.coverage} loading={statsLoading} />
      </Panel>

      <Panel title="Model data" meta="Historical results behind the BetPredict Model. They are not shown on any day's matches.">
        <ModelDataSources />
      </Panel>

      <div className="two-col">
        <Panel title="Where this page's data came from">
          <dl className="kv">
            <dt>Loaded from</dt>
            <dd>{origin === 'live' ? 'BetPredict, live' : origin === 'saved' ? 'Saved on this device (you are offline)' : 'A saved copy (live data cannot be reached)'}</dd>
            <dt>Last updated</dt>
            <dd>{fmtDateTime(slate.generatedAt)} <span className="muted">({fmtAgo(slate.generatedAt)})</span></dd>
            <dt>Kept for</dt>
            <dd>31 days for each day's matches.</dd>
          </dl>
        </Panel>
        <Panel title="What each kind of data means">
          <dl className="kv">
            <dt>From other sites</dt>
            <dd>Collected every hour from the sources in the table above that are switched on.</dd>
            <dt>Between updates</dt>
            <dd>You see what the last update collected.</dd>
            <dt>Saved copy</dt>
            <dd>Shown only when live data cannot be reached. It can be out of date.</dd>
            <dt>Made by BetPredict</dt>
            <dd>BetPredict Model probabilities and the expert-consensus summary. Neither is an external opinion. Football model probabilities appear only in leagues where the model beat the closing market in a backtest.</dd>
          </dl>
        </Panel>
      </div>
    </div>
  )
}
