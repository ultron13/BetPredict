// BetPredict's own accumulators: legs chosen from the slate's expert and model
// predictions (see shared/accumulators.mjs), summarised by AI, graded from the ledger.
import { slateZone, zonedToUtc, addDays } from '../../shared/dates.mjs'
import { useId, useMemo, useRef, useState } from 'react'
import { Copy, Check, Sparkles, Info, Calculator, Ticket } from 'lucide-react'
import { ACCA_SIZES, ACCA_DEFAULT_SIZE, TICKETS_PER_SIZE, gradeAccumulator, oneIn, TIER_LABEL, probFromLabel, hasModelOn, shownTier } from '../../shared/accumulators.mjs'
import { riskBand } from '../../shared/acca-math.mjs'
import { COPY_NOTE } from '../../shared/selections.mjs'
import { RgLink, RgNotice } from '../components/rg.jsx'
import { useSlipContext } from '../hooks/useSlip.js'
import { useFocusAfter } from '../hooks/useFocusAfter.js'
import { Panel, EmptyState, ErrorState, LoadingSkeleton, ICON, AccuracyText, TableScroll } from '../components/ui.jsx'
import { NumbersLink } from '../components/NumbersLink.jsx'
import { SourceBadge, ResultBadge } from '../components/predictions.jsx'
import { sportMeta } from '../lib/catalog.js'
import { fmtDateShort, fmtDateTime, fmtKickoff, fmtInt, slateToday } from '../lib/format.js'
import { useFmtOdds } from '../hooks/useOddsFormat.js'
import { storedText, shortfallText } from '../lib/ticketText.js'
import { legStart, legDate } from '../lib/matches.js'
import { legsAsShown } from '../lib/legsShown.js'
import { SMALL_SAMPLE, ratePct } from '../lib/analytics.js'

/**
 * A ticket as the slate stores it: built (ticketEntry) or short of legs, with the AI summary
 * fields the run adds (scripts/lib/acca-ai.mjs) and `legacy` for the retired placeholder model.
 * @typedef {{ id: string, size: number, ticket?: number, status: string, legs: Leg[], label?: string,
 *   combinedProb?: number | null, fairOdds?: number | null, markets?: Record<string, number>, sports?: Record<string, number>,
 *   expertLegs?: number, agreeLegs?: number, unestimatedLegs?: number, ticketsBuilt?: number, reason?: string, qualifying?: number,
 *   legacy?: boolean, ai?: { summary?: string, model?: string } | null, aiSkipped?: boolean, aiPending?: boolean }} Ticket
 * @typedef {{ id: string, batch: number, days: string[], builtAt: string, matches: number, newMatches?: number, tickets?: Ticket[],
 *   ai?: { status?: string, note?: string, retriedAt?: string } }} MixedBatch `ai`: the batch's summary run (iteration 76); none on a batch posted before
 * @typedef {import('../../scripts/lib/slate.mjs').SlSlate} Slate
 * @typedef {(path: string) => void} Go
 */


export const chanceText = (/** @type {number} */ p) => {
  const pct = p * 100
  return `${pct >= 1 ? pct.toFixed(1) : pct.toPrecision(2)}% (${oneIn(p)})`
}

/** A chance can be shown only for a current ticket whose every leg has an estimate. */
export const hasChance = (/** @type {Pick<Ticket, 'legacy' | 'combinedProb'>} */ acca) => !acca.legacy && (acca.combinedProb ?? 0) > 0

/** Plain-text list of the selections, for pasting into a betting slip or a note. */
/**
 * The ticket as plain text to paste into a bookmaker's search. It names the ticket's day, and
 * on a mixed ticket (legs over three days, I-21) each leg's day: pasted, the text had no date.
 * @param {Ticket} acca @param {string | null} [slateDate]
 * @param {Parameters<typeof legsAsShown>[1]} [slates]
 */
export function selectionsText(acca, slateDate = null, slates = []) {
  const mixed = acca.legs.some((l) => l.date)
  const { legs } = legsAsShown(acca.legs, slates)
  return [
    `BetPredict ${acca.size}-selection accumulator${acca.ticket ? `, number ${acca.ticket}` : ''}${slateDate ? ` · ${fmtDateShort(slateDate)}` : ''}${hasChance(acca) && acca.combinedProb != null ? ` — estimated chance ${oneIn(acca.combinedProb)}` : ''}`,
    ...legs.map((l, i) => `${i + 1}. ${mixed && (l.date ?? slateDate) ? `${fmtDateShort(l.date ?? slateDate)}: ` : ''}${l.home} v ${l.away}: ${l.market} — ${String(l.pick ?? '')}`),
    COPY_NOTE,
  ].join('\n')
}

