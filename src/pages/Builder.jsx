// Accumulator builder: the user's own slip. Selections come from the slate (or
// from the assistant); odds and returns are calculated here, never invented.
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react'
import { RgLink } from '../components/rg.jsx'
import { Trash2, Undo2, Copy, Check, Save, FolderOpen, CopyPlus, Plus, Minus, Info, Sparkles, Ticket, ClipboardPaste } from 'lucide-react'
import { SectionHeading, Panel, EmptyState, ICON, IconButton, TableScroll, LoadingSkeleton } from '../components/ui.jsx'
import { NumbersLink } from '../components/NumbersLink.jsx'
import SyncNotice from '../components/SyncNotice.jsx'
import PasteBet from '../components/PasteBet.jsx'
import CompareAccumulators from '../components/CompareAccumulators.jsx'
import { MAX_COMPARE } from '../../shared/compare.mjs'
import { SearchBar, Select } from '../components/filters.jsx'
import { ResultBadge, OddsDisplay, SourceBadge } from '../components/predictions.jsx'
import { useSlipContext, useSlates } from '../hooks/useSlip.js'
import { slipSummary, gradeSlip, fmtMoney, isValidOdds, CURRENCIES, MAX_LEGS, MAX_ODDS, MAX_STAKE, MAX_TOTAL_ODDS, MIN_ODDS, parseDecimal, isAsianHandicap, DRAW_NO_BET } from '../../shared/slip.mjs'
import { selectionOptions, dedupeByOutcome, slipText, MARKET_FILTERS, isHighUncertainty, unsourcedLegs, hasStarted } from '../../shared/selections.mjs'
import { compoundedMargin } from '../../shared/acca-math.mjs'
import { oneIn } from '../../shared/accumulators.mjs'
import { sportMeta, SPORT_ORDER } from '../lib/catalog.js'
import { fmtDateTime, fmtProb, fmtDateShort, fmtKickoff } from '../lib/format.js'
import { besideItem, useFocusAfter } from '../hooks/useFocusAfter.js'
import { useFmtOdds, useOddsFormat } from '../hooks/useOddsFormat.js'
import { legStart, legDate, kickoffLabel, matchesQuery } from '../lib/matches.js'
import './builder.css'

/**
 * @typedef {import('../hooks/useSlip.js').SlipState} SlipApi
 * @typedef {import('../../scripts/lib/slate.mjs').SlSlate} Slate
 * @typedef {Map<string, Slate>} Slates the slates by date, for grading (useSlates)
 * @typedef {{ date?: string | null, total?: number | null } | null} RetainedDate
 * @typedef {{ date: string, matches: number, tickets?: number }} UpcomingDay
 */

/** What a leg's market means for the bet (B13). */
const legNote = (/** @type {string | null | undefined} */ market) => (isHighUncertainty(market) ? 'High uncertainty: one exact score among many.'
  : market === DRAW_NO_BET ? 'A draw refunds this selection (it counts as 1.00).'
    : isAsianHandicap(market) ? 'Quarter lines can half win or half lose.' : null)
/** @type {Record<string, string>} */
const TIER_LABEL = { agree: 'Expert + model agree', expert: 'Expert', model: 'Model only', market: 'Bookmaker market only', derived: 'From probability strip', own: 'From your bet' }
const MARKET_OPTIONS = [['any', 'Any market'], ['result', 'Match result'], ['double_chance', 'Double chance'], ['draw_no_bet', 'Draw no bet'], ['btts', 'Both teams to score'], ['totals', 'Totals'], ['correct_score', 'Correct score (high uncertainty)'], ['asian_handicap', 'Asian handicap']]
const CHANCE_OPTIONS = [['0', 'Any chance'], ['0.5', '50%+'], ['0.6', '60%+'], ['0.7', '70%+']]
const PAGE = 20

export const money = fmtMoney // kept: the builder's tests import it from here

function useCopy() {
  const [msg, setMsg] = useState('')
  const copy = async (/** @type {string} */ text) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard')
      await navigator.clipboard.writeText(text)
      setMsg('Copied')
    } catch {
      setMsg('Copy is not available here')
    }
  }
  return /** @type {[string, (text: string) => Promise<void>]} */ ([msg, copy])
}

