import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Search, SlidersHorizontal, X, RotateCcw } from 'lucide-react'
import { ICON, IconButton } from './ui.jsx'
import { fmtDateShort, slateToday } from '../lib/format.js'
import { sportMeta, SPORT_ORDER } from '../lib/catalog.js'
import {
  STATUS_OPTIONS, TYPE_OPTIONS, OUTCOME_OPTIONS, AGREEMENT_OPTIONS, ODDS_OPTIONS, VALUE_OPTIONS, activeFilterCount,
} from '../lib/matches.js'

/**
 * Rolling-history navigator: older/newer arrows plus a strip of retained days,
 * each showing its settled record. `dates` are newest first.
 */
// Each day is named by its date, today's as "Today" (live 2026-12-14: the newest day was called
// "Latest", beside the "Today Mon 14 Dec" switch, and read "Latest 105" with no date).
/**
 * @typedef {{ date: string, settled?: number | null, won?: number | null, lost?: number | null, total?: number | null }} DayRow
 * @typedef {ReadonlyArray<ReadonlyArray<string>>} Options [value, label] pairs
 */
/** @param {{ dates: DayRow[], value?: string | null, onChange: (date: string) => void, today?: string }} props */
export function DateNavigator({ dates, value, onChange, today = slateToday() }) {
  const idx = dates.findIndex((d) => d.date === value)
  const stripRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  useEffect(() => {
    stripRef.current?.querySelector('[aria-current="date"]')?.scrollIntoView?.({ block: 'nearest', inline: 'center' })
  }, [value])
  if (!dates.length) return null
  const older = idx >= 0 && idx < dates.length - 1 ? dates[idx + 1]?.date ?? null : null
  const newer = idx > 0 ? dates[idx - 1]?.date ?? null : null
  return (
    <nav className="datenav" aria-label="Retained days">
      <IconButton icon={ChevronLeft} label="Previous day" disabled={!older} onClick={() => { if (older) onChange(older) }} />
      <div className="datenav-strip" ref={stripRef}>
        {dates.map((d) => {
          const on = d.date === value
          return (
            <button
              type="button"
              key={d.date}
              className={`daychip ${on ? 'is-on' : ''}`}
              aria-current={on ? 'date' : undefined}
              onClick={() => onChange(d.date)}
              // One name that starts with the visible text (WCAG 2.5.3). Built from separate
              // spans it read "Sat 12 Dec , 101 won 115 lost" (2026-12-13). A day with nothing
              // settled shows its match count with the word: a bare "107" beside "103–69" read
              // as a score (2026-12-14).
              aria-label={`${d.date === today ? `Today, ${fmtDateShort(d.date)}` : fmtDateShort(d.date)}${d.settled ? `, ${d.won} won ${d.lost} lost` : d.total != null ? `, ${d.total} matches` : ''}`}
            >
              <span className="daychip-day">{d.date === today ? 'Today' : fmtDateShort(d.date)}</span>
              <span className="daychip-rec num" aria-hidden="true">{d.settled ? `${d.won}–${d.lost}` : d.total != null ? `${d.total} matches` : ''}</span>
            </button>
          )
        })}
      </div>
      <IconButton icon={ChevronRight} label="Next day" disabled={!newer} onClick={() => { if (newer) onChange(newer) }} />
    </nav>
  )
}

/**
 * The "Today", "Tomorrow" and day-after sections (I-20, I-21). `days` are the next dates;
 * `upcoming` their slate summaries ([{ date, matches, tickets }]): a day is offered once
 * previews have put games on it. `extra` is put after the days (the Mixed view).
 */
/**
 * @param {{ today: string, value?: string | null, days?: string[], upcoming?: Array<{ date: string, matches: number, tickets: number }>,
 *   onChange: (date: string) => void, extra?: import('react').ReactNode }} props
 */
