import { useDeferredValue, useMemo } from 'react'
import { RotateCcw } from 'lucide-react'
import { MatchList } from '../components/MatchRow.jsx'
import { DateNavigator, DaySwitch, SportSelector, SearchBar, FilterPanel } from '../components/filters.jsx'
import { EmptyState, ICON } from '../components/ui.jsx'
import { filterMatches, filterFacets, FILTER_DEFAULTS, hasPick } from '../lib/matches.js'
import { RgNotice } from '../components/rg.jsx'

/**
 * @typedef {import('../lib/matches.js').Filters} Filters
 * @param {{ matches: import('../lib/matches.js').ViewMatch[], filters: Filters, setFilters: (patch: Partial<Filters>) => void,
 *   dates: import('../hooks/useAppData.js').DateList, date?: string | null, setDate: (date: string) => void,
 *   sourcesMap: import('../components/predictions.jsx').SlateCtx['sources'], go: (path: string) => void, params?: URLSearchParams | null,
 *   upcoming?: Array<{ date: string, matches: number, tickets: number }>, today?: string | null, days?: string[] }} props
 */
export default function Predictions({ matches, filters, setFilters, dates, date, setDate, sourcesMap, go, params, upcoming, today, days }) {
  // ?match=<id> (from the assistant's fixture cards): that row opens and scrolls into view.
  const target = params?.get?.('match') || null
  // The input updates immediately; the (cheap but wide) list filter follows deferred.
  const deferred = useDeferredValue(filters)
  const facets = useMemo(() => filterFacets(matches), [matches])
  const counts = useMemo(() => {
    /** @type {Record<string, number>} */
    const c = {}
    for (const m of matches) c[m.sportKey] = (c[m.sportKey] || 0) + 1
    return c
  }, [matches])
  const visible = useMemo(() => filterMatches(matches, deferred), [matches, deferred])
  const reset = () => setFilters(Object.fromEntries(Object.entries(FILTER_DEFAULTS).filter(([k]) => k !== 'sport')))
  const inSport = filters.sport === 'all' ? matches.length : counts[filters.sport] || 0
  // Live 2026-12-13: about half of a slate's matches have no tip, and the list opened on one.
  const noPick = useMemo(() => matches.filter((m) => (filters.sport === 'all' || m.sportKey === filters.sport) && !hasPick(m)).length, [matches, filters.sport])

  return (
    <div className="page page--predictions">
      <div className="toolbar">
        {today && <DaySwitch today={today} value={date} days={days} upcoming={upcoming} onChange={setDate} />}
        <DateNavigator dates={dates} value={date} onChange={setDate} />
      </div>
      <SportSelector counts={counts} value={filters.sport} onChange={(sport) => setFilters({ sport })} />
      <div className="toolbar toolbar--filters">
        <SearchBar value={filters.q} onChange={(q) => setFilters({ q })} />
        <FilterPanel filters={filters} facets={facets} sourceNames={sourcesMap} onChange={setFilters} onReset={reset} />
      </div>
      <p className="result-count" aria-live="polite">
        Showing <strong className="num">{visible.length}</strong> of <span className="num">{inSport}</span> matches
        {filters.type === 'all' && noPick > 0 && (
          <>
            {' · '}
            <button type="button" className="btn btn--ghost" onClick={() => setFilters({ type: 'picked' })}>
              Hide the {noPick} with no pick
            </button>
          </>
        )}
      </p>
      {visible.length ? (
        <MatchList matches={visible} showSport={filters.sport === 'all'} target={target} />
      ) : (
        <EmptyState
          title={filters.q ? `No team matches “${filters.q}”` : 'No matches fit these filters'}
          action={<button type="button" className="btn" onClick={reset}><RotateCcw {...ICON} size={14} /> Reset filters</button>}
        >
          Try another sport or day, or clear the search and filters.
        </EmptyState>
      )}
      <RgNotice go={go}>Predictions are opinions and estimates, not guarantees.</RgNotice>
    </div>
  )
}