/** How long an entry that may still be finished ("1" of "15", "10,") waits before it is called unusable. */
const UNFINISHED_MS = 800

/**
 * Decimal input that keeps what the user types and reports usable numbers only; one that is not
 * used says so (iteration 160). A text field, not type="number": browsers drop a typed comma
 * there, so "10,50" became a stake of 1050.
 * @param {{ label: string, value: number | null | undefined, min: number, max: number, onCommit: (value: number | null) => void,
 *   placeholder?: string, className?: string }} props
 */
function NumberField({ label, value, min, max, onCommit, placeholder, className = '' }) {
  const [draft, setDraft] = useState(String(value ?? ''))
  const [prev, setPrev] = useState(value)
  const [waited, setWaited] = useState('')
  const id = useId()
  const usable = (/** @type {string} */ text) => { const n = parseDecimal(text); return n != null && n >= min && n <= max ? n : null }
  // A new value from outside (undo, a loaded slip) replaces the draft; the value this box just
  // reported does not, so a half-typed "10," or a number past the limit stays as typed.
  if (prev !== value) { setPrev(value); if ((value ?? null) !== usable(draft)) setDraft(String(value ?? '')) }
  const typed = draft.trim()
  const unused = typed !== '' && usable(typed) == null
  const n = parseDecimal(typed)
  const unfinished = unused && (/^\d+[.,]$/.test(typed) || (n != null && n < min))
  useEffect(() => {
    if (!unfinished) return undefined
    const t = setTimeout(() => setWaited(typed), UNFINISHED_MS)
    return () => clearTimeout(t)
  }, [unfinished, typed])
  const invalid = unused && (!unfinished || waited === typed)
  return (
    <>
      <label className={`numfield ${className}`}>
        <span className="numfield-label">{label}</span>
        <input
          type="text" inputMode="decimal" autoComplete="off" placeholder={placeholder} value={draft}
          aria-invalid={invalid || undefined} aria-describedby={invalid ? id : undefined}
          onChange={(e) => {
            setDraft(e.target.value)
            setWaited('')
            onCommit(usable(e.target.value))
          }}
        />
      </label>
      {invalid && <p id={id} role="alert" className="form-error">{label} not used: enter a number from {min} to {max.toLocaleString('en-GB')}, without thousands separators.</p>}
    </>
  )
}

/**
 * @param {{ leg: import('../hooks/useSlip.js').SlipLeg, index: number, grade: string, slate: Slate | null,
 *   slipApi: SlipApi, onRemove: (key: string, button: Element) => void }} props
 */
