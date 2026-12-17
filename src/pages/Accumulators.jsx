// BetPredict's own accumulators: legs chosen from the slate's expert and model
// predictions (see shared/accumulators.mjs), summarised by AI, graded from the ledger.
import { slateZone, zonedToUtc, addDays } from '../../shared/dates.mjs'
import { useMemo, useState } from 'react'
import { Copy, Check, Sparkles, Info, Calculator, Ticket } from 'lucide-react'
import { ACCA_SIZES, ACCA_DEFAULT_SIZE, TICKETS_PER_SIZE, gradeAccumulator, oneIn, probFromLabel, hasModelOn } from '../../shared/accumulators.mjs'
import { riskBand } from '../../shared/acca-math.mjs'
import { RgNotice } from '../components/rg.jsx'
import { useSlipContext } from '../hooks/useSlip.js'
import { Panel, EmptyState, ICON, AccuracyText, TableScroll } from '../components/ui.jsx'
import { SourceBadge, ResultBadge } from '../components/predictions.jsx'
import { sportMeta } from '../lib/catalog.js'
import { fmtDateShort, fmtDateTime, fmtPct, fmtKickoff, fmtInt, slateToday } from '../lib/format.js'
import { shortfallText } from '../lib/ticketText.js'
import { legStart, legDate } from '../lib/matches.js'
import { legsAsShown } from '../lib/legsShown.js'
import { SMALL_SAMPLE } from '../lib/analytics.js'

const TIER_LABEL = { agree: 'Expert + model agree', expert: 'Expert only', model: 'Model only' }

export const chanceText = (p) => {
  const pct = p * 100
  return `${pct >= 1 ? pct.toFixed(1) : pct.toPrecision(2)}% (${oneIn(p)})`
}

/** A chance can be shown only for a current ticket whose every leg has an estimate. */
export const hasChance = (acca) => !acca.legacy && acca.combinedProb > 0

/** Plain-text list of the selections, for pasting into a betting slip or a note. */
/**
 * The ticket as plain text to paste into a bookmaker's search. It names the ticket's day, and
 * on a mixed ticket (legs over three days, I-21) each leg's day: pasted, the text had no date.
 */
export function selectionsText(acca, slateDate = null, slates = []) {
  const mixed = acca.legs.some((l) => l.date)
  const { legs } = legsAsShown(acca.legs, slates)
  return [
    `BetPredict ${acca.size}-selection accumulator${acca.ticket ? `, ticket ${acca.ticket}` : ''}${slateDate ? ` · ${fmtDateShort(slateDate)}` : ''}${hasChance(acca) ? ` — estimated chance ${oneIn(acca.combinedProb)}` : ''}`,
    ...legs.map((l, i) => `${i + 1}. ${mixed && (l.date ?? slateDate) ? `${fmtDateShort(l.date ?? slateDate)}: ` : ''}${l.home} v ${l.away}: ${l.market} — ${l.pick}`),
  ].join('\n')
}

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

/** Sports in a ticket, e.g. "⚽ Football 3 · 🏒 Ice Hockey 2". */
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

function MarketMix({ markets }) {
  return (
    <ul className="acca-mix" aria-label="Market mix">
      {Object.entries(markets).map(([g, n]) => <li key={g}>{g} <span className="num">×{n}</span></li>)}
    </ul>
  )
}

export { accaToSlipLegs } from '../lib/accaLegs.js'
import { accaToSlipLegs } from '../lib/accaLegs.js'
import TicketsPosted from '../components/TicketsPosted.jsx'
import { MIXED_TICKETS_PER_SIZE } from '../../shared/mixed.mjs'
import { DaySwitch } from '../components/filters.jsx'


export { legStart } // kept here for callers of the page module

/**
 * Why a ticket's AI summary is not there yet. When the run recorded that the free daily
 * allowance is used up (live 2026-12-13: "Check back shortly" stood for five hours), say so and
 * when it comes back: the allowance resets at midnight UTC, shown in the viewer's clock. Missing
 * summaries are retried only while the slate's day lasts in the slate's zone
 * (`fillSummaries`), so when the reset comes after that day ends the summary will not come.
 */
