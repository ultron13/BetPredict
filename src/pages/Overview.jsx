/** @typedef {import('../lib/matches.js').ViewMatch} ViewMatch */
/** @typedef {import('../hooks/useAppData.js').Stats} Stats */
/** @typedef {import('../hooks/useAppData.js').DateList} DateList */
import { ArrowUpRight } from 'lucide-react'
import { Panel, Figure, EmptyState, ICON } from '../components/ui.jsx'
import { AccuracyBars } from '../components/AccuracyBars.jsx'
import { ResultBadge, SourceBadge, ConsensusIndicator, useSlateContext } from '../components/predictions.jsx'
import { ProviderStatus, providerRows } from '../components/ProviderStatus.jsx'
import { slateKpis, countedMatches } from '../lib/matches.js'
import { toRows, recentlySettled, ciText, nText, windowText, ratePct, rateValue, rateTone, pricedText, SMALL_SAMPLE } from '../lib/analytics.js'
import { fmtInt, fmtDateTime, fmtAgo } from '../lib/format.js'
import { sportMeta } from '../lib/catalog.js'
import { TopPicksPanel, QuickActions, YourBetsPanel, FeaturedAccaPanel, ConsensusPanel } from '../components/dashboard.jsx'
import { FollowingPanel } from '../components/follow.jsx'
import { RgNotice } from '../components/rg.jsx'

/**
 * @param {{ matches: ViewMatch[], allMatches?: ViewMatch[], slate: import('../../scripts/lib/slate.mjs').SlSlate, stats: Stats | null,
 *   dates?: DateList, sourcesMap: import('../components/predictions.jsx').SlateCtx['sources'], go: (path: string, params?: Record<string, string>) => void,
 *   onAsk?: () => void, origins?: Record<string, string> }} props
 */