function LegRow({ leg, index, grade, slate, slipApi, onRemove }) {
  // A slip's legs always carry these (sanitizeSlip and the builder set them); '' only satisfies the types.
  const key = leg.key ?? ''
  const sport = leg.sport ?? ''
  const { Icon, name } = sportMeta(sport)
  // Other selections on the same match, when that match is on the loaded slate and open.
  const alternatives = useMemo(() => {
    if (!slate || slate.slateDate !== leg.date) return []
    const m = slate.sports.find((s) => s.key === sport)?.matches.find((x) => x.id === leg.matchId)
    /** @type {Array<{ key: string, market?: string | null, pick?: unknown }>} */
    const listed = m && !m.result ? dedupeByOutcome(selectionOptions(m, sport, slate.slateDate), key) : []
    // A pick of the person's own (a pasted bet) is on no list: it stays the one chosen.
    if (listed.length && !listed.some((o) => o.key === key)) listed.unshift({ key, market: leg.market, pick: leg.pick })
    // Not those another leg already has: one selection twice would multiply its price by itself.
    const others = new Set(slipApi.slip.legs.map((l) => l.key).filter((k) => k !== key))
    return listed.filter((o) => !others.has(o.key))
  }, [slate, leg, key, sport, slipApi.slip.legs])
  const own = isValidOdds(leg.userOdds)
  const format = useOddsFormat()
  const start = legStart(leg, [slate])
  return (
    <li className="leg">
      <div className="leg-main">
        <span className="leg-n num" aria-hidden="true">{index + 1}</span>
        <div className="leg-match">
          <p className="leg-teams"><Icon {...ICON} size={14} /><span className="sr-only">{name}:</span> {leg.home} v {leg.away}</p>
          <p className="leg-meta">{fmtDateShort(legDate(leg, start))} · {fmtKickoff({ ...leg, kickoffUtc: start }) || 'Time TBC'} · {leg.tier ? TIER_LABEL[leg.tier] : ''}</p>
          {legNote(leg.market) && <p className={`leg-note ${isHighUncertainty(leg.market) ? 'tag-uncertain' : ''}`}>{legNote(leg.market)}</p>}
        </div>
        <ResultBadge status={grade} />
        <IconButton icon={Trash2} label={`Remove ${leg.home} v ${leg.away}`} onClick={(e) => onRemove(key, e.currentTarget)} />
      </div>
      <div className="leg-fields">
        {alternatives.length > 1 ? (
          <Select
            label={`Selection for ${leg.home} v ${leg.away}`}
            value={key}
            options={alternatives.map((o) => [o.key, `${o.market}: ${o.pick}`])}
            onChange={(k) => { const o = alternatives.find((x) => x.key === k); if (o && k !== key) slipApi.replace(key, o) }}
          />
        ) : (
          <p className="leg-pick"><span className="muted">{leg.market}:</span> <strong>{String(leg.pick ?? '')}</strong></p>
        )}
        <span className="leg-figure"><span className="muted">Listed price</span> <OddsDisplay odds={leg.odds} kind={leg.oddsKind} /></span>
        <span className="leg-figure"><span className="muted">Est. chance</span> <span className="num">{fmtProb(leg.prob)}</span></span>
        <NumberField
          key={slipApi.loads}
          label={format === 'decimal' ? 'Your price' : 'Your price (decimal)'}
          className={own ? 'is-set' : ''}
          value={leg.userOdds} min={MIN_ODDS} max={MAX_ODDS}
          placeholder="Optional"
          onCommit={(v) => slipApi.setUserOdds(key, v)}
        />
      </div>
    </li>
  )
}

