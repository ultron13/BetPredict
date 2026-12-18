// Staying in control (B-11): a weekly stake budget for tracked bets and a self-chosen cool-off.
// Advisory: BetPredict places no bets. Kept in this browser with the other preferences.
import { useId, useState } from 'react'
import { PauseCircle, Wallet } from 'lucide-react'
import { ICON } from './ui.jsx'
import { RgLink } from './rg.jsx'
import { usePrefs } from '../hooks/usePrefs.js'
import { useSlipContext } from '../hooks/useSlip.js'
import { CURRENCIES, parseDecimal, fmtMoney } from '../../shared/slip.mjs'
import { COOL_OFF_OPTIONS, MAX_BUDGET, budgetState, coolOffEnd, fmtRemaining, weekStaked } from '../lib/limits.js'
import { fmtDateTime } from '../lib/format.js'
import { useNow } from '../hooks/useNow.js'

function BudgetForm({ budget, onSave, onCancel }) {
  const [amount, setAmount] = useState(budget ? String(budget.amount) : '')
  const [currency, setCurrency] = useState(budget?.currency ?? 'R')
  const [error, setError] = useState('')
  const id = useId()
  const submit = (e) => {
    e.preventDefault()
    const n = parseDecimal(amount)
    if (!Number.isFinite(n) || n <= 0 || n > MAX_BUDGET) {
      setError(`Enter an amount above 0 and up to ${MAX_BUDGET.toLocaleString('en-GB')}.`)
      return
    }
    onSave({ amount: n, currency })
  }
  return (
    <form className="cashout-form budget-form" aria-label="Weekly stake budget" onSubmit={submit} noValidate>
      <label htmlFor={`${id}-cur`} className="sr-only">Currency</label>
      <select id={`${id}-cur`} value={currency} onChange={(e) => setCurrency(e.target.value)}>
        {CURRENCIES.map((c) => <option key={c} value={c}>{c || 'No symbol'}</option>)}
      </select>
      <label htmlFor={`${id}-amt`} className="sr-only">Weekly stake budget</label>
      <input
        id={`${id}-amt`} type="text" inputMode="decimal" autoComplete="off" placeholder="e.g. 200"
        value={amount} onChange={(e) => { setAmount(e.target.value); setError('') }}
        aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-err` : undefined}
      />
      <button type="submit" className="btn">Save budget</button>
      {onCancel && <button type="button" className="btn btn--ghost" onClick={onCancel}>Cancel</button>}
      {error && <p id={`${id}-err`} className="form-error" role="alert">{error}</p>}
    </form>
  )
}

function Budget({ now }) {
  const { limits, setBudget } = usePrefs()
  const slipApi = useSlipContext()
  const [editing, setEditing] = useState(false)
  const budget = limits.budget
  const placed = (slipApi?.saved ?? []).filter((s) => s.placedAt)
  const week = weekStaked(placed, budget?.currency ?? '', now)
  const state = budget ? budgetState(budget, week.total) : null

  if (!budget || editing) {
    return (
      <div className="control-block">
        <h3 className="subhead"><Wallet {...ICON} size={16} /> Weekly stake budget</h3>
        <p className="muted">Set the most you mean to stake in any 7 days. The tracker adds up the stakes of the bets you track and tells you when you get close.</p>
        <BudgetForm budget={budget} onSave={(b) => { setBudget(b); setEditing(false) }} onCancel={editing ? () => setEditing(false) : null} />
      </div>
    )
  }
  const pct = Math.min(100, Math.round(state.share * 100))
  return (
    <div className="control-block">
      <h3 className="subhead"><Wallet {...ICON} size={16} /> Weekly stake budget</h3>
      <p>
        <strong className="num">{fmtMoney(state.staked, state.currency)}</strong> of <span className="num">{fmtMoney(state.amount, state.currency)}</span> staked in the last 7 days
        <span className="muted"> · {week.count} {week.count === 1 ? 'bet' : 'bets'}</span>
      </p>
      <div className={`budget-bar budget-bar--${state.level}`} role="meter" aria-label="Share of weekly budget staked" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-valuetext={`${Math.round(state.share * 100)}%`}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <p role="status" className={state.level === 'ok' ? 'muted' : `budget-msg budget-msg--${state.level}`}>
        {state.level === 'over' && <>You are over your budget by {fmtMoney(Math.round((state.staked - state.amount) * 100) / 100, state.currency)}. Consider stopping for now.</>}
        {state.level === 'near' && <>{fmtMoney(state.left, state.currency)} left this week. You are close to your limit.</>}
        {state.level === 'ok' && <>{fmtMoney(state.left, state.currency)} left this week.</>}
      </p>
      <div className="row-actions">
        <button type="button" className="btn btn--ghost" onClick={() => setEditing(true)}>Change budget</button>
        <button type="button" className="btn btn--ghost" onClick={() => setBudget(null)}>Remove budget</button>
      </div>
    </div>
  )
}

function CoolOff({ now }) {
  const { limits, startCoolOff } = usePrefs()
  const [choice, setChoice] = useState(null)
  const end = coolOffEnd(limits.coolOffUntil, now)
  const name = useId()
  if (end) {
    return (
      <div className="control-block">
        <h3 className="subhead"><PauseCircle {...ICON} size={16} /> Cool-off</h3>
        <p role="status">Your cool-off runs until <strong>{fmtDateTime(new Date(end).toISOString())}</strong> ({fmtRemaining(end, now)} left). Tips and accumulators stay hidden until then.</p>
      </div>
    )
  }
  const picked = COOL_OFF_OPTIONS.find((o) => o.key === choice)
  return (
    <div className="control-block">
      <h3 className="subhead"><PauseCircle {...ICON} size={16} /> Take a break</h3>
      <p className="muted">A cool-off hides tips, predictions and accumulators in this browser for the time you choose. Your bet tracker and support pages stay open. It cannot be ended early.</p>
      <fieldset className="cooloff-options">
        <legend className="sr-only">Cool-off length</legend>
        {COOL_OFF_OPTIONS.map((o) => (
          <label key={o.key} className="radio">
            <input type="radio" name={name} value={o.key} checked={choice === o.key} onChange={() => setChoice(o.key)} /> {o.label}
          </label>
        ))}
      </fieldset>
      {picked && (
        <div className="row-actions">
          <button type="button" className="btn" onClick={() => { startCoolOff(picked.ms); setChoice(null) }}>Start a {picked.label} cool-off</button>
        </div>
      )}
    </div>
  )
}

/** The tracker's "Staying in control" panel body. */
export function StayInControl({ go, now: fixedNow }) {
  const ticking = useNow()
  const now = fixedNow ?? ticking
  return (
    <div className="stay-in-control">
      <Budget now={now} />
      <CoolOff now={now} />
      <p className="muted small">These limits are yours to set and live in this browser. If betting stops being fun, <RgLink go={go}>free, confidential support is here</RgLink>.</p>
    </div>
  )
}

/** Shown in place of a page during a cool-off. */
export function CoolOffScreen({ until, go, now: fixedNow }) {
  const ticking = useNow()
  const now = fixedNow ?? ticking
  const end = coolOffEnd(until, now)
  return (
    <section className="cooloff-screen" aria-labelledby="cooloff-title">
      <PauseCircle {...ICON} size={32} aria-hidden="true" />
      <h2 id="cooloff-title">You are taking a break</h2>
      <p>Tips, predictions and accumulators are hidden until <strong>{end ? fmtDateTime(new Date(end).toISOString()) : 'the end of your cool-off'}</strong>{end ? ` (${fmtRemaining(end, now)} left)` : ''}.</p>
      <p>Your bet tracker and the support pages are still open.</p>
      <div className="row-actions">
        <button type="button" className="btn" onClick={() => go('/tracker')}>Open my bet tracker</button>
        <button type="button" className="btn btn--ghost" onClick={() => go('/responsible-gambling')}>Get support</button>
      </div>
    </section>
  )
}
