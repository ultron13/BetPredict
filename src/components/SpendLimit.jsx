// The monthly limit in the bet tracker (iteration 155). Calm on purpose: it blocks nothing, never
// says how much is "left", and past the limit it states the amount and offers help, without alarm.
import { useRef, useState } from 'react'
import { RgLink } from './rg.jsx'
import { useSpendLimit } from '../hooks/useSpendLimit.js'
import { fmtDateTime } from '../lib/format.js'
import { fmtMoney, parseDecimal, CURRENCIES } from '../../shared/slip.mjs'
import { isValidLimit, monthStaked, reviewDue, MAX_LIMIT } from '../../shared/spend-limit.mjs'

const bets = (/** @type {number} */ n) => `${n} ${n === 1 ? 'bet' : 'bets'}`

/** @param {{ saved: import('../hooks/useSlip.js').Saved[], go: (path: string) => void }} props `saved`: the saved accumulators, placed or not */
export default function SpendLimit({ saved, go }) {
  const { ready, signedIn, limit, save } = useSpendLimit()
  const [editing, setEditing] = useState(false)
  const [asking, setAsking] = useState(false) // whether to remove the limit (iteration 183)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const opener = useRef(/** @type {HTMLButtonElement | null} */ (null))
  if (!ready) return null
  const placed = saved.filter((s) => s.placedAt)

  /** @param {Parameters<typeof save>[0]} change @param {string} said */
  const run = async (change, said) => {
    setBusy(true)
    setError('')
    try {
      await save(change)
      setDone(said)
      setEditing(false)
      setAsking(false)
      // The button that was pressed may be gone: focus stays in this section.
      setTimeout(() => opener.current?.focus())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Try again.')
    } finally { setBusy(false) }
  }
  const edit = () => { setEditing(true); setError(''); setDone('') }
  const ask = () => { setAsking(true); setError(''); setDone('') }
  const cancel = () => { setEditing(false); setAsking(false); setError(''); setTimeout(() => opener.current?.focus()) }

  const month = limit && monthStaked(placed, limit)
  const money = (/** @type {number} */ n) => fmtMoney(n, limit?.currency)
  const over = limit && month ? month.staked > limit.amount : false
  const left = month ? [month.noStake && `${bets(month.noStake)} without a stake`, month.otherCurrency && `${bets(month.otherCurrency)} in another currency`].filter(Boolean) : []

  return (
    <section className="spend-limit" aria-labelledby="limit-title">
      <h3 id="limit-title" className="subhead">Your monthly limit</h3>
      {limit && month && !editing && (
        <>
          <p>
            <strong className="num">{money(month.staked)}</strong> staked in {new Date().toLocaleDateString('en-GB', { month: 'long' })}. Your limit is <strong className="num">{money(limit.amount)}</strong>.
          </p>
          <progress max={limit.amount} value={Math.min(month.staked, limit.amount)} aria-label="Staked this month against your limit" />
          {over && (
            <p>You have staked more than you planned this month. It may be a good time to stop until next month. <RgLink go={go}>Free, confidential help</RgLink> is there if you want it.</p>
          )}
          {left.length > 0 && <p className="muted">Not counted: {left.join(' and ')}.</p>}
          {reviewDue(limit) && (
            <p>
              You last looked at this limit on {fmtDateTime(limit.reviewedAt)}. Does it still suit you?{' '}
              <button type="button" className="btn" disabled={busy} onClick={() => run({ reviewed: true }, 'Limit kept.')}>Yes, keep it</button>
            </p>
          )}
        </>
      )}
      {!limit && !editing && <p className="muted">Choose the most you want to stake in a month, and see your tracked bets against it.</p>}
      {editing ? (
        <LimitForm limit={limit} fallback={placed.find((b) => b.currency)?.currency ?? ''} busy={busy} error={error} onSave={(amount, currency) => run({ amount, currency }, 'Limit saved.')} onCancel={cancel} />
      ) : limit && asking ? (
        <div role="group" aria-labelledby="limit-ask" className="spend-limit-ask no-print">
          <p id="limit-ask">Remove your monthly limit of {money(limit.amount)}? Your bets stay, and you can set a limit again at any time.</p>
          <p className="spend-limit-actions">
            <button type="button" className="btn" autoFocus onClick={cancel}>Keep my limit</button>
            <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => run({ remove: true }, 'Limit removed.')}>Yes, remove it</button>
          </p>
        </div>
      ) : (
        <p className="spend-limit-actions no-print">
          <button ref={opener} type="button" className="btn btn--ghost" onClick={edit}>{limit ? 'Change limit' : 'Set a limit'}</button>
          {limit && <button type="button" className="btn btn--ghost" onClick={ask}>Remove limit</button>}
        </p>
      )}
      {error && !editing && <p className="form-error" role="alert">{error}</p>}
      <p className={done ? 'muted' : 'sr-only'} aria-live="polite">{done}</p>
      {(limit || editing) && (
        <p className="muted">
          Counts every stake on bets you track as placed this calendar month, won or lost. It does not stop you betting: your bookmaker can set a limit that does.
          Kept {signedIn ? 'in your account' : 'in this browser'}.
        </p>
      )}
    </section>
  )
}

/**
 * @param {{ limit: import('../../shared/spend-limit.mjs').SpendLimit | null, fallback: string, busy: boolean, error: string,
 *   onSave: (amount: number, currency: string) => void, onCancel: () => void }} props
 */
function LimitForm({ limit, fallback, busy, error, onSave, onCancel }) {
  const [value, setValue] = useState(limit ? String(limit.amount) : '')
  const [currency, setCurrency] = useState(limit?.currency ?? fallback)
  const [invalid, setInvalid] = useState(false)
  const submit = (/** @type {import('react').FormEvent} */ e) => {
    e.preventDefault()
    const n = parseDecimal(value)
    if (!isValidLimit(n)) { setInvalid(true); return }
    onSave(n, currency)
  }
  const problem = invalid ? `Enter an amount above 0 and up to ${MAX_LIMIT.toLocaleString('en-GB')}, without thousands separators (for example 1500 or 12,50).` : error
  return (
    <form className="cashout-form" onSubmit={submit} aria-label="Monthly limit">
      <label htmlFor="limit-cur">Currency</label>
      <select id="limit-cur" value={currency} onChange={(e) => setCurrency(e.target.value)}>
        {CURRENCIES.map((c) => <option key={c} value={c}>{c || 'None'}</option>)}
      </select>
      <label htmlFor="limit-amount">Most I want to stake in a month</label>
      <input
        id="limit-amount" type="text" inputMode="decimal" autoComplete="off" value={value} autoFocus
        onChange={(e) => { setValue(e.target.value); setInvalid(false) }}
        aria-invalid={invalid ? 'true' : undefined} aria-describedby={problem ? 'limit-problem' : undefined}
      />
      <button type="submit" className="btn" disabled={busy}>Save limit</button>
      <button type="button" className="btn btn--ghost" onClick={onCancel}>Cancel</button>
      {problem && <p id="limit-problem" className="form-error" role="alert">{problem}</p>}
    </form>
  )
}
