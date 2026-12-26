import { useDeferredValue, useMemo } from 'react'
import { RotateCcw } from 'lucide-react'
import { MatchList } from '../components/MatchRow.jsx'
import { DateNavigator, SportSelector, SearchBar, FilterPanel } from '../components/filters.jsx'
import { EmptyState, ICON } from '../components/ui.jsx'
import { filterMatches, filterFacets, FILTER_DEFAULTS, hasPick } from '../lib/matches.js'
import { RgNotice } from '../components/rg.jsx'
import { fmtDateShort } from '../lib/format.js'
import { sportMeta } from '../lib/catalog.js'
import { FollowingFilter } from '../components/follow.jsx'
import { useFollowed, hasFollowed } from '../hooks/useFollowed.js'

/**
 * A day with no match at all (live 2026-12-25: this read "No matches fit these filters", with a
 * Reset button, though no filter was set). Offers the next day that has some.
 * @param {{ date?: string | null, today?: string | null, upcoming?: Array<{ date: string, matches: number }>, setDate: (date: string) => void,
 *   finished: boolean, go: (path: string, extra?: Record<string, string | null>) => void }} props finished: today's matches are hidden because they are over
 */
function EmptyDay({ date, today, upcoming = [], setDate, finished, go }) {
  const current = !date || date === today
  if (finished) {
    return <EmptyState title="Today's matches are all finished" action={<button type="button" className="btn" onClick={() => go('/results', { date: date ?? null })}>See today's results</button>} />
  }
  const next = upcoming.find((u) => u.matches > 0 && u.date !== date)
  return (
    <EmptyState
      title={`No matches listed for ${current ? 'today' : fmtDateShort(date)}`}
      action={next && <button type="button" className="btn" onClick={() => setDate(next.date)}>See {fmtDateShort(next.date)} ({next.matches} {next.matches === 1 ? 'match' : 'matches'})</button>}
    >
      {current ? 'None of our sources lists a match yet. They are checked again every hour.' : 'Choose another day above.'}
    </EmptyState>
  )
}

/**
 * @typedef {import('../lib/matches.js').Filters} Filters
 * @param {{ matches: import('../lib/matches.js').ViewMatch[], allMatches?: import('../lib/matches.js').ViewMatch[], filters: Filters, setFilters: (patch: Partial<Filters>) => void,
 *   dates: import('../hooks/useAppData.js').DateList, date?: string | null, setDate: (date: string) => void,
 *   sourcesMap: import('../components/predictions.jsx').SlateCtx['sources'], go: (path: string, extra?: Record<string, string | null>) => void, params?: URLSearchParams | null,
 *   upcoming?: Array<{ date: string, matches: number, tickets: number }>, today?: string | null, days?: string[] }} props
 */
export default function Predictions({ matches, allMatches = matches, filters, setFilters, dates, date, setDate, sourcesMap, go, params, upcoming, today, days }) {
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
  const followed = useFollowed()
  const mine = deferred.teams === 'followed'
  const visible = useMemo(() => {
    const list = filterMatches(matches, deferred)
    return mine ? list.filter((m) => hasFollowed(followed, m)) : list
  }, [matches, deferred, mine, followed])
  const reset = () => setFilters(Object.fromEntries(Object.entries(FILTER_DEFAULTS).filter(([k]) => k !== 'sport')))
  const inSport = filters.sport === 'all' ? matches.length : counts[filters.sport] || 0
  // Live 2026-12-13: about half of a slate's matches have no tip, and the list opened on one.
  const noPick = useMemo(() => matches.filter((m) => (filters.sport === 'all' || m.sportKey === filters.sport) && !hasPick(m)).length, [matches, filters.sport])

  return (
    <div className="page page--predictions">
      <div className="toolbar">
        <DateNavigator dates={dates} value={date} onChange={setDate} today={today ?? undefined} ahead={today ? { days: days ?? [], upcoming: upcoming ?? [] } : null} />
      </div>
      <SportSelector counts={counts} value={filters.sport} onChange={(sport) => setFilters({ sport })} />
      <div className="toolbar toolbar--filters">
        <SearchBar value={filters.q} onChange={(q) => setFilters({ q })} />
        <FilterPanel filters={filters} facets={facets} sourceNames={sourcesMap} onChange={setFilters} onReset={reset} />
      </div>
      <FollowingFilter matches={matches} on={filters.teams === 'followed'} onChange={(on) => setFilters({ teams: on ? 'followed' : 'all' })} />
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
      ) : !matches.length ? (
        <EmptyDay finished={allMatches.length > 0} go={go} date={date} today={today} upcoming={upcoming} setDate={setDate} />
      ) : !inSport ? (
        <EmptyState
          title={`No ${sportMeta(filters.sport).name.toLowerCase()} matches ${allMatches.some((m) => m.sportKey === filters.sport) ? 'left today' : 'on this day'}`}
          action={<button type="button" className="btn" onClick={() => setFilters({ sport: 'all' })}>Show all sports</button>}
        />
      ) : (
        <EmptyState
          title={filters.q ? `No team matches “${filters.q}”` : mine ? 'No match you follow' : 'No matches fit these filters'}
          action={<button type="button" className="btn" onClick={reset}><RotateCcw {...ICON} size={14} /> Reset filters</button>}
        >
          {mine && !followed.length ? 'You follow nothing yet. Open a match and press Follow beside a team or its competition.' : 'Try another sport or day, or clear the search and filters.'}
        </EmptyState>
      )}
      <RgNotice go={go}>Predictions are opinions and estimates, not guarantees.</RgNotice>
    </div>
  )
}
