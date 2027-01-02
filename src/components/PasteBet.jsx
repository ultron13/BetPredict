// Paste the text of a bet already placed (iteration 218): the matches found are shown for checking, and only then
// go to the builder. Rules: shared/paste-bet.mjs. The text is read here, in the browser, and kept nowhere.
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ICON, Panel } from './ui.jsx'
import { Info } from 'lucide-react'
import { Select } from './filters.jsx'
import { useFocusAfter } from '../hooks/useFocusAfter.js'
import { useFmtOdds } from '../hooks/useOddsFormat.js'
import { isSlateFor } from '../hooks/useSlip.js'
import { loadWithFallback, slateUrls } from '../lib/api.js'
import { fmtDateShort } from '../lib/format.js'
import { kickoffLabel } from '../lib/matches.js'
import { addDays } from '../../shared/dates.mjs'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { MAX_LEGS, fmtMoney } from '../../shared/slip.mjs'
import { MAX_PASTE, choicesFor, isFollowed, readPastedBet, selectionFor } from '../../shared/paste-bet.mjs'
import './paste-bet.css'

/**
 * @typedef {import('../../scripts/lib/slate.mjs').SlSlate} Slate
 * @typedef {import('../../shared/paste-bet.mjs').PastedMatch} PastedMatch
 * @typedef {import('../../shared/paste-bet.mjs').Selection} Selection
 * @typedef {{ match?: string, pick?: string }} Choice what the person chose for one match: which listed match, and the selection
 */

/** Days before today to look in: a bet placed on a match that is under way or just over. */
const DAYS_BACK = 3
const LEAVE_OUT = 'none'

/**
 * @param {{ slate: Slate | null, days: string[], today: string, slipApi: import('../hooks/useSlip.js').SlipState, onClose: () => void, onDone: () => void }} props
 * `days`: every day there are predictions for
 */
