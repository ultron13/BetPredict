// Iteration 201 (release audit F3): while the server could not say who is signed in, the app said "signed out":
// saved bets were gone from the tracker, under "Kept in this browser only. Sign in to keep them in your account."
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { AuthContext, useAuthState } from '../../src/hooks/useAuth.js'
import { AWAY_KEY, SAVED_KEY, SlipContext, importedKey, useSlipState } from '../../src/hooks/useSlip.js'
import SyncNotice from '../../src/components/SyncNotice.jsx'
import AccountMenu from '../../src/components/AccountMenu.jsx'
import ResponsibleGambling from '../../src/pages/ResponsibleGambling.jsx'
import Tracker from '../../src/pages/Tracker.jsx'
import { YourBetsPanel } from '../../src/components/dashboard.jsx'
import { authState } from './contexts.js'
import { partial } from '../fixtures.mjs'

const USER = { id: 'u-ann', email: 'ann@example.com', role: 'user' }
const json = (/** @type {unknown} */ body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const leg = (/** @type {number} */ n) => ({ date: '2026-12-04', sport: 'football', matchId: `m${n}`, home: `H${n}`, away: `A${n}`, market: 'Match Result', pick: `H${n} to win`, odds: 2, key: `k${n}` })
const away = (over = {}) => authState({ status: 'ready', available: false, unreachable: true, recheck: vi.fn(), ...over })

beforeEach(() => window.localStorage.clear())
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

/** @param {{ auth: import('../../src/hooks/useAuth.js').AuthState, children: import('react').ReactNode }} props */
function App({ auth, children }) {
  return <AuthContext.Provider value={auth}><SlipContext.Provider value={useSlipState({ unreachable: auth.unreachable })}>{children}</SlipContext.Provider></AuthContext.Provider>
}

describe('the account check', () => {
  it('asks again by itself, and signs in once the server answers', async () => {
    vi.useFakeTimers()
    let up = false
    vi.stubGlobal('fetch', vi.fn(async () => (up ? json({ user: USER }) : json({}, 503))))
    const { result } = renderHook(() => useAuthState())
    await act(async () => { await vi.advanceTimersByTimeAsync(10) })
    expect(result.current).toMatchObject({ status: 'ready', unreachable: true, user: null })
    up = true
    await act(async () => { await vi.advanceTimersByTimeAsync(31_000) })
    expect(result.current).toMatchObject({ available: true, unreachable: false, user: { email: USER.email } })
    const calls = vi.mocked(fetch).mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000) })
    expect(vi.mocked(fetch).mock.calls.length).toBe(calls) // and no more after that
  })
})

describe('what the pages say', () => {
  it('the tracker: the account could not be reached, never "sign in to keep them" or "no bets yet"', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({}, 503)))
    const auth = away()
    render(<App auth={auth}><Tracker slate={null} go={vi.fn()} /></App>)
    expect(screen.getByText(/Accounts could not be reached\. If you have one, what is saved in it is not shown here/)).toBeInTheDocument()
    expect(screen.getByText('No tracked bets to show')).toBeInTheDocument()
    expect(screen.getByText('No saved accumulators to show')).toBeInTheDocument()
    for (const wrong of [/Sign in to keep/i, /sign in to keep them/, /No tracked bets yet/, /No saved accumulators yet/, /monthly limit/i]) expect(screen.queryByText(wrong)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(auth.recheck).toHaveBeenCalled()
  })

  it('the same for a signed-in tab whose list did not load', () => {
    const slip = partial({ saved: [], sync: { status: 'error', error: 'down', offer: 0, unsent: 0 }, retrySync: vi.fn() })
    render(<AuthContext.Provider value={authState({ status: 'ready', user: USER })}><SlipContext.Provider value={slip}><YourBetsPanel slate={null} go={vi.fn()} /></SlipContext.Provider></AuthContext.Provider>)
    expect(screen.getByText(/Bets kept in an account are not shown until it can be reached/)).toBeInTheDocument()
    expect(screen.queryByText('No tracked bets')).toBeNull()
  })

  it('the top bar offers to try again, and a break says why it cannot start', async () => {
    const auth = away()
    render(<App auth={auth}><AccountMenu /><ResponsibleGambling /></App>)
    await userEvent.click(screen.getByRole('button', { name: 'Reconnect: accounts not reached' }))
    expect(auth.recheck).toHaveBeenCalledTimes(1)
    expect(screen.getByText(/it cannot be started just now/)).toBeInTheDocument()
  })

  it('signed out, as before', () => {
    render(<App auth={authState({ status: 'ready' })}><SyncNotice slipApi={partial({ sync: { status: 'local', error: null, offer: 0 } })} /></App>)
    expect(screen.getByText(/Kept in this browser only\. Sign in/)).toBeInTheDocument()
  })
})

describe('a bet tracked during the outage', () => {
  it('is offered to the account afterwards, alone, even where the browser was asked before', async () => {
    window.localStorage.setItem(importedKey(USER.id), 'dismissed')
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([{ id: 'old', name: 'Left here on purpose', legs: [leg(1)], savedAt: null, placedAt: null }]))
    const importItems = vi.fn(async (/** @type {unknown[]} */ items) => ({ imported: items.length, skipped: 0 }))
    const remote = partial({ list: async () => [], importItems })
    const { result, rerender } = renderHook((/** @type {{ user: typeof USER | null, unreachable: boolean }} */ p) => useSlipState({ ...p, remote }), { initialProps: { user: null, unreachable: true } })
    act(() => { result.current.track([leg(2)], 'During the outage') })
    rerender({ user: USER, unreachable: false })
    await waitFor(() => expect(result.current.sync).toMatchObject({ status: 'ready', offer: 1 }))
    await act(async () => { await result.current.importLocal() })
    expect(importItems.mock.calls[0][0]).toMatchObject([{ name: 'During the outage' }])
    expect(window.localStorage.getItem(AWAY_KEY)).toBeNull()
  })

  it('one tracked while simply signed out is not', async () => {
    window.localStorage.setItem(importedKey(USER.id), 'dismissed')
    const remote = partial({ list: async () => [] })
    const { result, rerender } = renderHook((/** @type {{ user: typeof USER | null }} */ p) => useSlipState({ ...p, remote }), { initialProps: { user: null } })
    act(() => { result.current.track([leg(2)], 'Signed out') })
    rerender({ user: USER })
    await waitFor(() => expect(result.current.sync).toMatchObject({ status: 'ready', offer: 0 }))
  })
})
