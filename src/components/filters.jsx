import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Search, SlidersHorizontal, X, RotateCcw } from 'lucide-react'
import { ICON, IconButton } from './ui.jsx'
import { fmtDateShort, slateToday } from '../lib/format.js'
import { sportMeta, SPORT_ORDER } from '../lib/catalog.js'
import {
  STATUS_OPTIONS, TYPE_OPTIONS, OUTCOME_OPTIONS, AGREEMENT_OPTIONS, ODDS_OPTIONS, VALUE_OPTIONS, activeFilterCount, FILTER_DEFAULTS,
} from '../lib/matches.js'

const count = (/** @type {number} */ n) => `${n} match${n === 1 ? '' : 'es'}`

/** Scroll `strip` sideways so `el` is in its middle. @param {Element | null} strip @param {Element | null | undefined} el */
function centreIn(strip, el) {
  if (!strip || !el) return
  const a = strip.getBoundingClientRect()
  const b = el.getBoundingClientRect()
  strip.scrollLeft += b.left + b.width / 2 - (a.left + a.width / 2)
}

/**
 * One strip of days, oldest to newest, so the arrows and the strip run the same way: each retained
 * day with its settled record. With `ahead` (Predictions) it runs on through today to the next days,
 * which had a second date picker of their own (P-1, 2026-12-22). `dates` are newest first.
 */
// Each day is named by its date, today's as "Today" (live 2026-12-14: the newest day was called
// "Latest", beside the "Today Mon 14 Dec" switch, and read "Latest 105" with no date).
/**
 * @typedef {{ date: string, settled?: number | null, won?: number | null, lost?: number | null, total?: number | null }} DayRow
 * @typedef {ReadonlyArray<{ date: string, matches: number, tickets: number }>} Upcoming the next days' slate summaries
 * @typedef {ReadonlyArray<ReadonlyArray<string>>} Options [value, label] pairs
 */
/**
 * `ahead.days` are the next dates; one without a summary in `ahead.upcoming` has no previews yet
 * and cannot be opened.
 * @param {{ dates: DayRow[], value?: string | null, onChange: (date: string) => void, today?: string,
 *   ahead?: { days: string[], upcoming: Upcoming } | null }} props
 */