export default function PasteBet({ slate, days, today, slipApi, onClose, onDone }) {
  const id = useId()
  const fmtOdds = useFmtOdds()
  const [text, setText] = useState('')
  const [state, setState] = useState(/** @type {{ status: 'idle' | 'loading' | 'done', slates: Slate[], missing: string[], read: string }} */ ({ status: 'idle', slates: [], missing: [], read: '' }))
  const [error, setError] = useState('')
  const [choices, setChoices] = useState(/** @type {Record<number, Choice>} */ ({}))
  const box = useRef(/** @type {HTMLTextAreaElement | null} */ (null))
  const focusAfter = useFocusAfter()
  const ctrl = useRef(/** @type {AbortController | null} */ (null))
  useEffect(() => { box.current?.focus(); return () => ctrl.current?.abort() }, [])

  const find = async (/** @type {import('react').FormEvent} */ e) => {
    e.preventDefault()
    if (state.status === 'loading') return
    if (!text.trim()) { setError('Paste the text of your bet first.'); box.current?.focus(); return }
    setError('')
    setChoices({})
    setState({ status: 'loading', slates: [], missing: [], read: '' })
    const mine = new AbortController()
    ctrl.current = mine
    const from = addDays(today, -DAYS_BACK)
    const wanted = [...new Set([...days.filter((d) => d >= from), ...(slate ? [slate.slateDate] : [])])].sort()
    const loaded = await Promise.all(wanted.map(async (date) => {
      if (date === slate?.slateDate) return slate
      const { api, statics } = slateUrls(date)
      try { return normalizeSlate((await loadWithFallback(api, statics, { signal: mine.signal, accept: isSlateFor(date) })).data) } catch { return null }
    }))
    if (mine.signal.aborted) return
    focusAfter(() => document.getElementById(`${id}-found`))
    setState({ status: 'done', slates: loaded.flatMap((s) => s ?? []), missing: wanted.filter((_, i) => !loaded[i]), read: text })
  }

  const bet = useMemo(() => (state.status === 'done' ? readPastedBet(state.read, state.slates) : null), [state])
  const rows = (bet?.matches ?? []).map((m, i) => rowOf(m, choices[i]))
  const selections = [...new Map(rows.flatMap((r) => r.selections).map((s) => [s.key, s])).values()]
  const whole = rows.length > 0 && rows.every((r) => r.selections.length > 0)
  const choose = (/** @type {number} */ i, /** @type {Choice} */ c) => setChoices((all) => ({ ...all, [i]: c }))

  const open = () => {
    if (!bet || !selections.length) return
    // The stake and the price of the whole bet belong to all of it, never to a part.
    slipApi.loadLegs(selections, '', whole ? { stake: bet.stake, currency: bet.currency, totalOdds: bet.totalOdds } : {})
    onDone()
  }

  return (
    <Panel
      title="Paste a placed bet" id={`${id}-title`} className="paste-bet"
      meta="Copy the text of your bet from your bookmaker and paste it here. It is read in this browser and not sent or kept."
      actions={<button type="button" className="btn btn--ghost" onClick={onClose}>Close</button>}
    >
      <form onSubmit={find}>
        <label htmlFor={`${id}-text`}>Text of the bet</label>
        <textarea
          id={`${id}-text`} ref={box} rows={7} maxLength={MAX_PASTE} value={text} autoComplete="off" spellCheck={false}
          placeholder={'Home v Away\nMatch Result\nHome\n1.85'}
          aria-invalid={error ? true : undefined} aria-describedby={`${id}-help${error ? ` ${id}-error` : ''}`}
          onChange={(e) => { setText(e.target.value); setError('') }}
        />
        <p id={`${id}-help`} className="muted">Each match needs both teams on one line, such as “Arsenal v Chelsea”. Booking codes and pictures cannot be read.</p>
        {error && <p id={`${id}-error`} role="alert" className="form-error">{error}</p>}
        <button type="submit" className="btn" aria-disabled={state.status === 'loading'}>Find the matches</button>
        <span role="status" className="acca-note paste-status">{state.status === 'loading' ? 'Looking for the matches' : ''}</span>
      </form>
      {bet && (
        <div className="paste-found">
          <h3 id={`${id}-found`} tabIndex={-1}>{rows.length ? `${rows.filter((r) => r.selections.length).length} of ${rows.length} ${rows.length === 1 ? 'match' : 'matches'} ready` : 'No matches in this text'}</h3>
          {!rows.length && <p>Write each match as “Home v Away” on a line of its own, with the market, your pick and the price under it.</p>}
          {state.read !== text && <p className="muted">You have changed the text since. Press “Find the matches” to read it again.</p>}
          {state.missing.length > 0 && <p role="alert" className="form-error">The matches of {state.missing.map(fmtDateShort).join(', ')} could not be loaded, so some may be missing here. Try again.</p>}
          <ol className="paste-list">
            {rows.map((r, i) => <FoundMatch key={i} row={r} choice={choices[i] ?? {}} onChoose={(c) => choose(i, c)} />)}
          </ol>
          {bet.notes.length > 0 && <ul className="slip-warnings">{bet.notes.map((n) => <li key={n}><Info {...ICON} size={14} /> {n}</li>)}</ul>}
          {rows.length > 0 && !whole && <p>A bet with a selection missing would be marked wrongly: it could show as won when it lost. The stake and the price of the whole bet are left out until every match is ready.</p>}
          {whole && (bet.stake != null || bet.totalOdds != null) && (
            <p>Read from the text: {[bet.stake != null && `stake ${fmtMoney(bet.stake, bet.currency)}`, bet.totalOdds != null && `total odds ${fmtOdds(bet.totalOdds)}`].filter(Boolean).join(', ')}.</p>
          )}
          {selections.length > MAX_LEGS && <p role="alert" className="form-error">An accumulator can hold {MAX_LEGS} selections.</p>}
          {selections.length > 0 && selections.length <= MAX_LEGS && (
            <>
              <p className="muted">Check every line against your bet.{slipApi.slip.legs.length > 0 ? ' Opening it takes the place of the accumulator you are building; Undo brings that back.' : ''} In the builder, press “Save &amp; track as placed”.</p>
              <button type="button" className="btn" onClick={open}>{whole ? 'Open in the builder' : `Open only ${selections.length === 1 ? 'the one that is' : `the ${selections.length} that are`} ready`}</button>
            </>
          )}
        </div>
      )}
    </Panel>
  )
}