export function aiPendingText(meta, timeZone, { slateDate, zone = slateZone() } = {}) {
  if (!/allowance/i.test(meta?.note ?? '')) return 'The AI summary is still being written. Check back shortly.'
  const at = Date.parse(meta?.retriedAt ?? '')
  const from = Number.isFinite(at) ? at : Date.now()
  const reset = Math.floor(from / 86_400_000) * 86_400_000 + 86_400_000
  const clock = new Date(reset).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...(timeZone ? { timeZone } : {}) })
  const dayEnd = slateDate ? Date.parse(zonedToUtc(addDays(slateDate, 1), '00:00', zone) ?? '') : NaN
  if (Number.isFinite(dayEnd) && reset >= dayEnd) {
    return `No AI summary for this ticket: the free AI allowance ran out today and resets at ${clock} (midnight UTC), after this day's tickets stop being summarised.`
  }
  return `The AI summary is waiting: today's free AI allowance is used up. It resets at ${clock} (midnight UTC), and the summary is written on the next run after that.`
}

/**
 * B-13: what a mixed ticket without a summary says. One batch a day is summarised (the latest,
 * MIXED_AI_SETTLE_MS after it is posted, shared/mixed.mjs); null on the summarised batch itself.
 */
export function mixedAiNote(batch, batches = []) {
  const chosen = batches.find((b) => b.ai)
  if (chosen && chosen === batch) return null
  if (chosen) return `AI summaries are written for one mixed batch a day; today's are on batch ${chosen.batch}.`
  return 'AI summaries are written for one mixed batch a day: the latest, about two hours after it is posted.'
}

