import { useDeferredValue, useMemo } from 'react'
import { RotateCcw, Star } from 'lucide-react'
import { MatchList } from '../components/MatchRow.jsx'
import { DateNavigator, DaySwitch, SportSelector, SearchBar, FilterPanel } from '../components/filters.jsx'
import { EmptyState, ICON } from '../components/ui.jsx'
import { filterMatches, filterFacets, FILTER_DEFAULTS, hasPick } from '../lib/matches.js'
import { RgNotice } from '../components/rg.jsx'
import { usePrefs, involvesFollowed } from '../hooks/usePrefs.js'

export default function Predictions({ matches, filters, setFilters, dates, date, setDate, sourcesMap, go, params, upcoming, today, days }) {
  // ?match=<id> (from the assistant's fixture cards): that row opens and scrolls into view.
  const target = params?.get?.('match') || null
  // The input updates immediately; the (cheap but wide) list filter follows deferred.
  const deferred = useDeferredValue(filters)
  const facets = useMemo(() => filterFacets(matches), [matches])
  const counts = useMemo(() => {
    const c = {}
    for (const m of matches) c[m.sportKey] = (c[m.sportKey] || 0) + 1
    return c
  }, [matches])
  const { followed, isFollowed } = usePrefs()
  const visible = useMemo(() => filterMatches(matches, deferred, { isFollowed }), [matches, deferred, isFollowed])
  const mineCount = useMemo(() => matches.filter((m) => involvesFollowed(m, isFollowed)).length, [matches, isFollowed])
  const onlyMine = filters.teams === 'followed'
  const reset = () => setFilters(Object.fromEntries(Object.keys(FILTER_DEFAULTS).filter((k) => k !== 'sport').map((k) => [k, FILTER_DEFAULTS[k]])))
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
        {(followed.length > 0 || onlyMine) && (
          <button type="button" className={`btn btn--ghost my-teams ${onlyMine ? 'is-on' : ''}`} aria-pressed={onlyMine} onClick={() => setFilters({ teams: onlyMine ? 'all' : 'followed' })}>
            <Star {...ICON} size={14} fill={onlyMine ? 'currentColor' : 'none'} /> My teams <span className="pill num">{mineCount}</span>
          </button>
        )}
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
          title={filters.q ? `No team matches “${filters.q}”` : onlyMine ? 'None of your teams play on this day' : 'No matches fit these filters'}
          action={<button type="button" className="btn" onClick={reset}><RotateCcw {...ICON} size={14} /> Reset filters</button>}
        >
          {onlyMine ? 'Try another day, or follow more teams: open a match and choose Follow.' : 'Try another sport or day, or clear the search and filters.'}
        </EmptyState>
      )}
      <RgNotice go={go}>Predictions are opinions and estimates, not guarantees.</RgNotice>
    </div>
  )
}