/** @typedef {ReturnType<typeof rowOf>} Row */

/** What one match of the text comes to, with the person's choices. @param {PastedMatch} m @param {Choice} [choice] */
function rowOf(m, choice = {}) {
  const keyOf = (/** @type {import('../../shared/paste-bet.mjs').Found} */ f) => `${f.date}|${f.sport}|${f.match.id}`
  const match = m.found.length === 1 ? m.found[0] : m.found.find((f) => keyOf(f) === choice.match) ?? null
  const read = match ? m.bets.map((b) => selectionFor(b, match)) : []
  const sure = read.length > 0 && read.every(Boolean)
  const options = match && !sure ? choicesFor(match) : []
  const chosen = options.find((o) => o.key === choice.pick)
  /** @type {Selection[]} */
  const picked = sure ? read.flatMap((s) => s ?? []) : chosen ? [chosen] : []
  // A price beside several picks on one match is for them together.
  const selections = picked.map((s) => ({ ...s, userOdds: picked.length === 1 ? m.price : null }))
  const why = !m.found.length ? 'Not among the matches BetPredict has for these days.'
    : match && !sure ? m.why ?? 'A final score cannot settle this bet, or it is not one BetPredict can read.' : null
  return { m, match, options, selections, why, keyOf }
}

/** @param {{ row: Row, choice: Choice, onChoose: (c: Choice) => void }} props */
function FoundMatch({ row, choice, onChoose }) {
  const { m, match, options, selections, why, keyOf } = row
  const fmtOdds = useFmtOdds()
  const when = (/** @type {import('../../shared/paste-bet.mjs').Found} */ f) => `${fmtDateShort(f.date)}, ${kickoffLabel(f.match, f.date) ?? 'time not known'}`
  return (
    <li>
      <p className="strong">{match ? `${match.match.home} v ${match.match.away}` : m.fixture}</p>
      {match && <p className="muted">{when(match)}{`${match.match.home} v ${match.match.away}` !== m.fixture ? ` · in your text: ${m.fixture}` : ''}</p>}
      {m.found.length > 1 && (
        <p>Which match is it? <Select
          label={`Match for ${m.fixture}`} value={choice.match ?? ''}
          options={[['', 'Choose a match'], ...m.found.map((f) => /** @type {[string, string]} */ ([keyOf(f), `${f.match.home} v ${f.match.away}, ${when(f)}`]))]}
          onChange={(v) => onChoose({ match: v })}
        /></p>
      )}
      {why && <p className="paste-why">{why}</p>}
      {options.length > 0 && (
        <p>Your pick: <Select
          label={`Your pick for ${m.fixture}`} value={choice.pick ?? LEAVE_OUT}
          options={[[LEAVE_OUT, 'Not in this list'], ...options.map((o) => /** @type {[string, string]} */ ([o.key, `${o.market}: ${o.pick}`]))]}
          onChange={(v) => onChoose({ ...choice, pick: v })}
        /></p>
      )}
      {selections.map((s) => <p key={s.key}>{s.market}: <strong>{s.pick}</strong>{s.userOdds != null && <span className="num"> at {fmtOdds(s.userOdds)}</span>}</p>)}
      {m.unread.length > 0 && <p className="muted">Not used: {m.unread.slice(0, 6).map((u) => `“${u.slice(0, 60)}”`).join(', ')}</p>}
      {match && selections.length > 0 && !isFollowed(match) && <p className="paste-why">BetPredict may not get this match&apos;s final score, so the bet could stay open.</p>}
    </li>
  )
}