/** @param {{ acca: Ticket, slateDate: string, slates: Parameters<typeof legsAsShown>[1] }} props */
function CopySelections({ acca, slateDate, slates }) {
  const [msg, setMsg] = useState('')
  const copy = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard')
      await navigator.clipboard.writeText(selectionsText(acca, slateDate, slates))
      setMsg('Selections copied')
    } catch {
      setMsg('Copy is not available here')
    }
  }
  const done = msg === 'Selections copied'
  return (
    <>
      <button type="button" className="btn" onClick={copy}>
        {done ? <Check {...ICON} /> : <Copy {...ICON} />} {done ? 'Copied' : 'Copy selections'}
      </button>
      <span className="sr-only" role="status" aria-live="polite">{msg}</span>
      {msg && !done && <span className="acca-note">{msg}</span>}
    </>
  )
}

/**
 * Sports in a ticket, e.g. "⚽ Football 3 · 🏒 Ice Hockey 2".
 * @param {{ sports?: Record<string, number> }} props
 */
function SportMix({ sports }) {
  if (!sports) return null
  return (
    <ul className="acca-mix acca-sports" aria-label="Sport mix">
      {Object.entries(sports).map(([key, n]) => {
        const { Icon, name } = sportMeta(key)
        return <li key={key}><Icon {...ICON} size={12} aria-hidden="true" /> {name} <span className="num">×{n}</span></li>
      })}
    </ul>
  )
}

/** @param {{ markets?: Record<string, number> }} props */
function MarketMix({ markets }) {
  if (!markets) return null
  return (
    <ul className="acca-mix" aria-label="Market mix">
      {Object.entries(markets).map(([g, n]) => <li key={g}>{g} <span className="num">×{n}</span></li>)}
    </ul>
  )
}

export { accaToSlipLegs } from '../lib/accaLegs.js'
import { accaToSlipLegs } from '../lib/accaLegs.js'
import MatchCombos from '../components/MatchCombos.jsx'
import CalendarButton from '../components/CalendarButton.jsx'
import { legMatches } from '../lib/calendar.js'
import ShareTicket from '../components/ShareTicket.jsx'
import { SyncProblem } from '../components/SyncNotice.jsx'
import TicketsPosted, { postedTickets } from '../components/TicketsPosted.jsx'
import NoticeSwitch from '../components/NoticeSwitch.jsx'
import { useMixed } from '../hooks/useMixed.js'
import { MIXED_TICKETS_PER_SIZE } from '../../shared/mixed.mjs'
import { COMBO_MATCHES } from '../../shared/match-combos.mjs'
import { DaySwitch } from '../components/DaySwitch.jsx'
import './accumulators.css'


export { legStart } // kept here for callers of the page module

/** @typedef {import('../../shared/accumulators.mjs').Leg} Leg a ticket's leg as the slate stores it */

/**
 * Why a ticket's AI summary is not there yet. When the run recorded that the free daily
 * allowance is used up (live 2026-12-13: "Check back shortly" stood for five hours), say so and
 * when it comes back: the allowance resets at midnight UTC, shown in the viewer's clock. Missing
 * summaries are retried only while the slate's day lasts in the slate's zone
 * (`fillSummaries`), so when the reset comes after that day ends the summary will not come.
 */
/**
 * @param {unknown} meta the run's AI record ({ note, retriedAt })
 * @param {string} [timeZone] the viewer's zone
 * @param {{ slateDate?: string, zone?: string }} [opts]
 */
export function aiPendingText(meta, timeZone, { slateDate, zone = slateZone() } = {}) {
  const m = meta && typeof meta === 'object' ? /** @type {{ note?: unknown, retriedAt?: unknown }} */ (meta) : {}
  if (!/allowance/i.test(typeof m.note === 'string' ? m.note : '')) return 'The AI summary is still being written. Check back shortly.'
  const at = Date.parse(typeof m.retriedAt === 'string' ? m.retriedAt : '')
  const from = Number.isFinite(at) ? at : Date.now()
  const reset = Math.floor(from / 86_400_000) * 86_400_000 + 86_400_000
  const clock = new Date(reset).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...(timeZone ? { timeZone } : {}) })
  const dayEnd = slateDate ? Date.parse(zonedToUtc(addDays(slateDate, 1), '00:00', zone) ?? '') : NaN
  if (Number.isFinite(dayEnd) && reset >= dayEnd) {
    return `No AI summary for this accumulator: the free AI allowance ran out today and resets at ${clock} (midnight UTC), after this day's accumulators stop being summarised.`
  }
  return `The AI summary is waiting: today's free AI allowance is used up. It resets at ${clock} (midnight UTC), and the summary is written on the next run after that.`
}