/** @param {{ slate: Slate | null, slipApi: SlipApi, slates: Slates, go?: (path: string) => void }} props */
function SlipPanel({ slate, slipApi, slates, go }) {
  const fmtOdds = useFmtOdds()
  const format = useOddsFormat()
  const { slip } = slipApi
  const base = slipSummary(slip)
  const { grades, status } = gradeSlip(slip, slates)
  // No result source lists these games, so a slip with them may never settle (2026-12-14).
  const unsourced = unsourcedLegs(slip, slates)
  const sum = unsourced.length
    ? { ...base, warnings: [...base.warnings, { code: 'no_result_source', text: `No result source lists ${unsourced.map((l) => `${l.home} v ${l.away}`).join(', ')}, so ${unsourced.length > 1 ? 'these selections' : 'this selection'} may never be graded and the accumulator may stay pending.` }] }
    : base
  const [msg, copy] = useCopy()
  const [saved, setSaved] = useState(false)
  const editing = slip.id && slipApi.saved.some((s) => s.id === slip.id)
  const tracked = editing && slipApi.saved.find((s) => s.id === slip.id)?.placedAt
  const [justTracked, setJustTracked] = useState(false)
  const doSave = (/** @type {boolean} */ asNew) => { slipApi.save({ asNew }); setSaved(true); setJustTracked(false) }
  const focusAfter = useFocusAfter()
  const viewRef = useRef(/** @type {HTMLButtonElement | null} */ (null))
  const titleRef = useRef(/** @type {HTMLHeadingElement | null} */ (null))
  const removeLeg = (/** @type {string} */ key, /** @type {Element} */ button) => {
    focusAfter(besideItem(button, () => titleRef.current))
    slipApi.remove(key)
  }
  // Undo and Clear switch themselves off when nothing is left for them, and a button that is off loses the focus.
  const keepFocus = (/** @type {import('react').MouseEvent<HTMLElement>} */ e) => {
    const button = /** @type {HTMLButtonElement} */ (e.currentTarget)
    focusAfter(() => (button.disabled ? titleRef.current : null))
  }
  // One step from slip to tracked bet: save it, then mark it as placed.
  const saveAndTrack = () => {
    focusAfter(() => viewRef.current)
    const id = slipApi.save({})
    if (id) { slipApi.setPlaced(id, true); setSaved(true); setJustTracked(true) }
  }

  return (
    <section className="panel slip" aria-labelledby="slip-title">
      <header className="panel-head">
        <div>
          <h2 id="slip-title" ref={titleRef} className="panel-title">Your accumulator</h2>
          <p className="panel-meta">{slip.legs.length} of {MAX_LEGS} selections{editing ? ` · editing “${slip.name}”` : ''}</p>
        </div>
        <div className="panel-actions">
          <IconButton icon={Undo2} label="Undo last change" onClick={(e) => { keepFocus(e); slipApi.undo() }} disabled={!slipApi.canUndo} />
          <IconButton icon={msg === 'Copied' ? Check : Copy} label="Copy selections" onClick={() => copy(slipText(slip, { currency: slip.currency, fmtOdds }))} disabled={!slip.legs.length} />
          <IconButton icon={Trash2} label="Clear accumulator" onClick={(e) => { keepFocus(e); slipApi.clear() }} disabled={!slip.legs.length} />
        </div>
      </header>
      <span className="sr-only" role="status" aria-live="polite">{msg}</span>
      {msg && msg !== 'Copied' && <p className="acca-note">{msg}</p>}

      {slip.legs.length === 0 ? (
        <EmptyState title="No selections yet">
          Add selections from the list, from any match's predictions, or ask the assistant to build one.
        </EmptyState>
      ) : (
        <>
          <ol className="legs" aria-label="Selections">
            {slip.legs.map((l, i) => <LegRow key={l.key} leg={l} index={i} grade={grades[i]} slate={slate} slipApi={slipApi} onRemove={removeLeg} />)}
          </ol>

          <dl className="acca-figures slip-figures">
            <div><dt>Potential profit</dt><dd className="num">{money(sum.profit, slip.currency)}</dd></div>
            <div><dt>Chance band</dt><dd>{sum.riskBand ?? '—'}</dd></div>
            {sum.impliedChance != null && <div><dt>Chance the prices imply</dt><dd className="num">{`${(sum.impliedChance * 100).toPrecision(2)}%`}</dd></div>}
            {sum.compoundedMargin != null && <div><dt>Typical bookmaker margin</dt><dd className="num">about {Math.round(sum.compoundedMargin * 100)}%</dd></div>}
            <div><dt>Status</dt><dd><ResultBadge status={status} /></dd></div>
          </dl>

          {sum.warnings.length > 0 && (
            <ul className="slip-warnings">
              {sum.warnings.map((w) => <li key={w.code}><Info {...ICON} size={14} /> {w.text}</li>)}
            </ul>
          )}

          <label className="namefield">
            <span className="sr-only">Accumulator name</span>
            <input type="text" maxLength={60} placeholder={`${slip.legs.length}-selection accumulator`} value={slip.name} onChange={(e) => { slipApi.setName(e.target.value); setSaved(false) }} />
          </label>

          {/* B-3: the totals and Save stay in view while the legs scroll (sticky on wide screens). */}
          <div className="slip-foot">
            <dl className="acca-figures">
              <div><dt>Combined odds</dt><dd className="num">{sum.combinedOdds != null ? fmtOdds(sum.combinedOdds) : '—'}</dd></div>
              <div><dt>Estimated chance</dt><dd className="num">{sum.chance != null ? `${(sum.chance * 100).toPrecision(2)}% (${oneIn(sum.chance)})` : '—'}</dd></div>
              <div><dt>Potential return</dt><dd className="num">{money(sum.returns, slip.currency)}</dd></div>
            </dl>
            <div className="stake-row">
              <span className="numfield">
                <span className="numfield-label" aria-hidden="true">Currency</span>
                <Select label="Currency" value={slip.currency} options={CURRENCIES.map((c) => [c, c || 'None'])} onChange={slipApi.setCurrency} />
              </span>
              <NumberField key={`stake-${slipApi.loads}`} label="Stake" value={slip.stake} min={0.01} max={MAX_STAKE} placeholder="Enter a stake" onCommit={slipApi.setStake} />
              <NumberField
                key={`odds-${slipApi.loads}`}
                label={format === 'decimal' ? 'Total odds' : 'Total odds (decimal)'}
                className={slip.totalOdds != null ? 'is-set' : ''} value={slip.totalOdds} min={MIN_ODDS} max={MAX_TOTAL_ODDS} placeholder="Optional" onCommit={slipApi.setSlipOdds}
              />
            </div>
            <div className="save-row">
              <button type="button" className="btn" onClick={() => doSave(false)}><Save {...ICON} /> {editing ? 'Save changes' : 'Save'}</button>
              {!tracked && (
                <button type="button" className="btn" onClick={saveAndTrack}>
                  <Ticket {...ICON} /> Save &amp; track as placed
                </button>
              )}
              {editing && <button type="button" className="btn btn--ghost" onClick={() => doSave(true)}>Save as new</button>}
              <span role="status" className="acca-note">
                {justTracked && tracked ? 'Saved and tracked. ' : saved && editing ? 'Saved' : ''}
              </span>
              {tracked && go && (
                <button ref={viewRef} type="button" className="btn btn--ghost" onClick={() => go('/tracker')}>
                  {justTracked ? 'View in Bet tracker' : 'Tracked as placed · view'}
                </button>
              )}
            </div>
          </div>
        </>
      )}
      <p className="acca-notice slip-notice">
        <Info {...ICON} />
        <span>
          Combined odds multiply the selections' prices and assume the selections are independent; selections from the same match are linked.
          Listed prices marked “fair” are the model's or an estimate, not a bookmaker's. Enter your bookmaker's price for an accurate return,
          or its one price for the whole bet as Total odds, which replaces the selections' prices until you change a selection or its price.
          A bookmaker's cut grows with every selection: assuming a typical {Math.round(sum.marginPerLeg * 100)}% on one selection, it is about {Math.round(compoundedMargin(sum.marginPerLeg, 4) * 100)}% on four.
          Fair prices have no cut, so they are not counted.
          Estimated chance is not a guarantee. 18+. <RgLink go={go}>Free, confidential help</RgLink>.
        </span>
      </p>
    </section>
  )
}