export function AccumulatorCard({ acca, slate, go, others = null, batch = null }) {
  const grade = useMemo(() => gradeAccumulator(acca, slate), [acca, slate])
  // `others`: the other days' slates by date (a mixed ticket's legs).
  const slates = useMemo(() => [slate, ...(others?.values ? [...others.values()] : [])], [slate, others])
  const slip = useSlipContext()
  const hasModel = useMemo(() => hasModelOn(slates), [slates])
  const shown = useMemo(() => legsAsShown(acca.legs, slates), [acca.legs, slates])
  const ticketName = acca.ticket ? ` · ticket ${acca.ticket}` : ''
  const name = `BetPredict ${acca.size}-selection${ticketName} · ${fmtDateShort(slate.slateDate)}`
  const chance = hasChance(acca)
  // Already tracked: a placed bet with exactly these selections.
  const slipLegs = useMemo(() => accaToSlipLegs(acca, slate, others), [acca, slate, others])
  const keys = slipLegs.map((l) => l.key).sort().join('|')
  const tracked = slip?.saved.some((s) => s.placedAt && s.legs.map((l) => l.key).sort().join('|') === keys)
  // A mixed ticket's later days load after the page (live 2026-12-14: a click in the first
  // seconds tracked 4 of 6 legs); a leg not found yet is never tracked as a shorter bet.
  const missing = acca.legs.length - slipLegs.length
  const openInBuilder = () => {
    slip.loadLegs(slipLegs, `BetPredict ${acca.size}-selection${ticketName}`)
    go?.('/builder')
  }
  return (
    <article className="acca" aria-label={`${acca.size}-selection accumulator${acca.ticket ? `, ticket ${acca.ticket}` : ''}`}>
      <header className="acca-head">
        <div>
          <h2 className="acca-title">{acca.size}-selection accumulator{acca.ticket ? <span className="acca-ticket-no"> · Ticket {acca.ticket}</span> : null}</h2>
          <p className="acca-sub">{acca.label ? `${acca.label} · ` : ''}{chance ? `Estimated chance ${riskBand(acca.combinedProb).label}` : 'Chance band not available'} · every leg must win</p>
        </div>
        <div className="acca-status">
          <ResultBadge status={grade.status} />
          <span className="acca-progress num">{grade.won} won · {grade.lost} lost{grade.void ? ` · ${grade.void} void` : ''} · {grade.pending} pending{grade.postponed ? ` (${grade.postponed} postponed)` : ''}{grade.noSource ? ` (${grade.noSource} with no result source: ${grade.noSource === 1 ? 'it' : 'they'} cannot be graded)` : ''}</span>
        </div>
      </header>

      {acca.legacy && (
        <p className="acca-legacy" role="note">
          Built with the retired placeholder model, whose probabilities were not real predictions. Its estimated chance, fair odds,
          per-leg chances and AI summary are not shown; the selections and their results are kept as a record.
        </p>
      )}
      <dl className="acca-figures">
        <div><dt>Estimated chance</dt><dd className="num">{chance ? chanceText(acca.combinedProb) : 'Not available'}</dd></div>
        <div><dt>Fair odds</dt><dd className="num">{chance && acca.fairOdds ? acca.fairOdds.toLocaleString('en-GB', { maximumFractionDigits: 2 }) : 'Not available'}</dd></div>
        <div><dt>Expert-backed legs</dt><dd className="num">{acca.expertLegs} of {acca.size}</dd></div>
        <div><dt>Expert and model agree</dt><dd className="num">{acca.legacy ? '—' : hasModel ? `${acca.agreeLegs} of ${acca.size}` : 'No model yet'}</dd></div>
      </dl>
      {!acca.legacy && acca.unestimatedLegs > 0 && (
        <p className="acca-note-line muted">
          {acca.unestimatedLegs} of {acca.size} legs are expert picks with no probability estimate, so the ticket&apos;s chance is not shown rather than guessed.
        </p>
      )}
      {shown.repeats > 0 && (
        <p className="acca-note-line muted" role="note">
          {shown.repeats === 1 ? '1 match has' : `${shown.repeats} matches have`} more than one leg: two listings of one game were joined after the ticket was posted. Legs from the same match are linked, so they tend to win or lose together.
        </p>
      )}
      <SportMix sports={acca.sports} />
      <MarketMix markets={acca.markets} />

      <section className="acca-ai" aria-label="AI summary">
        <p className="acca-ai-label"><Sparkles {...ICON} size={14} /> AI summary{acca.ai?.model ? ` · ${acca.ai.model}` : ''}</p>
        {acca.legacy
          ? <p className="muted">Not shown: it was written from the retired placeholder model&apos;s numbers.</p>
          : acca.ai?.summary ? <p>{acca.ai.summary}</p>
            : acca.aiSkipped ? <p className="muted">No AI summary for this ticket (summaries are written for ticket 1 of each size).</p>
              : acca.aiPending ? <p className="muted">{aiPendingText(batch ? batch.ai : slate.accumulatorsMeta?.ai, undefined, { slateDate: slate.slateDate })}</p>
              : batch && mixedAiNote(batch, slate.mixed?.batches) ? <p className="muted">{mixedAiNote(batch, slate.mixed?.batches)}</p>
              : slate.accumulatorsMeta?.provisional ? <p className="muted">Not written yet: AI summaries come with the final tickets, posted at midnight (Johannesburg time).</p>
              : <p className="muted">No AI summary was generated for this accumulator.</p>}
      </section>

      <div className="acca-actions">
        <CopySelections acca={acca} slateDate={slate.slateDate} slates={slates} />
        {slip && <button type="button" className="btn" disabled={missing > 0} aria-describedby={missing > 0 ? `track-wait-${acca.size}-${acca.ticket ?? 1}` : undefined} onClick={openInBuilder}><Calculator {...ICON} /> Open in builder</button>}
        {slip && !tracked && (
          <button type="button" className="btn" disabled={missing > 0} aria-describedby={missing > 0 ? `track-wait-${acca.size}-${acca.ticket ?? 1}` : undefined} onClick={() => slip.track(slipLegs, name, { source: 'betpredict' })}>
            <Ticket {...ICON} /> Track as placed
          </button>
        )}
        {slip && missing > 0 && (
          <span className="muted" id={`track-wait-${acca.size}-${acca.ticket ?? 1}`}>
            {missing} of {acca.size} selections are not found yet on their day&apos;s predictions, so the ticket cannot be opened or tracked whole.
          </span>
        )}
        {slip && tracked && (
          <span className="acca-tracked">
            <Ticket {...ICON} size={14} /> Tracked
            {go && <button type="button" className="btn btn--ghost" onClick={() => go('/tracker')}>View in Bet tracker</button>}
          </span>
        )}
      </div>

      <TableScroll className="table-wrap">
        <table className="data-table acca-legs">
          <caption className="sr-only">Selections in the {acca.size}-selection accumulator</caption>
          <thead>
            <tr>
              <th scope="col" className="ta-r">#</th><th scope="col">Match</th><th scope="col">Kick-off</th><th scope="col">Selection</th>
              <th scope="col">Backed by</th><th scope="col" className="ta-r">Est. chance</th><th scope="col">Leg</th>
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
                  <td><span className="muted">{l.market}:</span> <strong>{l.pick}</strong></td>
                  <td>
                    {(() => {
                      // A retired placeholder model's backing is not evidence; show the experts only.
                      const backers = acca.legacy ? l.backers.filter((b) => b !== 'model') : l.backers
                      const tier = acca.legacy ? (backers.length ? 'Expert only' : 'Retired model only') : TIER_LABEL[l.tier]
                      return <><span className="acca-backers">{backers.map((b) => <SourceBadge key={b} id={b} />)}</span><span className="acca-tier">{tier}</span></>
                    })()}
                  </td>
                  <td className="ta-r num">{acca.legacy || !Number.isFinite(l.prob) ? <span className="muted" title="No probability estimate">—</span> : <>{Math.round(l.prob * 100)}% <span className="muted">{probFromLabel(l.probFrom)}</span></>}</td>
                  <td><ResultBadge status={grade.legResults[i]} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableScroll>
    </article>
  )
}