/**
 * Why a ticket has no AI summary: one line, not the box a summary gets (A-4, 2026-12-22).
 * @param {Ticket} acca @param {Slate} slate @param {MixedBatch | null} batch
 */
function noSummaryText(acca, slate, batch) {
  if (acca.legacy) return 'AI summary not shown: it was written from the retired placeholder model\'s numbers.'
  if (acca.aiSkipped) return batch ? 'No AI summary for this accumulator (mixed summaries are written for No. 1 of the smallest sizes).' : 'No AI summary for this accumulator (summaries are written for No. 1 of each size).'
  if (acca.aiPending) return aiPendingText(batch ? batch.ai : slate.accumulatorsMeta?.ai, undefined, { slateDate: slate.slateDate })
  if (batch && !batch.ai) return 'This mixed accumulator was posted before mixed accumulators were summarised by the AI.'
  if (slate.accumulatorsMeta?.provisional) return 'AI summary not written yet: it comes with the final accumulators, posted at midnight (Johannesburg time).'
  return 'No AI summary was generated for this accumulator.'
}

/**
 * `batch`: the mixed batch the ticket belongs to (I-21), whose AI record says how its summaries went.
 * @param {{ acca: Ticket, slate: Slate, go?: Go, others?: Map<string, Slate> | null, batch?: MixedBatch | null }} props
 */