export default function Overview({ matches, allMatches = matches, slate, stats, dates = [], sourcesMap, go, onAsk, origins }) {
  // Games the record counts on another day are left out of the figures, as on Results (live
  // 2026-12-14: "Matches 121 · 70 more have no tip" beside a day of 116 and 66).
  const row = dates.find((d) => d.date === slate.slateDate)
  const k = slateKpis(countedMatches(matches, row))
  // Today's finished games are not listed (owner, 2026-12-08), but they are counted: the
  // Settled tile read "0 · 0 won · 0 lost" on every today's Overview (2026-12-12).
  const all = countedMatches(allMatches, row)
  const done = slateKpis(all)
  const elsewhere = allMatches.length - all.length
  const hiddenSettled = done.settled - k.settled
  const o = stats?.overall
  const { statsLoading } = useSlateContext()
  // While the statistics load, the note keeps the room of a typical one (hidden), so the tile
  // does not grow a line when it arrives (CLS 0.09 at 375 px, live 2026-12-14); it said "No
  // settled sample yet" then, and when the statistics could not be loaded, which was not true.
  const hitNote = o?.settled
    ? `${nText(o.settled)} · ${o.settled < SMALL_SAMPLE ? `${ratePct(o)} of` : `${o.won} of ${o.settled}`} graded headline picks · ${ciText(o)} · ${pricedText(o) || 'No published prices to compare with'}`
    : statsLoading
      ? <><span className="is-placeholder" aria-hidden="true">n = 517 · 279 of 517 graded headline picks · 95% CI 50–58% · Priced picks: 215 of 389 won, odds implied 55%</span><span className="sr-only">Loading the record</span></>
      : origins?.stats === 'unavailable' ? 'Statistics could not be loaded' : 'No settled sample yet'
  // The accuracy panels too said "No settled predictions" while the statistics loaded (2026-12-15).
  const barsEmpty = statsLoading ? 'Loading the record…' : origins?.stats === 'unavailable' ? 'Statistics could not be loaded.' : undefined
  const settledRecent = recentlySettled(matches, 6)
  const expertMatches = matches.filter((m) => m.consensus.n > 0).slice(0, 8)
  // Most recently updated first; providers with no run on this slate last.
  const providers = providerRows(slate, matches).sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')))

  return (
    <div className="page page--overview">
      <TopPicksPanel matches={matches} date={slate.slateDate} go={go} />

      <FollowingPanel matches={allMatches} go={go} />

      {/* One line, opening to the full tiles (O-3): they were the first thing on the page. */}
      <details className="chart-table">
        <summary>{fmtInt(k.matches)} matches · {fmtInt(k.predictions)} predictions · {fmtInt(k.upcoming)} upcoming · {fmtInt(done.settled)} settled · show all figures</summary>
        <dl className="figures">
          <Figure label="Matches" value={fmtInt(k.matches)} note={`${slate.sports.length} sport${slate.sports.length === 1 ? "" : "s"} on this slate${elsewhere ? ` · ${fmtInt(elsewhere)} more counted on another day` : ''}`} />
          <Figure label="Predictions" value={fmtInt(k.predictions)} note={`${fmtInt(k.external)} from external providers`} />
          <Figure label="Upcoming" value={fmtInt(k.upcoming)} note={k.awaitingTipped ? `${fmtInt(k.awaitingTipped)} more tipped ${k.awaitingTipped === 1 ? 'match has' : 'matches have'} kicked off, awaiting a result` : 'Not started yet'} />
          <Figure label="Settled" value={fmtInt(done.settled)} note={`${done.won} won · ${done.lost} lost · ${done.void} void`} />
          {/* Same meaning as Results: tipped and not yet graded. Untipped matches are named apart. */}
          {/* Nothing tipped reads as such, and one untipped match "has" (live 2026-12-15, Thu 17 Dec). */}
          <Figure label="Pending" value={fmtInt(k.pending - k.untipped)} note={k.untipped && k.pending - k.untipped === 0
            ? `Nothing tipped · ${fmtInt(k.untipped)} ${k.untipped === 1 ? 'match has' : 'matches have'} no tip`
            : `Tipped, no final score yet${k.untipped ? ` · ${fmtInt(k.untipped)} more ${k.untipped === 1 ? 'has' : 'have'} no tip` : ''}`} />
          <Figure
            label={`Hit rate, ${windowText(stats)}`}
            value={rateValue(o)}
            note={hitNote}
            tone={rateTone(o)}
          />
        </dl>
      </details>

      <QuickActions go={go} onAsk={onAsk} />

      <div className="overview-grid">
        <YourBetsPanel slate={slate} go={go} />
        <FeaturedAccaPanel slate={slate} stats={stats} go={go} />
        <ConsensusPanel matches={matches} go={go} />

        <Panel title="Where experts weigh in" meta={`${fmtInt(matches.filter((m) => m.consensus.n > 0).length)} matches with an external match-result verdict`}
          actions={<button type="button" className="btn btn--ghost" onClick={() => go('/insights')}>Compare all</button>}
        >
          {expertMatches.length ? (
            <ul className="compact-list">
              {expertMatches.map((m) => (
                <li key={`${m.sportKey}:${m.id}`}>
                  <span className="compact-match">{m.home} <span className="muted">v</span> {m.away}</span>
                  <ConsensusIndicator consensus={m.consensus} home={m.home} away={m.away} />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No expert verdicts on this slate">{matches.some((m) => (m.tips ?? []).some((t) => t.source === 'model' && !t.retired)) ? 'Only the model has picks for these matches.' : 'No expert source has given a match-result verdict on this slate yet.'}</EmptyState>
          )}
        </Panel>

        <Panel
          title="Accuracy by source"
          meta="Headline picks graded over the retained window. Void and pending excluded."
          className="span-2"
          actions={<button type="button" className="btn btn--ghost" onClick={() => go('/analytics')}>Performance <ArrowUpRight {...ICON} size={14} /></button>}
        >
          <AccuracyBars rows={toRows(stats?.bySource, (key) => sourcesMap[key]?.name || key)} caption="Hit rate by source" empty={barsEmpty} />
        </Panel>

        <Panel title="Recently updated sources" meta={`Each provider's last run for ${slate.slateDate}, newest first`} actions={<button type="button" className="btn btn--ghost" onClick={() => go('/sources')}>Details</button>}>
          <ul className="sync-list">
            {providers.map((p) => (
              <li key={p.id}>
                <span className="sync-who"><span className="sync-name">{p.name}</span> <ProviderStatus status={p.status} /></span>
                <span className="num muted">{p.items != null ? fmtInt(p.items) : '—'}</span>
                <span className="muted sync-at">{p.at ? <time dateTime={p.at} title={fmtDateTime(p.at)}>{fmtAgo(p.at)}</time> : p.status === 'unrecorded' ? '—' : 'not run'}</span>
              </li>
            ))}
          </ul>
        </Panel>

        {/* Two short panels beside the tall list above (O-7: they left holes in the grid). */}
        <div className="overview-stack">
          <Panel title="Accuracy by sport" meta="Headline picks, retained window.">
            <AccuracyBars rows={toRows(stats?.bySport, (key) => sportMeta(key).name)} caption="Hit rate by sport" empty={barsEmpty} />
          </Panel>

          <Panel title="Recently settled" meta="Latest results written to the ledger for this slate">
            {settledRecent.length ? (
              <ul className="compact-list">
                {settledRecent.map((m) => (
                  <li key={`${m.sportKey}:${m.id}`}>
                    <span className="compact-match">{m.home} <span className="muted">v</span> {m.away}</span>
                    <span className="compact-meta">
                      <SourceBadge id={m.result?.tip?.source} />
                      <ResultBadge status={m.status} score={m.result?.score} />
                      <span className="muted">{fmtDateTime(m.result?.settledAt)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : hiddenSettled > 0 ? (
              <EmptyState
                title="Finished games are on Results"
                action={<button type="button" className="btn" onClick={() => go('/results')}>Open Results &amp; history</button>}
              >
                {hiddenSettled} game{hiddenSettled === 1 ? '' : 's'} on this slate {hiddenSettled === 1 ? 'has' : 'have'} finished. Today's pages list upcoming games only.
              </EmptyState>
            ) : (
              <EmptyState title="Nothing settled on this slate yet">Results are graded by the daily settlement run once final scores are published.</EmptyState>
            )}
          </Panel>
        </div>
      </div>
      <RgNotice go={go} />
    </div>
  )
}
