// Phase 4: the self-exclusion form and the break screen (src/components/SelfExclusion.jsx).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import App from '../../src/App.jsx'
import { TakeABreakSection } from '../../src/components/SelfExclusion.jsx'
import { AuthContext } from '../../src/hooks/useAuth.js'
import { slate } from '../fixtures.mjs'

const json = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
const UNTIL = new Date(Date.now() + 3 * 864e5).toISOString()
const USER = { id: 'u1', email: 'ann@example.com', role: 'user', mfaEnabled: false, createdAt: '2026-12-01T00:00:00Z' }

beforeEach(() => { window.scrollTo = vi.fn(); Element.prototype.scrollIntoView = vi.fn() })
afterEach(() => vi.unstubAllGlobals())

function stubServer(user, breakUntil = null) {
  const s = slate('2026-12-04')
  vi.stubGlobal('fetch', vi.fn((url) => {
    const u = new URL(url, 'http://localhost')
    if (u.pathname === '/api/auth/session') return json({ user, ...(breakUntil ? { breakUntil } : {}) })
    if (u.pathname === '/api/auth/logout') return Promise.resolve(new Response(null, { status: 204 }))
    if (u.pathname === '/api/slate') return json(s)
    if (u.pathname === '/api/health') return json({ status: 'ok', redis: true })
    if (u.pathname === '/api/dates') return json([])
    return json({ error: 'not_found' }, 404)
  }))
}

describe('the break screen', () => {
  it('replaces every page while the break runs, but not the support page', async () => {
    stubServer({ ...USER, excludedUntil: UNTIL })
    window.history.replaceState(null, '', '/predictions')
    const { unmount } = render(<App />)
    expect(await screen.findByRole('heading', { name: 'You are taking a break' })).toBeInTheDocument()
    expect(screen.getByText(/cannot be ended early/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Ask the assistant/ })).toBeNull()
    unmount()
    window.history.replaceState(null, '', '/responsible-gambling')
    render(<App />)
    await waitFor(() => expect(screen.getAllByText(/GAMSTOP/).length).toBeGreaterThan(0))
    expect(screen.queryByRole('heading', { name: 'You are taking a break' })).toBeNull()
  })

  it('holds on this browser after sign-out (owner decision 2026-12-20)', async () => {
    stubServer({ ...USER, excludedUntil: UNTIL })
    window.history.replaceState(null, '', '/predictions')
    render(<App />)
    expect(await screen.findByText(/to this account and on this browser/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull())
    expect(screen.getByRole('heading', { name: 'You are taking a break' })).toBeInTheDocument()
    expect(screen.getByText(/closed on this browser until then/)).toBeInTheDocument()
  })

  it('shows for a signed-out visitor whose browser carries a break', async () => {
    stubServer(null, UNTIL)
    window.history.replaceState(null, '', '/')
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'You are taking a break' })).toBeInTheDocument()
    expect(screen.getByText(/closed on this browser until then/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull()
  })

  it('is not shown without a running break (the API omits excludedUntil once it ends)', async () => {
    stubServer(USER)
    window.history.replaceState(null, '', '/')
    render(<App />)
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument())
    expect(screen.queryByRole('heading', { name: 'You are taking a break' })).toBeNull()
  })
})

describe('TakeABreakSection', () => {
  const withAuth = (auth) => render(<AuthContext.Provider value={auth}><TakeABreakSection /></AuthContext.Provider>)

  it('needs a confirmation, then starts the chosen break', async () => {
    const fetchMock = vi.fn((/** @type {string} */ _url, /** @type {RequestInit} */ _init) => json({ user: { ...USER, excludedUntil: UNTIL } }))
    vi.stubGlobal('fetch', fetchMock)
    const setUser = vi.fn()
    withAuth({ user: USER, setUser })
    const start = screen.getByRole('button', { name: 'Start my break' })
    expect(start).toBeDisabled()
    fireEvent.click(screen.getByRole('radio', { name: '30 days' }))
    fireEvent.click(screen.getByRole('checkbox', { name: /cannot be ended early/ }))
    expect(start).toBeEnabled()
    fireEvent.click(start)
    await waitFor(() => expect(setUser).toHaveBeenCalledWith({ ...USER, excludedUntil: UNTIL }))
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/auth/self-exclusion')
    expect(init).toMatchObject({ method: 'POST', headers: expect.objectContaining({ 'X-Requested-With': 'BetPredict' }) })
    expect(JSON.parse(String(init?.body))).toEqual({ period: '30d', confirm: true })
  })

  it('says when a break already runs and shows server errors', async () => {
    vi.stubGlobal('fetch', vi.fn(() => json({ error: 'too_many_requests', message: 'Too many attempts.' }, 429)))
    withAuth({ user: { ...USER, excludedUntil: UNTIL }, setUser: vi.fn() })
    expect(screen.getByRole('status')).toHaveTextContent(/can only make it longer/)
    fireEvent.click(screen.getByRole('checkbox', { name: /cannot be ended early/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Start my break' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts.')
  })
})
