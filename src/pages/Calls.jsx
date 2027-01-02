// "Your own calls" (iteration 207): the chances the reader gave before kick-off, what happened, and the
// bookmaker market's chances for the same matches. Practice, not a game to win: no points, streaks,
// ranking or prizes, and no way from here to a bet.
import { useEffect, useMemo, useState } from 'react'
import { Panel, EmptyState, ErrorState, Figure, LoadingSkeleton, TableScroll } from '../components/ui.jsx'
import { Chances } from '../components/YourCall.jsx'
import { outcomeName } from '../components/predictions.jsx'
import { useSlates } from '../hooks/useSlip.js'
import { AccountUnreached } from '../components/SyncNotice.jsx'
import { useAuth } from '../hooks/useAuth.js'
import { useCalls, keepResults } from '../hooks/useCalls.js'
import { useFocusAfter } from '../hooks/useFocusAfter.js'
import { fmtDateShort, fmtInt, slateToday } from '../lib/format.js'
import { SMALL_SAMPLE } from '../lib/analytics.js'
import { addDays } from '../../shared/dates.mjs'
import { NO_SOURCE_HOURS } from '../../shared/coverage.mjs'
import { MAX_CALLS, RESULT_DAYS, callKey, callKeys, callReport, datesToCheck } from '../../shared/calls.mjs'
import '../components/cards.css'
import '../components/calls.css'

/** @typedef {import('../hooks/useCalls.js').Call} Call */
const two = (/** @type {number} */ n) => n.toFixed(2)
const matches = (/** @type {number} */ n) => `${fmtInt(n)} ${n === 1 ? 'match' : 'matches'}`

/** @param {{ call: Call, today: string, now: number }} props */
function Outcome({ call: c, today, now }) {
  if (c.outcome === 'none') return <>Not counted{c.score && <span className="cell-note num">{c.score}</span>}</>
  if (c.outcome) return <><strong>{outcomeName(c.outcome, c.home, c.away)}</strong><span className="cell-note num">{c.score} · you said {c.p[c.outcome]}%</span></>
  if (c.date < addDays(today, -RESULT_DAYS)) return <span className="muted">No result found in time</span>
  const played = now - Date.parse(c.kickoffUtc)
  // As "no result source" elsewhere (shared/coverage.mjs): two days after the start.
  return <span className="muted">{played < 0 ? 'Not played yet' : played < NO_SOURCE_HOURS * 3_600_000 ? 'Waiting for the result' : 'No result yet: it may have been postponed, or none of our sources lists it'}</span>
}

/** @param {{ label: string, row: NonNullable<ReturnType<typeof callReport>['market']> }} props */
const Beside = ({ label, row }) => (
  <tr>
    <th scope="row">{label}<span className="cell-note">{matches(row.n)}{row.n < SMALL_SAMPLE && ' · small sample'}</span></th>
    <td className="ta-r num">{two(row.you)}</td>
    <td className="ta-r num">{two(row.them)}</td>
  </tr>
)

/** The calls made here while signed out, to move into the account. @param {{ n: number, moveIn: () => Promise<void> }} props */
function MoveIn({ n, moveIn }) {
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState('')
  const move = async () => {
    setBusy(true)
    setSaid('')
    try { await moveIn(); setSaid('Moved to your account.') } catch (e) { setSaid(`They were not moved: ${/** @type {Error} */ (e).message} They are still in this browser.`) } finally { setBusy(false) }
  }
  if (!n && !said) return null
  return (
    <div className="sync-offer" role="region" aria-label="Calls in this browser">
      {n > 0 && (
        <>
          <p>This browser has {fmtInt(n)} {n === 1 ? 'call' : 'calls'} made while nobody was signed in. If {n === 1 ? 'it is' : 'they are'} yours, you can move {n === 1 ? 'it' : 'them'} to your account. Where both have a call on a match, the one in your account stays.</p>
          <button type="button" className="btn" disabled={busy} onClick={move}>{busy ? 'Moving…' : 'Move to my account'}</button>
        </>
      )}
      <p role="status">{said}</p>
    </div>
  )
}

