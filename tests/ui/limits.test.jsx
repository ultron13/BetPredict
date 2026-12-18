// Staying in control (B-11, 2026-12-18): a weekly stake budget for tracked bets and a
// self-chosen cool-off that hides tips. Advisory; kept in this browser.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { useLayoutEffect } from 'react'
import { render, screen, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  cleanBudget, weekStaked, budgetState, coolOffEnd, fmtRemaining, DAY_MS, WEEK_MS, MAX_BUDGET,
} from '../../src/lib/limits.js'
import { StayInControl } from '../../src/components/StayInControl.jsx'
import CoolOffScreen from '../../src/components/CoolOffScreen.jsx'
import { usePrefsState, PrefsContext, LIMITS_KEY, storedLimits } from '../../src/hooks/usePrefs.js'
import { SlipContext } from '../../src/hooks/useSlip.js'
import { useNow } from '../../src/hooks/useNow.js'

const NOW = Date.parse('2026-12-18T12:00:00Z')
const iso = (t) => new Date(t).toISOString()
const bet = (stake, ago, currency = 'R') => ({ placedAt: iso(NOW - ago), stake, currency })

afterEach(() => { window.localStorage.clear(); vi.useRealTimers(); vi.restoreAllMocks() })

describe('limits (pure)', () => {
  it('cleans budgets', () => {
    expect(cleanBudget({ amount: 200.456, currency: 'R' })).toEqual({ amount: 200.46, currency: 'R' })
    expect(cleanBudget({ amount: '50' })).toEqual({ amount: 50, currency: '' })
    for (const b of [null, {}, { amount: 0 }, { amount: -5 }, { amount: MAX_BUDGET + 1 }, { amount: 'x' }]) expect(cleanBudget(b)).toBeNull()
  })
  it('adds the last 7 days of stakes in the budget currency', () => {
    const bets = [bet(100, DAY_MS), bet(50, 6 * DAY_MS), bet(70, WEEK_MS + 1), bet(30, DAY_MS, '£'), { placedAt: iso(NOW - 1), stake: 20, currency: '' }, bet(0, 1), bet(10, -DAY_MS), { stake: 5 }, null]
    expect(weekStaked(bets, 'R', NOW)).toEqual({ total: 170, count: 3 })
    expect(weekStaked(bets, '', NOW)).toEqual({ total: 200, count: 4 })
    expect(weekStaked(undefined, 'R', NOW)).toEqual({ total: 0, count: 0 })
  })
  it('grades the week against the budget', () => {
    expect(budgetState({ amount: 100 }, 50).level).toBe('ok')
    expect(budgetState({ amount: 100 }, 80).level).toBe('near')
    expect(budgetState({ amount: 100 }, 100.01)).toMatchObject({ level: 'over', left: 0 })
    expect(budgetState(null, 10)).toBeNull()
  })
  it('knows when a cool-off is running and how long is left', () => {
    expect(coolOffEnd(iso(NOW + 1000), NOW)).toBe(NOW + 1000)
    expect(coolOffEnd(iso(NOW - 1000), NOW)).toBeNull()
    expect(coolOffEnd('nonsense', NOW)).toBeNull()
    expect(fmtRemaining(NOW + 2 * DAY_MS + 3 * 3600_000, NOW)).toBe('2 days 3 h')
    expect(fmtRemaining(NOW + DAY_MS, NOW)).toBe('1 day')
    expect(fmtRemaining(NOW + 5 * 3600_000 + 10 * 60_000, NOW)).toBe('5 h 10 min')
    expect(fmtRemaining(NOW + 3600_000, NOW)).toBe('1 h')
    expect(fmtRemaining(NOW + 1, NOW)).toBe('1 min')
  })
})

function Harness({ saved = [], children }) {
  const prefs = usePrefsState()
  return (
    <PrefsContext.Provider value={prefs}>
      <SlipContext.Provider value={{ saved }}>{children}</SlipContext.Provider>
    </PrefsContext.Provider>
  )
}