export function DaySwitch({ today, value, days = [], upcoming = [], onChange, extra = null }) {
  return (
    <div className="segmented day-switch" role="group" aria-label="Day">
      <button type="button" aria-pressed={value === today} className={value === today ? 'is-on' : ''} onClick={() => onChange(today)}>
        Today <span className="muted">{fmtDateShort(today)}</span>
      </button>
      {days.map((d, i) => {
        const u = upcoming.find((x) => x.date === d)
        const on = Boolean(u) && value === d
        const label = i === 0 ? 'Tomorrow' : fmtDateShort(d)
        return (
          <button
            key={d}
            type="button"
            aria-pressed={on}
            className={on ? 'is-on' : ''}
            disabled={!u}
            title={u ? `${u.matches} matches, ${u.tickets} provisional tickets` : `No previews for ${i === 0 ? "tomorrow's" : `${fmtDateShort(d)}'s`} games yet`}
            onClick={() => onChange(d)}
          >
            {label} {i === 0 && <span className="muted">{fmtDateShort(d)}</span>}{' '}
            {/* The count's room is kept while it loads (a hidden "000"), so the button does not
                grow to two lines when it arrives and shove the page down (CLS, live 2026-12-14). */}
            {u ? <span className="sporttab-count num">{u.matches}</span> : <span className="sporttab-count num is-placeholder" aria-hidden="true">000</span>}
          </button>
        )
      })}
      {extra}
    </div>
  )
}

/**
 * Sport tabs with live match counts; "All" first.
 * @param {{ counts: Record<string, number>, value: string, onChange: (sport: string) => void }} props
 */
export function SportSelector({ counts, value, onChange }) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  const keys = SPORT_ORDER.filter((k) => counts[k] != null)
  return (
    <div className="sporttabs" role="tablist" aria-label="Sport">
      <button type="button" role="tab" aria-selected={value === 'all'} className={`sporttab ${value === 'all' ? 'is-on' : ''}`} onClick={() => onChange('all')}>
        All sports <span className="sporttab-count num">{total}</span>
      </button>
      {keys.map((k) => {
        const { Icon, name } = sportMeta(k)
        return (
          <button type="button" role="tab" key={k} aria-selected={value === k} className={`sporttab ${value === k ? 'is-on' : ''}`} onClick={() => onChange(k)}>
            <Icon {...ICON} size={15} /> {name} <span className="sporttab-count num">{counts[k]}</span>
          </button>
        )
      })}
    </div>
  )
}

/** Team search. Typing is local and instant; the parent filters via deferred value. */
/** @param {{ value: string, onChange: (q: string) => void, placeholder?: string }} props */
export function SearchBar({ value, onChange, placeholder = 'Search teams' }) {
  return (
    <label className="search">
      <Search {...ICON} />
      <span className="sr-only">{placeholder}</span>
      <input type="search" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      {value && <IconButton icon={X} label="Clear search" className="search-clear" onClick={() => onChange('')} />}
    </label>
  )
}

// A value the options do not hold (a link from another day, or one made before the Market
// filter listed groups, live 2026-12-14) is still applied: it is shown as an option of its own,
// so the control never reads "Any …" while hiding every match.
/** @param {{ label: string, value: string, options: Options, onChange: (value: string) => void }} props */
export function Select({ label, value, options, onChange }) {
  /** @type {Options} */
  const shown = value == null || options.some(([v]) => v === value) ? options : [...options, /** @type {const} */ ([value, value])]
  return (
    <label className="select">
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        {shown.map(([v = '', l = v]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  )
}

/**
 * Secondary filters, collapsible on small screens.
 * @param {{ filters: import('../lib/matches.js').Filters, facets: { sources: string[], markets: string[] },
 *   sourceNames: Record<string, { name?: string } | undefined>, onChange: (patch: Partial<import('../lib/matches.js').Filters>) => void, onReset: () => void }} props
 */
export function FilterPanel({ filters, facets, sourceNames, onChange, onReset }) {
  const [open, setOpen] = useState(false)
  const n = activeFilterCount(filters)
  return (
    <div className={`filterpanel ${open ? 'is-open' : ''}`}>
      <button type="button" className="btn btn--ghost filterpanel-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <SlidersHorizontal {...ICON} /> Filters{n > 0 && <span className="pill num">{n}</span>}
      </button>
      <div className="filterpanel-body">
        <Select label="Match status" value={filters.status} options={STATUS_OPTIONS} onChange={(v) => onChange({ status: v })} />
        <Select
          label="Prediction source"
          value={filters.source}
          options={[['all', 'Any source'], ...facets.sources.map((s) => /** @type {const} */ ([s, sourceNames[s]?.name || s]))]}
          onChange={(v) => onChange({ source: v })}
        />
        <Select label="Prediction type" value={filters.type} options={TYPE_OPTIONS} onChange={(v) => onChange({ type: v })} />
        <Select
          label="Market"
          value={filters.market}
          options={[['all', 'Any market'], ...facets.markets.map((m) => /** @type {const} */ ([m, m]))]}
          onChange={(v) => onChange({ market: v })}
        />
        <Select label="Top pick outcome" value={filters.outcome} options={OUTCOME_OPTIONS} onChange={(v) => onChange({ outcome: v })} />
        <Select label="Source agreement" value={filters.agreement} options={AGREEMENT_OPTIONS} onChange={(v) => onChange({ agreement: v })} />
        <Select label="Odds availability" value={filters.odds} options={ODDS_OPTIONS} onChange={(v) => onChange({ odds: v })} />
        <Select label="Expected value" value={filters.value} options={VALUE_OPTIONS} onChange={(v) => onChange({ value: v })} />
        {n > 0 && (
          <button type="button" className="btn btn--ghost" onClick={onReset}>
            <RotateCcw {...ICON} size={14} /> Reset filters
          </button>
        )}
      </div>
    </div>
  )
}