/** @param {{ go?: (path: string) => void }} props */
export default function Calls({ go }) {
  const auth = useAuth()
  const { calls, kept, status, error, retry, clear, waiting, moveIn } = useCalls()
  const inAccount = kept === 'account'
  const today = slateToday()
  const [now] = useState(() => Date.now())
  const [asking, setAsking] = useState(false)
  const [problem, setProblem] = useState('')
  const focusAfter = useFocusAfter()
  const slates = useSlates(inAccount ? [] : datesToCheck(calls, today), null) // the server looks up an account's
  useEffect(() => { keepResults(/** @type {Parameters<typeof keepResults>[0]} */ (slates)) }, [slates])
  const report = useMemo(() => callReport(calls), [calls])
  const newest = useMemo(() => [...calls].sort((a, b) => b.kickoffUtc.localeCompare(a.kickoffUtc)), [calls])
  const small = report.n < SMALL_SAMPLE
  const toMatches = <a href="/predictions" onClick={go && ((e) => { e.preventDefault(); go('/predictions') })}>Predictions</a>

  const where = (
    <>
      {auth?.unreachable && <div className="sync-notice"><AccountUnreached recheck={auth.recheck} /></div>}
      <MoveIn n={waiting} moveIn={moveIn} />
    </>
  )
  const deleteAll = async () => {
    setAsking(false)
    try { await clear() } catch (e) { setProblem(`They were not deleted: ${/** @type {Error} */ (e).message}`); return }
    focusAfter(() => /** @type {HTMLElement | null} */ (document.querySelector('main h1')))
  }

  if (status === 'loading') return <div className="page"><Panel><LoadingSkeleton rows={4} label="Loading your calls" /></Panel></div>
  if (status === 'error') return <div className="page"><Panel><ErrorState title={`Your calls could not be loaded: ${error}`} onRetry={retry} /></Panel></div>
  if (!calls.length) {
    return (
      <div className="page">
        {where}
        <Panel>
          <EmptyState title={auth?.unreachable ? 'No calls to show' : 'No calls yet'}>
            {auth?.unreachable && 'Calls kept in an account are not shown until it can be reached. '}Open a match on {toMatches} before it starts and give your own chance for each result. After the match, this page shows how close you were, beside the bookmaker market. {inAccount ? 'Your calls are kept in your account.' : 'Your calls stay in this browser, or in your account if you sign in.'}
          </EmptyState>
        </Panel>
      </div>
    )
  }
  return (
    <div className="page">
      {where}
      <Panel title="How close you were" meta="Your chances against what happened. This is practice at judging chances, not a reason to bet.">
        {report.miss == null || report.even == null ? <p className="panel-pad muted">None of your calls has a result yet.</p> : (
          <>
            <dl className="figures">
              <Figure label="Matches settled" value={fmtInt(report.n)} note={small ? 'Small sample: too few to tell skill from luck' : undefined} />
              <Figure label="Your most likely result happened" value={report.favourite.n ? `${report.favourite.won} of ${report.favourite.n}` : '—'} note={report.favourite.n < report.n ? 'Where one result was your most likely' : undefined} />
              <Figure label="Average miss" value={two(report.miss)} note={`0 is perfect. The same chance for every result scores ${two(report.even)}`} />
            </dl>
            {(report.market || report.model) && (
              <TableScroll className="table-scroll">
                <table className="data-table" aria-label="Your average miss beside others, on the same matches">
                  <thead><tr><th scope="col">On the same matches</th><th scope="col" className="ta-r">You</th><th scope="col" className="ta-r">Them</th></tr></thead>
                  <tbody>
                    {report.market && <Beside label="Bookmaker market" row={report.market} />}
                    {report.model && <Beside label="BetPredict Model" row={report.model} />}
                  </tbody>
                </table>
              </TableScroll>
            )}
            <p className="panel-pad muted">
              The average miss is lower the more chance you gave to what happened (a Brier score, from 0 to 2). {report.market && 'The market’s chances are those at the time of your call, without the bookmaker’s margin. '}
              Being closer than the market over a few matches is mostly luck, and it does not mean a bet at its prices would pay.
            </p>
          </>
        )}
      </Panel>

      {report.bands.length > 0 && (
        <Panel title="When you gave a chance, how often it happened" meta="Every result you gave a chance to, so two or three for each match">
          <TableScroll className="table-scroll">
            <table className="data-table" aria-label="Chances you gave and how often they happened">
              <thead><tr><th scope="col">You gave it</th><th scope="col" className="ta-r">On average</th><th scope="col" className="ta-r">It happened</th></tr></thead>
              <tbody>
                {report.bands.map((b) => (
                  <tr key={b.lo}>
                    <th scope="row" className="num">{b.lo}–{b.hi}%</th>
                    <td className="ta-r num">{Math.round(b.said ?? 0)}%</td>
                    <td className="ta-r num">{b.won} of {b.n}{b.n >= SMALL_SAMPLE && ` (${Math.round((b.won / b.n) * 100)}%)`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
          <p className="panel-pad muted">If you judge chances well, results you give 60% to happen about 6 times in 10.</p>
        </Panel>
      )}

      <Panel title="Your calls" meta="Newest first">
        <TableScroll className="table-scroll">
          <table className="data-table" aria-label="Your calls">
            <thead><tr><th scope="col">Match</th><th scope="col">Your chances</th><th scope="col">Result</th></tr></thead>
            <tbody>
              {newest.map((c) => (
                <tr key={callKey(c)}>
                  <th scope="row">{c.home} v {c.away}<span className="cell-note num">{fmtDateShort(c.date)}</span></th>
                  <td><Chances p={c.p} home={c.home} away={c.away} />{c.market && <span className="cell-note">Market then: <span className="num">{callKeys(c.market).map((k) => `${c.market?.[k]}%`).join(' · ')}</span></span>}</td>
                  <td><Outcome call={c} today={today} now={now} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
        <div className="panel-pad">
        <p className="muted">
          Calls close at kick-off. {inAccount ? 'They are kept in your account' : 'They are kept only in this browser; sign in to keep new ones in your account'}, the newest {MAX_CALLS}. {inAccount ? 'Results are added every day.' : `Results are fetched when you open this page, so open it within ${RESULT_DAYS} days of a match.`}
        </p>
          {asking ? (
            <div role="group" aria-labelledby="clear-ask">
              <p id="clear-ask">Delete all {calls.length === 1 ? 'your calls (1)' : `${calls.length} of your calls`}? They cannot be brought back.</p>
              <p className="call-actions">
                <button type="button" className="btn" autoFocus onClick={() => { setAsking(false); focusAfter(() => document.getElementById('clear-calls')) }}>Keep them</button>
                <button type="button" className="btn btn--danger" onClick={deleteAll}>Delete all</button>
              </p>
            </div>
          ) : <button id="clear-calls" type="button" className="btn btn--ghost" onClick={() => { setProblem(''); setAsking(true) }}>Delete all calls</button>}
          {problem && <p role="alert" className="form-error">{problem}</p>}
        </div>
      </Panel>
    </div>
  )
}
