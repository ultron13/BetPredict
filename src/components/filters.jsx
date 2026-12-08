import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Search, SlidersHorizontal, X, RotateCcw } from 'lucide-react'
import { ICON, IconButton } from './ui.jsx'
import { fmtDateShort } from '../lib/format.js'
import { sportMeta, SPORT_ORDER } from '../lib/catalog.js'
import {
  STATUS_OPTIONS, TYPE_OPTIONS, OUTCOME_OPTIONS, AGREEMENT_OPTIONS, ODDS_OPTIONS, activeFilterCount,
} from '../lib/matches.js'

/**
 * Rolling-history navigator: older/newer arrows plus a strip of retained days,
 * each showing its settled record. `dates` are newest first.
 */
export function DateNavigator({ dates, value, onChange }) {
  const idx = dates.findIndex((d) => d.date === value)
  const stripRef = useRef(null)
  useEffect(() => {
    stripRef.current?.querySelector('[aria-current="date"]')?.scrollIntoView?.({ block: 'nearest', inline: 'center' })
  }, [value])
  if (!dates.length) return null
  const older = idx >= 0 && idx < dates.length - 1 ? dates[idx + 1].date : null
  const newer = idx > 0 ? dates[idx - 1].date : null
  return (
    <nav className="datenav" aria-label="Retained days">
      <IconButton icon={ChevronLeft} label="Previous day" disabled={!older} onClick={() => onChange(older)} />
      <div className="datenav-strip" ref={stripRef}>
        {dates.map((d, i) => {
          const on = d.date === value
          return (
            <button
              type="button"
              key={d.date}
              className={`daychip ${on ? 'is-on' : ''}`}
              aria-current={on ? 'date' : undefined}
              onClick={() => onChange(d.date)}
            >
              {/* Visible text is part of the name (WCAG 2.5.3); the rest is for screen readers. */}
              <span className="daychip-day">{i === 0 ? 'Latest' : fmtDateShort(d.date)}</span>
              <span className="sr-only">{`${i === 0 ? `, ${fmtDateShort(d.date)}` : ''}${d.settled ? `, ${d.won} won ${d.lost} lost` : d.total != null ? `, ${d.total} matches` : ''}`}</span>
              <span className="daychip-rec num" aria-hidden="true">{d.settled ? `${d.won}–${d.lost}` : `${d.total ?? ''}`}</span>
            </button>
          )
        })}
      </div>
      <IconButton icon={ChevronRight} label="Next day" disabled={!newer} onClick={() => onChange(newer)} />
    </nav>
  )
}

/**
 * The "Today" and "Tomorrow" sections (I-20). `upcoming` is tomorrow's slate summary
 * ({ date, matches, tickets }) or null: tomorrow is offered once previews have put games on it.
 */
export function DaySwitch({ today, value, upcoming, onChange }) {
  const onTomorrow = upcoming && value === upcoming.date
  return (
    <div className="segmented day-switch" role="group" aria-label="Day">
      <button type="button" aria-pressed={value === today} className={value === today ? 'is-on' : ''} onClick={() => onChange(today)}>
        Today <span className="muted">{fmtDateShort(today)}</span>
      </button>
      <button
        type="button"
        aria-pressed={Boolean(onTomorrow)}
        className={onTomorrow ? 'is-on' : ''}
        disabled={!upcoming}
        title={upcoming ? `${upcoming.matches} matches, ${upcoming.tickets} provisional tickets` : "No previews for tomorrow's games yet"}
        onClick={() => onChange(upcoming.date)}
      >
        Tomorrow {upcoming && <><span className="muted">{fmtDateShort(upcoming.date)}</span> <span className="sporttab-count num">{upcoming.matches}</span></>}
      </button>
    </div>
  )
}

/** Sport tabs with live match counts; "All" first. */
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

export function Select({ label, value, options, onChange }) {
  return (
    <label className="select">
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  )
}

/** Secondary filters, collapsible on small screens. */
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
          options={[['all', 'Any source'], ...facets.sources.map((s) => [s, sourceNames[s]?.name || s])]}
          onChange={(v) => onChange({ source: v })}
        />
        <Select label="Prediction type" value={filters.type} options={TYPE_OPTIONS} onChange={(v) => onChange({ type: v })} />
        <Select
          label="Market"
          value={filters.market}
          options={[['all', 'Any market'], ...facets.markets.map((m) => [m, m])]}
          onChange={(v) => onChange({ market: v })}
        />
        <Select label="Top pick outcome" value={filters.outcome} options={OUTCOME_OPTIONS} onChange={(v) => onChange({ outcome: v })} />
        <Select label="Source agreement" value={filters.agreement} options={AGREEMENT_OPTIONS} onChange={(v) => onChange({ agreement: v })} />
        <Select label="Odds availability" value={filters.odds} options={ODDS_OPTIONS} onChange={(v) => onChange({ odds: v })} />
        {n > 0 && (
          <button type="button" className="btn btn--ghost" onClick={onReset}>
            <RotateCcw {...ICON} size={14} /> Reset filters
          </button>
        )}
      </div>
    </div>
  )
}