export function DateNavigator({ dates, value, onChange, today = slateToday(), ahead = null }) {
  const stripRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const past = [...dates].reverse()
  if (ahead && !dates.some((d) => d.date === today)) past.push({ date: today })
  /** @type {Array<DayRow & { off?: boolean }>} */
  const days = [...past, ...(ahead?.days ?? []).filter((d) => !dates.some((x) => x.date === d)).map((date) => {
    const u = ahead?.upcoming.find((x) => x.date === date)
    return u ? { date, total: u.matches } : { date, off: true }
  })]
  // Centre the chosen day, also once the days have loaded, moving the strip only and not the page.
  useLayoutEffect(() => {
    centreIn(stripRef.current, stripRef.current?.querySelector('[aria-current="date"]'))
  }, [value, days.length])
  if (!days.length) return null
  const open = days.filter((d) => !d.off)
  const idx = open.findIndex((d) => d.date === value)
  const older = idx > 0 ? open[idx - 1]?.date ?? null : null
  const newer = idx >= 0 ? open[idx + 1]?.date ?? null : null
  return (
    <nav className="datenav" aria-label={ahead ? 'Days' : 'Past days'}>
      <IconButton icon={ChevronLeft} label="Previous day" disabled={!older} onClick={() => { if (older) onChange(older) }} />
      {/* The browser leaves a day reached with Tab where it is if an edge of it shows (WCAG 2.4.11).
          Only for the keyboard: moving a day under a press would lose the click. */}
      <div className="datenav-strip" ref={stripRef} onFocus={(e) => { if (e.target.matches(':focus-visible')) centreIn(e.currentTarget, e.target) }}>
        {days.map((d) => {
          const on = d.date === value
          const named = d.date === today ? 'Today' : d.date === ahead?.days[0] ? 'Tomorrow' : null
          return (
            <button
              type="button"
              key={d.date}
              className={`daychip ${on ? 'is-on' : ''}`}
              aria-current={on ? 'date' : undefined}
              disabled={d.off}
              title={d.off ? 'No previews for this day yet' : undefined}
              onClick={() => onChange(d.date)}
              // One name that starts with the visible text (WCAG 2.5.3). Built from separate
              // spans it read "Sat 12 Dec , 101 won 115 lost" (2026-12-13). A day with nothing
              // settled shows its match count with the word: a bare "107" beside "103–69" read
              // as a score (2026-12-14).
              aria-label={`${named ? `${named}, ` : ''}${fmtDateShort(d.date)}${d.off ? ', no previews yet' : d.settled ? `, ${d.won} won ${d.lost} lost` : d.total != null ? `, ${count(d.total)}` : ''}`}
            >
              <span className="daychip-day">{named ?? fmtDateShort(d.date)}</span>
              {/* A day ahead keeps its count's room while it loads, so the strip does not move. */}
              {d.off
                ? <span className="daychip-rec num is-placeholder" aria-hidden="true">000 matches</span>
                : <span className="daychip-rec num" aria-hidden="true">{d.settled ? <>{d.won}<i> won</i><b>W</b> · {d.lost}<i> lost</i><b>L</b></> : d.total != null ? count(d.total) : ''}</span>}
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
 * previews have put games on it.
 */
/**
 * @param {{ today: string, value?: string | null, days?: string[], upcoming?: Array<{ date: string, matches: number, tickets: number }>,
 *   onChange: (date: string) => void }} props
 */
export function DaySwitch({ today, value, days = [], upcoming = [], onChange }) {
  return (
    <div className="segmented day-switch" role="group" aria-label="Day">
      <button type="button" aria-pressed={value === today} className={value === today ? 'is-on' : ''} onClick={() => onChange(today)}>
        Today <span className="muted">{fmtDateShort(today)}</span>
      </button>
      {days.map((d, i) => {
        const u = upcoming.find((x) => x.date === d)
        const on = Boolean(u) && value === d
        // "Wed 30 Dec" as the day's name and its date, like the others: on a phone the date goes under it.
        const [name, ...date] = fmtDateShort(d).split(' ')
        return (
          <button
            key={d}
            type="button"
            aria-pressed={on}
            className={on ? 'is-on' : ''}
            disabled={!u}
            title={u ? `${u.matches} matches, ${u.tickets} provisional accumulators` : `No previews for ${i === 0 ? "tomorrow's" : `${fmtDateShort(d)}'s`} games yet`}
            onClick={() => onChange(d)}
          >
            {i === 0 ? 'Tomorrow' : name} <span className="muted">{i === 0 ? fmtDateShort(d) : date.join(' ')}</span>{' '}
            {/* The count's room is kept while it loads (a hidden "000"), so the button does not
                grow to two lines when it arrives and shove the page down (CLS, live 2026-12-14). */}
            {u ? <span className="sporttab-count num">{u.matches}</span> : <span className="sporttab-count num is-placeholder" aria-hidden="true">000</span>}
          </button>
        )
      })}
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

/** The filters a wide screen always shows (P-6: eight dropdowns at once). */
const FIRST_FILTERS = /** @type {const} */ (['status', 'source', 'market'])

/**
 * Secondary filters. A wide screen shows the first three and "More filters"; a small one keeps
 * them all behind "Filters". The two buttons share one state, and the stylesheet shows one.
 * @param {{ filters: import('../lib/matches.js').Filters, facets: { sources: string[], markets: string[] },
 *   sourceNames: Record<string, { name?: string } | undefined>, onChange: (patch: Partial<import('../lib/matches.js').Filters>) => void, onReset: () => void }} props
 */
export function FilterPanel({ filters, facets, sourceNames, onChange, onReset }) {
  const [open, setOpen] = useState(false)
  const n = activeFilterCount(filters)
  const more = n - FIRST_FILTERS.filter((k) => filters[k] !== FILTER_DEFAULTS[k]).length
  const toggle = { type: /** @type {const} */ ('button'), 'aria-expanded': open, onClick: () => setOpen((v) => !v) }
  return (
    <div className={`filterpanel ${open ? 'is-open' : ''}`}>
      <button {...toggle} className="btn btn--ghost filterpanel-toggle">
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
        <Select
          label="Market"
          value={filters.market}
          options={[['all', 'Any market'], ...facets.markets.map((m) => /** @type {const} */ ([m, m]))]}
          onChange={(v) => onChange({ market: v })}
        />
        <button {...toggle} className="btn btn--ghost filterpanel-more">
          <SlidersHorizontal {...ICON} /> {open ? 'Fewer' : 'More'} filters{more > 0 && <>{' '}<span className="pill num">{more}</span>{' '}<span className="sr-only">active</span></>}
        </button>
        <div className="filterpanel-rest">
          <Select label="Prediction type" value={filters.type} options={TYPE_OPTIONS} onChange={(v) => onChange({ type: v })} />
          <Select label="Top pick outcome" value={filters.outcome} options={OUTCOME_OPTIONS} onChange={(v) => onChange({ outcome: v })} />
          <Select label="Source agreement" value={filters.agreement} options={AGREEMENT_OPTIONS} onChange={(v) => onChange({ agreement: v })} />
          <Select label="Odds availability" value={filters.odds} options={ODDS_OPTIONS} onChange={(v) => onChange({ odds: v })} />
          <Select label="Expected value" value={filters.value} options={VALUE_OPTIONS} onChange={(v) => onChange({ value: v })} />
        </div>
        {n > 0 && (
          <button type="button" className="btn btn--ghost" onClick={onReset}>
            <RotateCcw {...ICON} size={14} /> Reset filters
          </button>
        )}
      </div>
    </div>
  )
}