export function AccumulatorCard({ acca, slate, go, others = null, batch = null }) {
  const fmtOdds = useFmtOdds()
  const grade = useMemo(() => gradeAccumulator(acca, slate), [acca, slate])
  // `others`: the other days' slates by date (a mixed ticket's legs).
  const slates = useMemo(() => [slate, ...(others?.values ? [...others.values()] : [])], [slate, others])
  const slip = useSlipContext()
  const hasModel = useMemo(() => hasModelOn(slates), [slates])
  const shown = useMemo(() => legsAsShown(acca.legs, slates), [acca.legs, slates])
  const ticketName = acca.ticket ? ` · no. ${acca.ticket}` : ''
  const name = `BetPredict ${acca.size}-selection${ticketName} · ${fmtDateShort(slate.slateDate)}`
  const chance = hasChance(acca)
  // Already tracked: a placed bet with exactly these selections.
  const slipLegs = useMemo(() => accaToSlipLegs(acca, slate, others), [acca, slate, others])
  const keys = slipLegs.map((l) => l.key).sort().join('|')
  const tracked = slip?.saved.some((s) => s.placedAt && s.legs.map((l) => l.key).sort().join('|') === keys)
  // A mixed ticket's later days load after the page (live 2026-12-14: a click in the first
  // seconds tracked 4 of 6 legs); a leg not found yet is never tracked as a shorter bet.
  const missing = acca.legs.length - slipLegs.length
  const focusAfter = useFocusAfter()
  const viewRef = useRef(/** @type {HTMLButtonElement | null} */ (null))
  const trackedId = useId()
  const [tried, setTried] = useState(false) // tracked from this ticket: say here if it is not saved
  const openInBuilder = () => {
    slip?.loadLegs(slipLegs, `BetPredict ${acca.size}-selection${ticketName}`)
    go?.('/builder')
  }
  return (
    <article className="acca" aria-label={`${acca.size}-selection accumulator${acca.ticket ? `, number ${acca.ticket}` : ''}`}>
      <header className="acca-head">
        <div>
          <h2 className="acca-title">{acca.size}-selection accumulator{acca.ticket ? <span className="acca-ticket-no"> · No. {acca.ticket}</span> : null}</h2>
          <p className="acca-sub">{acca.label ? `${storedText(acca.label)} · ` : ''}{chance && acca.combinedProb != null ? `Estimated chance ${riskBand(acca.combinedProb)?.label ?? ''}` : 'Chance band not available'} · every selection must win</p>
        </div>
        <div className="acca-status">
          <ResultBadge status={grade.status} />
          <span className="acca-progress num">{grade.won} won · {grade.lost} lost{grade.void ? ` · ${grade.void} void` : ''} · {grade.pending} pending{grade.postponed ? ` (${grade.postponed} postponed)` : ''}{grade.noSource ? ` (${grade.noSource} with no result source: ${grade.noSource === 1 ? 'it' : 'they'} cannot be graded)` : ''}</span>
        </div>
      </header>

      {acca.legacy && (
        <p className="acca-legacy" role="note">
          Built with the retired placeholder model, whose probabilities were not real predictions. Its estimated chance, fair odds,
          per-selection chances and AI summary are not shown; the selections and their results are kept as a record.
        </p>
      )}
      <dl className="acca-figures">
        <div><dt>Estimated chance</dt><dd className="num">{chance && acca.combinedProb != null ? chanceText(acca.combinedProb) : 'Not available'}</dd></div>
        <div><dt>Fair odds</dt><dd className="num">{chance && acca.fairOdds ? fmtOdds(acca.fairOdds) : 'Not available'}</dd></div>
        <div><dt>Expert-backed selections</dt><dd className="num">{acca.expertLegs} of {acca.size}</dd></div>
        <div><dt>Expert and model agree</dt><dd className="num">{acca.legacy ? '—' : hasModel ? `${acca.agreeLegs} of ${acca.size}` : 'No model yet'}</dd></div>
      </dl>
      {!acca.legacy && (acca.unestimatedLegs ?? 0) > 0 && (
        <p className="acca-note-line muted">
          {acca.unestimatedLegs} of {acca.size} selections are expert picks with no probability estimate, so the accumulator&apos;s chance is not shown rather than guessed.
        </p>
      )}
      {shown.repeats > 0 && (
        <p className="acca-note-line muted" role="note">
          {shown.repeats === 1 ? '1 match has' : `${shown.repeats} matches have`} more than one selection: two listings of one game were joined after the accumulator was posted. Selections from the same match are linked, so they tend to win or lose together.
        </p>
      )}
      <SportMix sports={acca.sports} />
      <MarketMix markets={acca.markets} />

      {!acca.legacy && acca.ai?.summary ? (
        <section className="acca-ai" aria-label="AI summary">
          <p className="acca-ai-label"><Sparkles {...ICON} size={14} /> AI summary{acca.ai.model ? ` · ${acca.ai.model}` : ''}</p>
          <p>{acca.ai.summary}</p>
        </section>
      ) : <p className="acca-note-line muted">{noSummaryText(acca, slate, batch)}</p>}

      <div className="acca-actions">
        <CopySelections acca={acca} slateDate={slate.slateDate} slates={slates} />
        {/* Provisional tickets still change: a link could open another one. */}
        {(batch || !slate.accumulatorsMeta?.provisional) && (
          <ShareTicket key={acca.id} ticket={{ date: slate.slateDate, size: acca.size, ticket: acca.ticket ?? 1, batch: batch?.batch ?? null }} />
        )}
        {slip && <button type="button" className="btn" disabled={missing > 0} aria-describedby={missing > 0 ? `track-wait-${acca.size}-${acca.ticket ?? 1}` : undefined} onClick={openInBuilder}><Calculator {...ICON} /> Open in builder</button>}
        {slip && !tracked && (
          <button type="button" className="btn" disabled={missing > 0} aria-describedby={missing > 0 ? `track-wait-${acca.size}-${acca.ticket ?? 1}` : undefined} onClick={() => { focusAfter(() => viewRef.current); setTried(true); slip.track(slipLegs, name, { source: 'betpredict' }) }}>
            <Ticket {...ICON} /> Track as placed
          </button>
        )}
        {slip && missing > 0 && (
          <span className="muted" id={`track-wait-${acca.size}-${acca.ticket ?? 1}`}>
            {missing} of {acca.size} selections are not found yet on their day&apos;s predictions, so the accumulator cannot be opened or tracked whole.
          </span>
        )}
        {slip && tracked && (
          <span className="acca-tracked">
            <Ticket {...ICON} size={14} /> <span id={trackedId}>Tracked</span>
            {go && <button ref={viewRef} aria-describedby={trackedId} type="button" className="btn btn--ghost" onClick={() => go('/tracker')}>View in Bet tracker</button>}
          </span>
        )}
      </div>
      {tried && slip && <SyncProblem slipApi={slip} />}

      <TableScroll className="table-wrap">
        <table className="data-table acca-legs">
          <caption className="sr-only">Selections in the {acca.size}-selection accumulator</caption>
          <thead>
            <tr>
              <th scope="col" className="ta-r">#</th><th scope="col">Match</th><th scope="col">Kick-off</th><th scope="col">Selection</th>
              <th scope="col">Backed by</th><th scope="col" className="ta-r">Est. chance</th><th scope="col">Result</th>
            </tr>
          </thead>
          <tbody>
            {shown.legs.map((l, i) => {
              const { Icon, name } = sportMeta(l.sport)
              return (
                <tr key={`${l.sport}|${l.matchId}`}>
                  <td className="ta-r num muted">{i + 1}</td>
                  <td><span className="acca-sport"><Icon {...ICON} size={14} /><span className="sr-only">{name}</span></span> {l.home} v {l.away}</td>
                  <td className="num">{(() => {
                    // The day in the viewer's zone: a late leg is tomorrow in Tokyo though the slate's today.
                    const start = legStart(l, slates)
                    const day = legDate(l, start)
                    return `${day && day !== slate.slateDate ? `${fmtDateShort(day)} ` : ''}${fmtKickoff({ ...l, kickoffUtc: start }) || 'TBC'}`
                  })()}</td>
                  <td><span className="muted">{l.market}:</span> <strong>{String(l.pick ?? '')}</strong></td>
                  <td>
                    {(() => {
                      // A retired placeholder model's backing is not evidence; show the experts only.
                      const backers = acca.legacy ? l.backers.filter((b) => b !== 'model') : l.backers
                      const tier = acca.legacy ? (backers.length ? 'Expert only' : 'Retired model only') : TIER_LABEL[shownTier(l.tier, l.backers)]
                      return <><span className="acca-backers">{backers.map((b) => <SourceBadge key={b} id={b} />)}</span><span className="acca-tier">{tier}</span></>
                    })()}
                  </td>
                  <td className="ta-r num">{acca.legacy || typeof l.prob !== 'number' || !Number.isFinite(l.prob) ? <span className="muted" title="No probability estimate">—</span> : <>{Math.round(l.prob * 100)}% <span className="muted">{probFromLabel(l.probFrom)}</span></>}</td>
                  <td><ResultBadge status={grade.legResults[i]} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableScroll>
      {/* Under the selections: on a phone another button above them would push them down. */}
      <div className="acca-actions"><CalendarButton key={`cal-${acca.id}`} matches={legMatches(shown.legs.map((l) => ({ ...l, date: l.date ?? slate.slateDate })), slates)} /></div>
    </article>
  )
}

/** @param {{ rows?: import('../hooks/useAppData.js').Stats['accumulators'] | null, sizes?: number[], unit?: string, missing?: string | null }} props `missing`: why there are no statistics */
function TrackRecord({ rows, sizes: all = ACCA_SIZES, unit = 'selections', missing }) {
  const sizes = all.filter((s) => rows?.[s])
  if (!sizes.length) return <p className="muted panel-pad">{missing ?? 'No accumulators have been graded in the 31-day window yet.'}</p>
  return (
    <>
    <TableScroll className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Size</th><th scope="col">Accumulator hit rate</th><th scope="col" className="ta-r">Accumulators</th><th scope="col" className="ta-r">Won</th><th scope="col" className="ta-r">Lost</th>
            <th scope="col" className="ta-r">Pending</th><th scope="col" className="ta-r">Longest losing run</th><th scope="col">Selection hit rate</th>
          </tr>
        </thead>
        <tbody>
          {sizes.map((s) => {
            const r = rows?.[s]
            if (!r) return null
            return (
              <tr key={s}>
                <td className="nowrap">{s} {unit}</td>
                <td>{r.settled ? <AccuracyText row={r} /> : <span className="muted">Not settled yet</span>}</td>
                <td className="ta-r num">{r.built}</td><td className="ta-r num">{r.won}</td><td className="ta-r num">{r.lost}</td><td className="ta-r num">{r.pending}</td>
                <td className="ta-r num">{r.runs && r.settled ? <>{r.runs.longest}<span className="value-range">now {r.runs.current}</span></> : <span className="muted">—</span>}</td>
                <td>{r.legs.settled ? <>{ratePct(r.legs)} <span className="muted">n = {fmtInt(r.legs.settled)}{r.legs.settled < SMALL_SAMPLE ? ' · small n' : ''}</span></> : <span className="muted">—</span>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </TableScroll>
    {sizes.some((s) => rows?.[s]?.runs && rows[s]?.settled) && (
      <p className="muted stats-note panel-pad">
        A losing run counts lost accumulators in a row, in the order posted; those of one day often share selections and lose together.
        Long runs are normal, more so for bigger accumulators, and one never means a win is due.
      </p>
    )}
    </>
  )
}

/** From this many legs a ticket is offered as a long shot, apart from the rest (A-2, 2026-12-22). */
const LONG_SHOT = 10
const compact = new Intl.NumberFormat('en-GB', { notation: 'compact', maximumSignificantDigits: 2 })
/** "1 in 9", "1 in 1.2k": a chance that fits under a size. */
export const shortOdds = (/** @type {number} */ p) => `1 in ${1 / p < 10 ? Number((1 / p).toPrecision(2)) : compact.format(1 / p).toLowerCase()}`

/**
 * The sizes, each with the estimated chance of its first (strongest) ticket: 2 to 30 legs were
 * offered as equal choices, with no unit (A-2).
 * @param {{ accas: Ticket[], size: number, onPick: (size: number) => void }} props
 */
function SizePicker({ accas, size, onPick }) {
  const button = (/** @type {number} */ s) => {
    const first = accas.filter((x) => x.size === s).sort((a, b) => (a.ticket ?? 1) - (b.ticket ?? 1))[0]
    const odds = first?.status === 'built' && hasChance(first) && first.combinedProb ? shortOdds(first.combinedProb) : null
    return (
      <button key={s} type="button" aria-label={`${s} selections, ${odds ?? 'no estimate'}`} aria-pressed={s === size} className={s === size ? 'is-on' : ''} disabled={!first} onClick={() => onPick(s)}>
        {s} <small>{odds ?? '—'}</small>
      </button>
    )
  }
  return (
    <div className="acca-size-groups" role="group" aria-label="Accumulator size">
      <div>
        <p>Selections, and the estimated chance of No. 1</p>
        <div className="segmented acca-sizes">{ACCA_SIZES.filter((s) => s < LONG_SHOT).map(button)}</div>
      </div>
      <div role="group" aria-labelledby="long-shots">
        <p><strong id="long-shots">Long shots</strong> One losing selection loses it all</p>
        <div className="segmented acca-sizes acca-sizes--long">{ACCA_SIZES.filter((s) => s >= LONG_SHOT).map(button)}</div>
      </div>
    </div>
  )
}

/** The mixed batches' bar (I-21): which batch, when it was posted, the days it covers. */
/** @param {{ batches: MixedBatch[], batch: MixedBatch, setParams: (patch: Record<string, string | null>) => void }} props */
function MixedBar({ batches, batch, setParams }) {
  return (
    <div className="toolbar acca-tickets-bar">
      {batches.length > 1 && (
        <div className="segmented" role="group" aria-label="Mixed batch">
          {batches.map((b) => (
            <button key={b.id} type="button" aria-pressed={b === batch} className={b === batch ? 'is-on' : ''} onClick={() => setParams({ batch: b === batches.at(-1) ? null : String(b.batch), size: null, ticket: null })}>
              Batch {b.batch}
            </button>
          ))}
        </div>
      )}
      <p className="toolbar-note">
        Mixed accumulators over {batch.days.map(fmtDateShort).join(', ')}: batch {batch.batch} of {batches.length}, posted{' '}
        <time dateTime={batch.builtAt}>{fmtDateTime(batch.builtAt)}</time> from {batch.matches} games{batch.batch > 1 ? ` (${batch.newMatches} new since the last batch)` : ''}.
        Posted batches never change; a new batch is added when new predictions arrive.
      </p>
    </div>
  )
}

/**
 * @param {{ slate: Slate, stats?: import('../hooks/useAppData.js').Stats | null, origins?: Record<string, string>, params: URLSearchParams,
 *   setParams: (patch: Record<string, string | null>) => void, go?: Go, upcoming?: Array<{ date: string, matches: number, tickets: number }>,
 *   today?: string | null, days?: string[], setDate?: (date: string) => void, aheadSlates?: Map<string, Slate> | null }} props
 */
export default function Accumulators({ slate, stats, origins, params, setParams, go, upcoming, today, days, setDate, aheadSlates }) {
  // I-21: the mixed view shows today's batches of tickets over today and the next days.
  const mixedView = params.get('view') === 'mixed'
  const mixed = useMixed(slate, { wanted: mixedView, dated: params.has('date') })
  const batches = /** @type {MixedBatch[]} */ (mixed.batches)
  const missing = stats || !origins ? null : origins.stats === 'unavailable' ? 'The record could not be loaded.' : 'Loading the record…'
  const comboView = params.get('view') === 'combos'
  const batch = batches.find((b) => b.batch === Number(params.get('batch'))) ?? batches.at(-1)
  const accas = /** @type {Ticket[]} */ ((mixedView ? batch?.tickets : slate.accumulators) || [])
  const asked = Number(params.get('size'))
  const size = ACCA_SIZES.includes(asked) ? asked : ACCA_DEFAULT_SIZE
  const tickets = accas.filter((a) => a.size === size && a.status === 'built').sort((a, b) => (a.ticket ?? 1) - (b.ticket ?? 1))
  const askedTicket = Number(params.get('ticket'))
  const acca = tickets.find((a) => (a.ticket ?? 1) === askedTicket) ?? tickets[0] ?? accas.find((a) => a.size === size)
  const current = acca?.ticket ?? 1
  // A link names one ticket: when it is not here, say so rather than show another as if it were it.
  const askedBatch = mixedView && params.get('batch') ? Number(params.get('batch')) : null
  const missingTicket = acca?.status === 'built' && askedTicket && askedTicket !== current ? `Accumulator No. ${askedTicket} is not here` : ''
  const missingBatch = askedBatch && batch && batch.batch !== askedBatch ? `Mixed batch ${askedBatch} is not here` : ''
  const instead = missingBatch ? `batch ${batch?.batch}, No. ${current}` : `No. ${current}`
  const perSize = mixedView ? MIXED_TICKETS_PER_SIZE : TICKETS_PER_SIZE
  const shortfall = (tickets[0]?.ticketsBuilt ?? perSize) < perSize ? tickets[0] : null

  const provisional = Boolean(slate.accumulatorsMeta?.provisional)
  const reset = { size: null, ticket: null, view: null, batch: null }
  // Two choices, so two groups with one button on in each (review U15). Mixed tickets span three days: no day is on.
  const kinds = [
    { view: null, label: 'Daily', on: !mixedView && !comboView, title: "Accumulators from one day's matches", go: () => {} },
    { view: 'mixed', label: <>Mixed <span className="muted">3 days</span></>, on: mixedView, title: "Accumulators mixing today's, tomorrow's and the day after's games", go: () => { if (today) setDate?.(today) } },
    { view: 'combos', label: 'Combos', on: comboView, title: "Three linked selections per match, from this season's results", go: () => { if (today && slate.slateDate > today) setDate?.(today) } },
  ]
  const daySwitch = today && setDate
    ? (
      <div className="toolbar day-bar">
        <DaySwitch today={today} value={mixedView ? null : slate.slateDate} days={days} upcoming={upcoming} onChange={(d) => { setParams({ ...reset, view: comboView ? 'combos' : null }); setDate(d) }} />
        <div className="segmented day-switch" role="group" aria-label="Kind of accumulator">
          {kinds.map((k) => (
            <button key={k.view ?? 'daily'} type="button" aria-pressed={k.on} className={k.on ? 'is-on' : ''} title={k.title} onClick={() => { k.go(); setParams({ ...reset, view: k.view }) }}>{k.label}</button>
          ))}
        </div>
      </div>
    )
    : null

  if (comboView) {
    return (
      <div className="page">
        {daySwitch}
        <MatchCombos key={slate.slateDate} slate={slate} today={today} go={go} asked={COMBO_MATCHES.includes(asked) ? { size: asked, ticket: askedTicket || 1 } : null} />
        <Panel title="Combos track record" meta="Same-match combos graded from final scores over the last 31 days, by number of matches." id="acca-record">
          <TrackRecord missing={missing} rows={stats?.comboAccumulators} sizes={COMBO_MATCHES} unit="matches" />
        </Panel>
        <RgNotice go={go} />
      </div>
    )
  }

  if (!accas.length) {
    return (
      <div className="page">
        {daySwitch}
        {mixedView && mixed.status === 'loading' ? <LoadingSkeleton rows={8} label="Loading mixed accumulators" /> : mixedView && mixed.status === 'error' ? (
          <ErrorState title="The mixed accumulators could not be loaded" error={/** @type {{ details?: unknown[] } | null} */ (mixed.error)} onRetry={mixed.retry} />
        ) : mixedView ? (
          <EmptyState title="No mixed accumulators yet">
            Mixed accumulators are built when today and at least one of the next two days have predictions. A new batch is added as new predictions arrive.
          </EmptyState>
        ) : (
        <EmptyState title="No accumulators for this date">
          Accumulators are built by the daily update from that day's expert and model predictions. Days from before this feature have none.
        </EmptyState>
        )}
        <RgNotice go={go} />
      </div>
    )
  }

  return (
    <div className="page">
      {daySwitch}
      {mixedView && batch && <MixedBar batches={batches} batch={batch} setParams={setParams} />}
      <div className="toolbar">
        <SizePicker accas={accas} size={size} onPick={(s) => setParams({ size: s === ACCA_DEFAULT_SIZE ? null : String(s), ticket: null })} />
        {/* Provisional tickets still change: that is said before them. Otherwise the note follows the ticket (A-3). */}
        {!mixedView && provisional && <TicketsPosted slate={slate} className="toolbar-note" />}
      </div>

      {tickets.length > 1 && (
        <div className="toolbar acca-tickets-bar">
          <span className="acca-ticket-label" aria-hidden="true">No.</span>
          <div className="segmented acca-tickets" role="group" aria-label={`Accumulators for ${size} selections`}>
            {tickets.map((t) => {
              const n = t.ticket ?? 1
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-label={`Accumulator ${n}`}
                  aria-pressed={n === current}
                  className={n === current ? 'is-on' : ''}
                  title={`${storedText(t.label) || `Accumulator ${n}`} · ${Object.keys(t.sports || {}).length || 1} sport${Object.keys(t.sports || {}).length === 1 ? '' : 's'}`}
                  onClick={() => setParams({ ticket: n === 1 ? null : String(n) })}
                >
                  <span className="acca-ticket-word">No. </span>{n}
                </button>
              )
            })}
          </div>
          {shortfall && <p className="toolbar-note">{shortfall.ticketsBuilt} of {perSize} accumulators: {storedText(shortfall.reason)}.</p>}
        </div>
      )}
      {tickets.length === 1 && shortfall?.reason && <p className="toolbar-note">1 of {perSize} accumulators: {storedText(shortfall.reason)}.</p>}

      {(missingBatch || missingTicket) && <p className="toolbar-note" role="note">{missingBatch || missingTicket}. This is {instead}.</p>}
      {acca?.status === 'built' ? (
        <AccumulatorCard acca={acca} slate={slate} go={go} others={mixedView ? aheadSlates : null} batch={mixedView ? batch ?? null : null} />
      ) : (
        <EmptyState title={`Not enough matches for ${size} selections`}>
          {shortfallText(acca?.qualifying, slate.slateDate, slateToday())}
        </EmptyState>
      )}

      {!mixedView && !provisional && <TicketsPosted slate={slate} className="toolbar-note" />}
      {!mixedView && <NoticeSwitch kind="tickets" seen={slate.slateDate === today && !provisional && postedTickets(slate).count ? today : null} />}

      <Panel title={mixedView ? 'Mixed track record' : 'Track record'} meta={`${mixedView ? 'Mixed accumulators' : 'Daily accumulators'} graded from final scores over the last 31 days.`} id="acca-record">
        <TrackRecord missing={missing} rows={mixedView ? stats?.mixedAccumulators : stats?.accumulators} />
      </Panel>

      <p className="acca-notice">
        <Info {...ICON} />
        <span>
          How this works: each size has up to {TICKETS_PER_SIZE} different accumulators, picked by fixed rules from the day's predictions, with one selection per match. No. 1
          takes the strongest selections (expert and model agreement, then estimated probability); later accumulators favour matches the earlier ones did not
          use, and accumulators mix sports when more than one sport has predictions. Only games a results source covers become selections, so every accumulator can be graded. Selections without a probability estimate are real expert picks; an
          accumulator with any such selection shows no chance. The AI writes the summary only. Estimated chance multiplies the selections' probabilities and assumes they are independent; fair odds
          come from those estimates and are not bookmaker prices. <NumbersLink /> An accumulator loses if any selection loses, so more selections means a much lower chance. Past
          results do not predict future ones. 18+. <RgLink go={go}>Free, confidential help</RgLink>.
        </span>
      </p>
    </div>
  )
}
