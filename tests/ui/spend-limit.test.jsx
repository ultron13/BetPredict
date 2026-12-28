// Iteration 155: the monthly limit in the bet tracker.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import SpendLimit from '../../src/components/SpendLimit.jsx'
import { AuthContext } from '../../src/hooks/useAuth.js'
import { LIMIT_KEY } from '../../src/hooks/useSpendLimit.js'
import { authState } from './contexts.js'

const bet = (/** @type {number | null} */ stake, over = {}) => ({ id: String(Math.random()), name: 'B', legs: [], stake, currency: 'R', savedAt: null, placedAt: new Date().toISOString(), ...over })
/** @param {unknown[]} saved @param {ReturnType<typeof authState> | null} [auth] */
const show = (saved, auth = null, go = vi.fn()) => ({ go, ...render(<AuthContext.Provider value={auth}><SpendLimit saved={/** @type {Parameters<typeof SpendLimit>[0]['saved']} */ (saved)} go={go} /></AuthContext.Provider>) })
const store = (/** @type {object | null} */ l) => act(() => {
  if (l) window.localStorage.setItem(LIMIT_KEY, JSON.stringify(l)); else window.localStorage.clear()
  window.dispatchEvent(new StorageEvent('storage', { key: LIMIT_KEY }))
})
const daysAgo = (/** @type {number} */ n) => new Date(Date.now() - n * 86400000).toISOString()

beforeEach(() => store(null))
afterEach(() => vi.unstubAllGlobals())

describe('monthly limit', () => {
  it('is set, shown against the month, and removed, in this browser when signed out', async () => {
    show([bet(100), bet(50.5), bet(999, { placedAt: null }), bet(10, { currency: '£' }), bet(null)])
    await userEvent.click(screen.getByRole('button', { name: 'Set a limit' }))
    const amount = screen.getByRole('textbox', { name: /Most I want to stake/ })
    await userEvent.type(amount, 'lots')
    await userEvent.click(screen.getByRole('button', { name: 'Save limit' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/above 0/)
    await userEvent.clear(amount)
    await userEvent.type(amount, '500')
    await userEvent.click(screen.getByRole('button', { name: 'Save limit' }))
    expect(await screen.findByText('R150.50')).toBeInTheDocument()
    expect(screen.getByText('R500.00')).toBeInTheDocument()
    expect(screen.getByText('Not counted: 1 bet without a stake and 1 bet in another currency.')).toBeInTheDocument()
    expect(screen.getByText(/Kept in this browser/)).toBeInTheDocument()
    expect(JSON.parse(window.localStorage.getItem(LIMIT_KEY) ?? '')).toMatchObject({ amount: 500, currency: 'R' })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Change limit' })).toHaveFocus())
    // Never an amount left to spend.
    expect(document.body.textContent).not.toMatch(/349|remaining|\bleft\b/i)
    expect(screen.queryByText(/more than you planned/)).toBeNull()
    // One press only asks (iteration 183, review U21); the safe answer has the focus.
    await userEvent.click(screen.getByRole('button', { name: 'Remove limit' }))
    expect(screen.getByRole('group', { name: /^Remove your monthly limit of R500\.00\?/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Keep my limit' })).toHaveFocus()
    expect(window.localStorage.getItem(LIMIT_KEY)).toContain('500')
    await userEvent.click(screen.getByRole('button', { name: 'Keep my limit' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Change limit' })).toHaveFocus())
    expect(screen.queryByRole('group')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Remove limit' }))
    await userEvent.click(screen.getByRole('button', { name: 'Yes, remove it' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Set a limit' })).toHaveFocus())
    expect(screen.getByText('Limit removed.')).not.toHaveClass('sr-only') // for everyone, not only screen readers
    expect(screen.queryByRole('group')).toBeNull()
  })
  it('past the limit says so once, with help', async () => {
    store({ amount: 100, currency: 'R', setAt: daysAgo(1), reviewedAt: daysAgo(1) })
    const { go } = show([bet(100.01)])
    expect(screen.getByText(/more than you planned this month/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('link', { name: /confidential help/ }))
    expect(go).toHaveBeenCalledWith('/responsible-gambling')
  })
  it('asks after 30 days whether it still suits, until answered', async () => {
    store({ amount: 100, currency: 'R', setAt: daysAgo(90), reviewedAt: daysAgo(31) })
    show([])
    await userEvent.click(screen.getByRole('button', { name: 'Yes, keep it' }))
    await waitFor(() => expect(screen.queryByText(/still suit you/)).toBeNull())
    expect(screen.getByText('R100.00')).toBeInTheDocument()
  })
  it("signed in, uses the account's limit and never this browser's", async () => {
    store({ amount: 77, currency: 'R', setAt: daysAgo(1), reviewedAt: daysAgo(1) })
    const setUser = vi.fn()
    const user = { id: 'u', email: 'a@b.c' }
    const saved = { ...user, spendLimit: { amount: 20, currency: '', setAt: daysAgo(0), reviewedAt: daysAgo(0) } }
    /** @type {{ status: number, body: unknown }} */
    let answer = { status: 500, body: {} }
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: answer.status < 400, status: answer.status, json: async () => answer.body })))
    show([], authState({ status: 'ready', user, setUser }))
    expect(screen.queryByText('R77.00')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Set a limit' }))
    await userEvent.type(screen.getByRole('textbox'), '20')
    await userEvent.click(screen.getByRole('button', { name: 'Save limit' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/wrong on our side/) // still open, nothing lost
    expect(screen.getByRole('textbox')).toHaveValue('20')
    answer = { status: 200, body: { user: saved } }
    await userEvent.click(screen.getByRole('button', { name: 'Save limit' }))
    await waitFor(() => expect(setUser).toHaveBeenCalledWith(saved))
    expect(JSON.parse(window.localStorage.getItem(LIMIT_KEY) ?? '').amount).toBe(77)
  })
  it('shows nothing until the account is known', () => {
    store({ amount: 77, currency: 'R', setAt: daysAgo(1), reviewedAt: daysAgo(1) })
    const { container } = show([], authState({ status: 'loading' }))
    expect(container).toBeEmptyDOMElement()
  })
})