/**
 * @param {{ slate: Slate, slipApi: SlipApi, upcoming?: UpcomingDay[], retainedDates?: RetainedDate[],
 *   today?: string, setDate?: (date: string) => void }} props
 */
function Picker({ slate, slipApi, upcoming = [], retainedDates = [], today, setDate }) {
  const [sport, setSport] = useState('all')
  const [market, setMarket] = useState('any')
  const [minProb, setMinProb] = useState('0')
  const [q, setQ] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const query = useDeferredValue(q.trim())
  // A match that has kicked off can no longer be picked before the game: the list is checked
  // against the clock each minute (live 2026-12-14: games under way for hours were offered).
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])
  const started = useMemo(() => slate.sports.reduce((n, s) => n + s.matches.filter((m) => !m.result && hasStarted(m, now, slate.slateDate)).length, 0), [slate, now])
  // No filter can bring back a slate whose every match has kicked off or finished (live
  // 2026-12-14, late evening: "try another sport, market or a lower minimum chance").
  const anyOpen = useMemo(() => slate.sports.some((s) => s.matches.some((m) => !m.result && !hasStarted(m, now, slate.slateDate))), [slate, now])
  // The next later slate with matches: on a past day that is today's (in the dated list, not
  // among `upcoming`: live 2026-12-15, the 14th offered Wed 16 Dec and skipped the 15th).
  const todays = retainedDates.find((d) => d?.date === today)
  /** @type {Array<{ date?: string | null, matches: number }>} */
  const later = [...(todays ? [{ date: todays.date, matches: todays.total ?? 0 }] : []), ...upcoming]
  const next = later
    .flatMap((u) => (u?.date && u.date > slate.slateDate && u.matches > 0 ? [{ date: u.date, matches: u.matches }] : []))
    .sort((a, b) => (a.date < b.date ? -1 : 1))[0]

  const rows = useMemo(() => {
    const group = MARKET_FILTERS[market]
    const min = Number(minProb)
    return slate.sports
      .filter((s) => sport === 'all' || s.key === sport)
      .flatMap((s) => s.matches.filter((m) => !m.result && !hasStarted(m, now, slate.slateDate)).map((m) => ({ m, sport: s.key })))
      .filter(({ m }) => !query || matchesQuery(m, query))
      .map(({ m, sport: sk }) => ({
        m, sport: sk,
        options: dedupeByOutcome(selectionOptions(m, sk, slate.slateDate)).filter((o) => (!group || o.group === group) && (!min || (o.prob ?? 0) >= min)),
      }))
      .filter((r) => r.options.length)
  }, [slate, sport, market, minProb, query, now])

  const sports = SPORT_ORDER.filter((k) => slate.sports.some((s) => s.key === k))
  return (
    <Panel title="Add selections" meta={`Open matches on ${fmtDateShort(slate.slateDate)}`} id="picker-title" className="picker">
      <div className="toolbar picker-filters">
        <SearchBar value={q} onChange={(v) => { setQ(v); setLimit(PAGE) }} />
        <Select label="Sport" value={sport} options={[['all', 'All sports'], ...sports.map((k) => [k, sportMeta(k).name])]} onChange={(v) => { setSport(v); setLimit(PAGE) }} />
        <Select label="Market" value={market} options={MARKET_OPTIONS} onChange={(v) => { setMarket(v); setLimit(PAGE) }} />
        <Select label="Minimum estimated chance" value={minProb} options={CHANCE_OPTIONS} onChange={(v) => { setMinProb(v); setLimit(PAGE) }} />
      </div>
      {started > 0 && <p className="muted picker-note">{started} {started === 1 ? 'match has' : 'matches have'} kicked off and {started === 1 ? 'is' : 'are'} not listed.</p>}
      {!anyOpen ? (
        <EmptyState
          title="No open matches on this day"
          action={next && setDate ? <button type="button" className="btn" onClick={() => setDate(next.date)}>Open {fmtDateShort(next.date)}</button> : null}
        >
          Every match on {fmtDateShort(slate.slateDate)} has kicked off or finished.{next && setDate ? ` ${fmtDateShort(next.date)} has ${next.matches} ${next.matches === 1 ? 'match' : 'matches'}.` : ''}
        </EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState title="No selections match">Try another sport, market or a lower minimum chance.</EmptyState>
      ) : (
        <>
          <p className="muted picker-note">Prices marked “fair” or “est.” are BetPredict&apos;s own estimates. The others are bookmakers&apos; prices or were quoted by a source. <NumbersLink /></p>
          <ul className="pick-list">
            {rows.slice(0, limit).map(({ m, sport: sk, options }) => {
              const { Icon, name } = sportMeta(sk)
              return (
                <li key={`${sk}|${m.id}`} className="pick-match">
                  <div className="pick-teams"><Icon {...ICON} size={14} /><span className="sr-only">{name}:</span> <SectionHeading className="pick-name">{m.home} v {m.away}</SectionHeading> <span className="muted">{kickoffLabel(m, slate.slateDate) ?? 'TBC'}</span></div>
                  <ul className="pick-options">
                    {options.map((o) => {
                      const on = slipApi.has(o.key)
                      return (
                        <li key={o.key}>
                          <button
                            type="button"
                            className={`pick-opt ${on ? 'is-on' : ''}`}
                            aria-pressed={on}
                            onClick={() => slipApi.toggle(o)}
                            disabled={!on && slipApi.slip.legs.length >= MAX_LEGS}
                          >
                            {on ? <Minus {...ICON} size={14} /> : <Plus {...ICON} size={14} />}
                            <span className="pick-opt-label">
                              <span className="sr-only">{on ? 'Remove' : 'Add'} {m.home} v {m.away}:</span>{' '}
                              <span className="muted">{o.market}</span> {o.pick}
                            </span>
                            <span className="pick-opt-fig num">
                              <span className="sr-only">, odds</span>{' '}<OddsDisplay odds={o.odds} kind={o.oddsKind} /> ·{' '}
                              <span className="sr-only">estimated chance</span>{' '}{fmtProb(o.prob)}
                            </span>
                            {o.backers.length > 0 && <span className="pick-opt-src" aria-hidden="true">{o.backers.map((b) => <SourceBadge key={b} id={b} />)}</span>}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </li>
              )
            })}
          </ul>
          {rows.length > limit && (
            <button type="button" className="btn" onClick={() => setLimit((n) => n + PAGE)}>Show more matches ({rows.length - limit} more)</button>
          )}
        </>
      )}
    </Panel>
  )
}

const CURRENT = '__current__'

/** @param {{ slipApi: SlipApi, slates: Slates }} props */
function SavedList({ slipApi, slates }) {
  const focusAfter = useFocusAfter()
  const fmtOdds = useFmtOdds()
  const { saved, slip } = slipApi
  const [picked, setPicked] = useState(/** @type {string[]} */ ([]))
  const [open, setOpen] = useState(false)
  // The accumulator being built can join the comparison when it has legs and unsaved changes.
  const canCurrent = slip.legs.length > 0
  const ids = picked.filter((id) => (id === CURRENT ? canCurrent : saved.some((s) => s.id === id)))
  const toggle = (/** @type {string} */ id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < MAX_COMPARE ? [...p, id] : p))
  // `ids` keeps only saved ones that exist, so the lookup always finds its slip.
  const slips = ids.flatMap((id) => {
    if (id === CURRENT) return [{ ...slip, name: slip.name || 'Being built' }]
    const s = saved.find((x) => x.id === id)
    return s ? [s] : []
  })
  const showing = open && ids.length >= 2
  if (!saved.length) return <p className="muted panel-pad">Saved accumulators appear here.</p>
  const check = (/** @type {string} */ id, /** @type {string} */ label) => (
    <input type="checkbox" checked={ids.includes(id)} disabled={!ids.includes(id) && ids.length >= MAX_COMPARE} onChange={() => toggle(id)} aria-label={label} />
  )
  return (
    <>
    <div className="compare-bar">
      <p className="muted">Tick 2 or 3 to compare them side by side.</p>
      {canCurrent && <label className="compare-current">{check(CURRENT, 'Compare the accumulator being built')} Include the accumulator being built</label>}
      <button type="button" className="btn" disabled={ids.length < 2} onClick={() => setOpen(true)}>Compare ({ids.length})</button>
    </div>
    <TableScroll className="table-wrap">
      <table className="data-table">
        <caption className="sr-only">Saved accumulators</caption>
        <thead>
          <tr>
            <th scope="col"><span className="sr-only">Compare</span></th>
            <th scope="col">Name</th><th scope="col">Saved</th><th scope="col" className="ta-r">Selections</th><th scope="col" className="ta-r">Odds</th>
            <th scope="col" className="ta-r">Stake → return</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {saved.map((s) => {
            const sum = slipSummary(s)
            const { status } = gradeSlip(s, slates)
            return (
              <tr key={s.id} className={s.id === slipApi.slip.id ? 'is-current' : ''}>
                <td>{check(s.id, `Compare ${s.name}`)}</td>
                <td className="strong">{s.name}</td>
                <td className="num">{s.savedAt ? fmtDateTime(s.savedAt) : '—'}</td>
                <td className="ta-r num">{sum.legs}</td>
                <td className="ta-r num">{sum.combinedOdds != null ? fmtOdds(sum.combinedOdds) : '—'}</td>
                <td className="ta-r num">{sum.stake != null ? `${money(sum.stake, s.currency)} → ${money(sum.returns, s.currency)}` : '—'}</td>
                <td><ResultBadge status={status} /></td>
                <td className="row-actions">
                  <IconButton
                    icon={Ticket}
                    label={s.placedAt ? `Stop tracking ${s.name} as a placed bet` : `Track ${s.name} as a placed bet`}
                    active={Boolean(s.placedAt)}
                    aria-pressed={Boolean(s.placedAt)}
                    onClick={() => slipApi.setPlaced(s.id, !s.placedAt)}
                  />
                  <IconButton icon={FolderOpen} label={`Open ${s.name}`} onClick={() => slipApi.open(s.id)} />
                  <IconButton icon={CopyPlus} label={`Duplicate ${s.name}`} onClick={() => slipApi.duplicate(s.id)} />
                  <IconButton icon={Trash2} label={`Delete ${s.name}`} onClick={(e) => { focusAfter(besideItem(e.currentTarget, () => document.getElementById('saved-title'))); slipApi.removeSaved(s.id) }} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </TableScroll>
    {showing && <CompareAccumulators slips={slips} onClose={() => setOpen(false)} />}
    </>
  )
}

/**
 * `slate` is null while it loads (iteration 78, route `slateLater` in src/App.jsx): the slip, its
 * notice and the saved accumulators need no slate, so they draw at once and only the picker
 * waits. Opened directly on a slow phone, the page's largest paint (the slip's notice) came
 * about 0.4 s after the shell, once the whole slate had downloaded and parsed.
 * @param {{ slate: Slate | null, onAsk?: (() => void) | null, go?: (path: string) => void, upcoming?: UpcomingDay[],
 *   retainedDates?: RetainedDate[], today?: string, setDate?: (date: string) => void }} props
 */
export default function Builder({ slate, onAsk, go, upcoming, retainedDates, today, setDate }) {
  const slipApi = useSlipContext()
  const dates = [...slipApi.slip.legs, ...slipApi.saved.flatMap((s) => s.legs)].map((l) => l.date)
  // Until the slate is in, its date is unknown: asking for the legs' days now would fetch
  // today's slate a second time beside the one loading.
  const slates = useSlates(slate ? dates : [], slate)
  const [pasting, setPasting] = useState(false)
  const pasteButton = useRef(/** @type {HTMLButtonElement | null} */ (null))
  const focusAfter = useFocusAfter()
  const days = [...retainedDates?.flatMap((d) => d?.date ?? []) ?? [], ...upcoming?.map((u) => u.date) ?? []]
  const closePaste = (/** @type {() => HTMLElement | null} */ next) => { focusAfter(next); setPasting(false) }
  return (
    <div className="page">
      <div className="toolbar">
        <p className="toolbar-note">
          Build your own accumulator from the day's predictions. The accumulator you are building stays in this browser;
          saved accumulators {slipApi.sync && slipApi.sync.status !== 'local' ? 'are kept in your account' : 'stay in this browser until you sign in'}.
        </p>
        <button ref={pasteButton} type="button" className="btn" aria-expanded={pasting} onClick={() => setPasting((on) => !on)}><ClipboardPaste {...ICON} /> Paste a placed bet</button>
        {onAsk && <button type="button" className="btn" onClick={onAsk}><Sparkles {...ICON} /> Build with the assistant</button>}
        {/* Iteration 70: while the assistant's status loads (undefined), hold the button's place, as
            the Overview's quick actions do. At 375 px it wraps to a row of its own, and arriving
            late it pushed the whole builder down 56 px (CLS 0.056 of 0.062; 0.095 on CI). */}
        {onAsk === undefined && <span className="btn is-placeholder" aria-hidden="true"><Sparkles {...ICON} /> Build with the assistant</span>}
      </div>
      {pasting && (
        <PasteBet
          slate={slate} days={days} today={today ?? slate?.slateDate ?? ''} slipApi={slipApi}
          onClose={() => closePaste(() => pasteButton.current)} onDone={() => closePaste(() => document.getElementById('slip-title'))}
        />
      )}
      <div className="builder-grid">
        <SlipPanel slate={slate} slipApi={slipApi} slates={slates} go={go} />
        {slate
          ? <Picker slate={slate} slipApi={slipApi} upcoming={upcoming} retainedDates={retainedDates} today={today} setDate={setDate} />
          : (
            <Panel title="Add selections" meta="Loading the day's open matches" id="picker-title" className="picker">
              <LoadingSkeleton rows={8} label="Loading the matches to pick from" />
            </Panel>
          )}
      </div>
      <Panel title="Saved accumulators" meta="Graded from final scores when their matches finish." id="saved-title">
        <SyncNotice slipApi={slipApi} />
        <SavedList slipApi={slipApi} slates={slates} />
      </Panel>
    </div>
  )
}