describe('Staying in control panel', () => {
  it('sets a budget, shows the week against it, changes and removes it', async () => {
    const saved = [{ ...bet(150, DAY_MS), placedAt: iso(NOW - DAY_MS) }, { ...bet(30, DAY_MS), placedAt: null }]
    render(<Harness saved={saved}><StayInControl go={() => {}} now={NOW} /></Harness>)
    const amount = screen.getByRole('textbox', { name: 'Weekly stake budget' })
    await userEvent.type(amount, 'abc')
    await userEvent.click(screen.getByRole('button', { name: 'Save budget' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter an amount above 0')
    await userEvent.clear(amount)
    await userEvent.type(amount, '200')
    await userEvent.click(screen.getByRole('button', { name: 'Save budget' }))
    expect(screen.getByText(/staked in the last 7 days/)).toHaveTextContent('R150.00 of R200.00 staked in the last 7 days · 1 bet')
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '75')
    expect(screen.getByText('R50.00 left this week.')).toBeInTheDocument()
    expect(storedLimits().budget).toEqual({ amount: 200, currency: 'R' })

    await userEvent.click(screen.getByRole('button', { name: 'Change budget' }))
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await userEvent.click(screen.getByRole('button', { name: 'Change budget' }))
    const again = screen.getByRole('textbox', { name: 'Weekly stake budget' })
    await userEvent.clear(again)
    await userEvent.type(again, '100')
    await userEvent.click(screen.getByRole('button', { name: 'Save budget' }))
    expect(screen.getByText(/over your budget by R50.00/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Remove budget' }))
    expect(screen.getByRole('button', { name: 'Save budget' })).toBeInTheDocument()
    expect(storedLimits().budget).toBeNull()
  })

  it('warns near the limit', () => {
    window.localStorage.setItem(LIMITS_KEY, JSON.stringify({ budget: { amount: 160, currency: 'R' } }))
    render(<Harness saved={[bet(150, DAY_MS)]}><StayInControl go={() => {}} now={NOW} /></Harness>)
    expect(screen.getByText(/close to your limit/)).toHaveTextContent('R10.00 left this week. You are close to your limit.')
  })

  it('starts a cool-off only after a length is picked, and shows when it ends', async () => {
    render(<Harness><StayInControl go={() => {}} /></Harness>)
    expect(screen.queryByRole('button', { name: /Start a/ })).toBeNull()
    await userEvent.click(screen.getByRole('radio', { name: '7 days' }))
    await userEvent.click(screen.getByRole('button', { name: 'Start a 7 days cool-off' }))
    expect(screen.getByRole('status')).toHaveTextContent(/Your cool-off runs until .* \((6 days 23 h|7 days) left\)/)
    expect(coolOffEnd(storedLimits().coolOffUntil)).not.toBeNull()
  })

  it('a running cool-off is only ever extended, never shortened', () => {
    const ref = { current: null }
    function Grab() {
      const value = usePrefsState()
      useLayoutEffect(() => { ref.current = value })
      return null
    }
    render(<Grab />)
    const api = { startCoolOff: (...a) => ref.current.startCoolOff(...a) }
    act(() => api.startCoolOff(7 * DAY_MS, NOW))
    act(() => api.startCoolOff(DAY_MS, NOW))
    expect(Date.parse(storedLimits().coolOffUntil)).toBe(NOW + 7 * DAY_MS)
    act(() => api.startCoolOff(0, NOW))
    act(() => api.startCoolOff(30 * DAY_MS, NOW))
    expect(Date.parse(storedLimits().coolOffUntil)).toBe(NOW + 30 * DAY_MS)
  })

  it('reads malformed or expired limits as not set', () => {
    window.localStorage.setItem(LIMITS_KEY, '{oops')
    expect(storedLimits()).toEqual({ budget: null, coolOffUntil: null })
    window.localStorage.setItem(LIMITS_KEY, JSON.stringify({ budget: { amount: -1 }, coolOffUntil: '2000-01-01T00:00:00Z' }))
    expect(storedLimits()).toEqual({ budget: null, coolOffUntil: null })
  })

  it('the cool-off screen names the end and links to the tracker and support', async () => {
    const go = vi.fn()
    render(<CoolOffScreen until={iso(NOW + 3 * 3600_000)} go={go} now={NOW} />)
    expect(screen.getByRole('heading', { name: 'You are taking a break' })).toBeInTheDocument()
    expect(screen.getByText(/3 h left/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Open my bet tracker' }))
    await userEvent.click(screen.getByRole('button', { name: 'Get support' }))
    expect(go.mock.calls).toEqual([['/tracker'], ['/responsible-gambling']])
  })

  it('useNow ticks only when asked to', () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    const seen = []
    function Clock({ ms }) { seen.push(useNow(ms)); return null }
    const { rerender } = render(<Clock ms={null} />)
    act(() => { vi.advanceTimersByTime(120_000) })
    expect(seen.at(-1)).toBe(NOW)
    rerender(<Clock ms={60_000} />)
    act(() => { vi.advanceTimersByTime(60_000) })
    expect(seen.at(-1)).toBe(NOW + 180_000)
  })
})
