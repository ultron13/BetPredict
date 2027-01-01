// The reader's own chances for an opened match (iteration 207; rules: shared/calls.mjs). Asked for, never
// pushed: one button until it is pressed, and nothing where a call could not be given in time or settled.
import { useId, useState } from 'react'
import { Pencil } from 'lucide-react'
import { ICON, SectionHeading } from './ui.jsx'
import { useSlateContext, outcomeName } from './predictions.jsx'
import { AppLink } from './AppLink.jsx'
import { useCalls } from '../hooks/useCalls.js'
import { useFocusAfter } from '../hooks/useFocusAfter.js'
import { callKeys, callOutcomes, parseChances, sameGame, toChances, turned, wholeChances } from '../../shared/calls.mjs'
import './calls.css'

/** "Arsenal 50% · Draw 30% · Chelsea 20%" */
/** @param {{ p: import('../../shared/calls.mjs').CallChances, home: string, away: string }} props */
export const Chances = ({ p, home, away }) => <span className="num">{callKeys(p).map((k) => `${outcomeName(k, home, away)} ${p[k]}%`).join(' · ')}</span>

const notDone = (/** @type {unknown} */ e) => `Your account was not changed: ${e instanceof Error ? e.message : 'something went wrong.'} Try again.`

/**
 * @param {{ match: import('../lib/matches.js').ViewMatch, started: boolean, model: import('./predictions.jsx').Probs | null }} props
 * `model`: the model's own chances, where it has any
 */
export function YourCall({ match: m, started, model }) {
  const { slateDate } = useSlateContext()
  const { calls, status, error: loadError, retry, save, remove } = useCalls()
  const [busy, setBusy] = useState(false)
  const [texts, setTexts] = useState(/** @type {string[] | null} */ (null)) // the form, when open
  const [error, setError] = useState('')
  const [said, setSaid] = useState('')
  const focusAfter = useFocusAfter()
  const id = useId()
  const { id: matchId, home, away, kickoffUtc } = m
  const keys = callOutcomes(m.sportKey, m.draws)
  if (!keys || !matchId || !home || !away || !slateDate) return null
  const listed = { date: slateDate, sport: m.sportKey, matchId, home, away, kickoffUtc: String(kickoffUtc) }
  const call = calls.find((c) => sameGame(c, listed))
  // A match without a pick we can mark never gets its final score recorded (settleMatch), so nor would a call.
  const open = Boolean(kickoffUtc) && !started && !m.result && Boolean(call || m.headline)
  if (!call && !open) return null

  const byId = (/** @type {string} */ part) => () => document.getElementById(`${id}-${part}`)
  const start = () => {
    const p = call && (sameGame(call, listed) === 'reversed' ? turned(call.p) : call.p)
    setTexts(keys.map((k) => String(p?.[k] ?? '')))
    setSaid('')
    setError('')
    focusAfter(byId(keys[0]))
  }
  const close = (/** @type {string} */ message) => { setTexts(null); setSaid(message); focusAfter(byId('open')) }
  const submit = async (/** @type {import('react').FormEvent} */ e) => {
    e.preventDefault()
    if (busy) return
    const r = parseChances(texts ?? [])
    if ('error' in r) { setError(r.error); return }
    const market = m.probsSource === 'market' ? wholeChances(m.probs, keys) : null
    const own = model && wholeChances(model, keys)
    setBusy(true)
    /** @type {Awaited<ReturnType<typeof save>>} */
    let kept
    try {
      kept = await save({
        ...listed, at: new Date().toISOString(),
        p: toChances(keys, r.values), ...(market ? { market } : {}), ...(own ? { model: own } : {}),
      })
    } catch (e2) { setError(notDone(e2)); return } finally { setBusy(false) }
    if (kept === 'closed') setError('This match has started, so calls are closed.')
    else close(kept === 'kept' ? 'Call saved.' : 'Your browser did not let us store this call, so it is lost when you close or reload the page.')
  }

  const drop = async () => {
    if (busy || !call) return
    setBusy(true)
    try { await remove(call); close('Call removed.') } catch (e) { setSaid(notDone(e)) } finally { setBusy(false) }
  }

  // Not known yet whether there is one: a new call would take its place unseen.
  if (status !== 'ready') {
    return (
      <section className="your-call" aria-labelledby={`${id}-title`}>
        <SectionHeading className="signal-title"><Pencil {...ICON} size={14} /> <span id={`${id}-title`}>Your call</span></SectionHeading>
        {status === 'loading' ? <p className="muted">Loading your calls…</p>
          : <p role="alert">Your calls could not be loaded: {loadError} <button type="button" className="btn btn--ghost" onClick={retry}>Try again</button></p>}
      </section>
    )
  }
  return (
    <section className="your-call" aria-labelledby={`${id}-title`}>
      <SectionHeading className="signal-title"><Pencil {...ICON} size={14} /> <span id={`${id}-title`}>Your call</span></SectionHeading>
      {call && !texts && <p><Chances p={call.p} home={call.home} away={call.away} /></p>}
      {texts ? (
        <form className="cashout-form" onSubmit={submit} noValidate aria-label={`Your chances for ${home} v ${away}`}>
          {keys.map((k, i) => (
            <span key={k} className="call-field">
              <label htmlFor={`${id}-${k}`}>{outcomeName(k, home, away)}</label>
              <input
                id={`${id}-${k}`} type="text" inputMode="numeric" autoComplete="off" value={texts[i]}
                onChange={(e) => { setTexts(texts.map((t, j) => (j === i ? e.target.value : t))); setError('') }}
                aria-invalid={error ? 'true' : undefined} aria-describedby={`${id}-help${error ? ` ${id}-error` : ''}`}
              /> %
            </span>
          ))}
          <button type="submit" className="btn">{busy ? 'Saving…' : 'Save call'}</button>
          <button type="button" className="btn btn--ghost" onClick={() => close('')}>Cancel</button>
          <p id={`${id}-help`} className="muted">How likely is each result{m.sportKey === 'football' ? ' after 90 minutes' : ''}? They add up to 100%. Leave one empty and we fill it in.</p>
          {error && <p id={`${id}-error`} className="form-error" role="alert">{error}</p>}
        </form>
      ) : open ? (
        <p className="call-actions">
          <button id={`${id}-open`} type="button" className="btn btn--ghost" onClick={start}>{call ? 'Change' : 'Give your own chances'}</button>
          {call && <button type="button" className="btn btn--ghost" onClick={drop}>Remove</button>}
        </p>
      ) : <p className="muted">Calls close at kick-off.</p>}
      <p className={said ? 'muted' : 'sr-only'} role="status">{said}</p>
      {call && !texts && <p><AppLink to="/calls">See how your calls do</AppLink></p>}
    </section>
  )
}