function TrackRecord({ rows }) {
  const sizes = ACCA_SIZES.filter((s) => rows?.[s])
  if (!sizes.length) return <p className="muted panel-pad">No accumulators have been graded in the 31-day window yet.</p>
  return (
    <TableScroll className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Size</th><th scope="col" className="ta-r">Tickets</th><th scope="col" className="ta-r">Won</th><th scope="col" className="ta-r">Lost</th>
            <th scope="col" className="ta-r">Pending</th><th scope="col">Accumulator hit rate</th><th scope="col">Leg hit rate</th>
          </tr>
        </thead>
        <tbody>
          {sizes.map((s) => {
            const r = rows[s]
            return (
              <tr key={s}>
                <td className="nowrap">{s} legs</td>
                <td className="ta-r num">{r.built}</td><td className="ta-r num">{r.won}</td><td className="ta-r num">{r.lost}</td><td className="ta-r num">{r.pending}</td>
                <td>{r.settled ? <AccuracyText row={r} /> : <span className="muted">Not settled yet</span>}</td>
                <td>{r.legs.settled ? <>{fmtPct(r.legs.accuracy)} <span className="muted">n = {fmtInt(r.legs.settled)}{r.legs.settled < SMALL_SAMPLE ? ' · small n' : ''}</span></> : <span className="muted">—</span>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </TableScroll>
  )
}

/** The mixed batches' bar (I-21): which batch, when it was posted, the days it covers. */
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
        Mixed tickets over {batch.days.map(fmtDateShort).join(', ')}: batch {batch.batch} of {batches.length}, posted{' '}
        <time dateTime={batch.builtAt}>{fmtDateTime(batch.builtAt)}</time> from {batch.matches} games{batch.batch > 1 ? ` (${batch.newMatches} new since the last batch)` : ''}.
        Posted batches never change; a new batch is added when new predictions arrive.
      </p>
    </div>
  )
}

export default function Accumulators({ slate, stats, params, setParams, go, upcoming, today, days, setDate, aheadSlates }) {
  // I-21: the mixed view shows today's batches of tickets over today and the next days.
  const batches = slate.mixed?.batches || []
  const mixedView = params.get('view') === 'mixed'
  const batch = batches.find((b) => b.batch === Number(params.get('batch'))) ?? batches.at(-1)
  const accas = (mixedView ? batch?.tickets : slate.accumulators) || []
  const asked = Number(params.get('size'))
  const size = ACCA_SIZES.includes(asked) ? asked : ACCA_DEFAULT_SIZE
  const tickets = accas.filter((a) => a.size === size && a.status === 'built').sort((a, b) => (a.ticket ?? 1) - (b.ticket ?? 1))
  const askedTicket = Number(params.get('ticket'))
  const acca = tickets.find((a) => (a.ticket ?? 1) === askedTicket) ?? tickets[0] ?? accas.find((a) => a.size === size)
  const current = acca?.ticket ?? 1
  const perSize = mixedView ? MIXED_TICKETS_PER_SIZE : TICKETS_PER_SIZE
  const shortfall = tickets[0]?.ticketsBuilt < perSize ? tickets[0] : null

  const reset = { size: null, ticket: null, view: null, batch: null }
  const mixedButton = (
    <button
      type="button"
      aria-pressed={mixedView}
      className={mixedView ? 'is-on' : ''}
      disabled={slate.slateDate === today && !batches.length}
      title="Tickets mixing today's, tomorrow's and the day after's games"
      onClick={() => { setDate(today); setParams({ ...reset, view: 'mixed' }) }}
    >
      Mixed <span className="muted">3 days</span>
    </button>
  )
  const daySwitch = today && setDate
    ? <div className="toolbar"><DaySwitch today={today} value={mixedView ? null : slate.slateDate} days={days} upcoming={upcoming} onChange={(d) => { setParams(reset); setDate(d) }} extra={mixedButton} /></div>
    : null

  if (!accas.length) {
    return (
      <div className="page">
        {daySwitch}
        {mixedView ? (
          <EmptyState title="No mixed tickets yet">
            Mixed tickets are built when today and at least one of the next two days have predictions. A new batch is added as new predictions arrive.
          </EmptyState>
        ) : (
        <EmptyState title="No accumulators for this date">
          Accumulators are built by the daily update from that day's expert and model predictions. Slates from before this feature have none.
        </EmptyState>
        )}
        <RgNotice go={go} />
      </div>
    )
  }

  return (
    <div className="page">
      {daySwitch}
      {mixedView && <MixedBar batches={batches} batch={batch} setParams={setParams} />}
      <div className="toolbar">
        <div className="segmented acca-sizes" role="group" aria-label="Accumulator size">
          {ACCA_SIZES.map((s) => {
            const a = accas.find((x) => x.size === s)
            return (
              <button
                key={s}
                type="button"
                aria-label={`${s} selections`}
                aria-pressed={s === size}
                className={s === size ? 'is-on' : ''}
                disabled={!a}
                onClick={() => setParams({ size: s === ACCA_DEFAULT_SIZE ? null : String(s), ticket: null })}
              >
                {s}
              </button>
            )
          })}
        </div>
        {!mixedView && <TicketsPosted slate={slate} className="toolbar-note" />}
        <p className="toolbar-note">Built from expert and model predictions; one leg per match, mixed markets and sports.</p>
      </div>

      {tickets.length > 1 && (
        <div className="toolbar acca-tickets-bar">
          <div className="segmented acca-tickets" role="group" aria-label={`Tickets for ${size} selections`}>
            {tickets.map((t) => {
              const n = t.ticket ?? 1
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={n === current}
                  className={n === current ? 'is-on' : ''}
                  title={`${t.label ?? `Ticket ${n}`} · ${Object.keys(t.sports || {}).length || 1} sport${Object.keys(t.sports || {}).length === 1 ? '' : 's'}`}
                  onClick={() => setParams({ ticket: n === 1 ? null : String(n) })}
                >
                  Ticket {n}
                </button>
              )
            })}
          </div>
          {shortfall && <p className="toolbar-note">{shortfall.ticketsBuilt} of {perSize} tickets: {shortfall.reason}.</p>}
        </div>
      )}
      {tickets.length === 1 && shortfall?.reason && <p className="toolbar-note">1 of {perSize} tickets: {shortfall.reason}.</p>}

      {acca?.status === 'built' ? (
        <AccumulatorCard acca={acca} slate={slate} go={go} others={mixedView ? aheadSlates : null} batch={mixedView ? batch : null} />
      ) : (
        <EmptyState title={`Not enough selections for ${size} legs`}>
          {shortfallText(acca?.qualifying, slate.slateDate, slateToday())}
        </EmptyState>
      )}

      <Panel title={mixedView ? 'Mixed track record' : 'Track record'} meta={`${mixedView ? 'Mixed tickets' : 'Daily accumulators'} graded from the settlement ledger over the last 31 days.`} id="acca-record">
        <TrackRecord rows={mixedView ? stats?.mixedAccumulators : stats?.accumulators} />
      </Panel>

      <p className="acca-notice">
        <Info {...ICON} />
        <span>
          How this works: each size has up to {TICKETS_PER_SIZE} different tickets, picked by fixed rules from the predictions on this slate. Ticket 1
          takes the strongest legs (expert and model agreement, then estimated probability); later tickets favour matches the earlier ones did not
          use, and tickets mix sports when more than one sport has predictions. Only games a results source covers become legs, so every ticket can be graded. Legs without a probability estimate are real expert picks; a
          ticket with any such leg shows no chance. The AI writes the summary only. Estimated chance multiplies the legs' probabilities and assumes they are independent; fair odds
          come from those estimates and are not bookmaker prices. An accumulator loses if any leg loses, so more legs means a much lower chance. Past
          results do not predict future ones. 18+. Help at <a href="https://www.begambleaware.org" target="_blank" rel="noreferrer noopener">BeGambleAware.org</a>.
        </span>
      </p>
    </div>
  )
}
