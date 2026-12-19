import { useMemo } from 'react'
import { Panel, EmptyState, ICON } from '../components/ui.jsx'
import { MatchList } from '../components/MatchRow.jsx'
import { DateNavigator } from '../components/filters.jsx'
import { disagrees } from '../lib/matches.js'
import { Split } from 'lucide-react'

/**
 * Matches where at least one external expert gave a match-result verdict, compared
 * against the bookmaker market and the model. Disagreements sort first.
 */
/**
 * @param {{ matches: import('../lib/matches.js').ViewMatch[], dates: import('../hooks/useAppData.js').DateList, date?: string | null,
 *   setDate: (date: string) => void, params: URLSearchParams, setParams: (patch: Record<string, string | null>) => void }} props
 */
export default function Insights({ matches, dates, date, setDate, params, setParams }) {
  const only = params.get('only') === 'disagree'
  const covered = useMemo(() => matches.filter((m) => m.consensus.n > 0), [matches])
  const list = useMemo(() => {
    const l = only ? covered.filter((m) => disagrees(m.consensus)) : covered
    return [...l].sort((a, b) => Number(disagrees(b.consensus)) - Number(disagrees(a.consensus)))
  }, [covered, only])
  const nDis = covered.filter((m) => disagrees(m.consensus)).length
  const unanimous = covered.filter((m) => m.consensus.status === 'unanimous').length
  // "Only the model has picks" was said of slates with no model pick either (live 2026-12-15,
  // Thu 17 Dec: four games, no predictions at all).
  const modelPicks = matches.some((m) => (m.tips ?? []).some((t) => t.source === 'model' && !t.retired))

  return (
    <div className="page page--insights">
      <div className="toolbar"><DateNavigator dates={dates} value={date} onChange={setDate} /></div>
      <Panel
        title="Provider comparison"
        meta="Each provider counts once. Bookmaker prices and the model are shown beside the expert vote, never inside it."
        actions={
          <div className="segmented" role="group" aria-label="Show">
            <button type="button" aria-pressed={!only} className={!only ? 'is-on' : ''} onClick={() => setParams({ only: null })}>All ({covered.length})</button>
            <button type="button" aria-pressed={only} className={only ? 'is-on' : ''} onClick={() => setParams({ only: 'disagree' })}>
              <Split {...ICON} size={14} /> Disagreements ({nDis})
            </button>
          </div>
        }
      >
        <dl className="figures figures--inline">
          <div className="figure"><dt className="figure-label">Matches with expert verdicts</dt><dd className="figure-value">{covered.length}</dd></div>
          <div className="figure"><dt className="figure-label">All experts agree</dt><dd className="figure-value">{unanimous}</dd><dd className="figure-note">2 or more providers</dd></div>
          <div className="figure"><dt className="figure-label">Some signal disagrees</dt><dd className="figure-value">{nDis}</dd><dd className="figure-note">Experts, market or model</dd></div>
        </dl>
      </Panel>
      {list.length ? (
        <MatchList matches={list} showSport />
      ) : (
        <EmptyState title={only ? 'No disagreements on this day' : 'No expert verdicts on this day'}>
          {only ? 'Every covered match has providers pointing the same way.' : `${modelPicks ? 'Only the model has picks for this slate.' : 'No expert source has given a match-result verdict on this slate yet.'} Try another day.`}
        </EmptyState>
      )}
    </div>
  )
}
