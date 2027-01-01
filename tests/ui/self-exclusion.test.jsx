// Phase 4: the self-exclusion form and the break screen (src/components/SelfExclusion.jsx).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, renderHook, screen, waitFor, fireEvent, within, cleanup } from '@testing-library/react'
import App from '../../src/App.jsx'
import { TakeABreakSection, fmtUntil } from '../../src/components/SelfExclusion.jsx'
import { AuthContext, useAuthState } from '../../src/hooks/useAuth.js'
import { AUTO_REFRESH_MS } from '../../src/hooks/useAutoRefresh.js'
import { setDataChoice } from '../../src/hooks/useLessData.js'
import { fetchJson } from '../../src/lib/api.js'
import ResponsibleGambling from '../../src/pages/ResponsibleGambling.jsx'
import { slate, match } from '../fixtures.mjs'
import { authState } from './contexts.js'

const json = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
const UNTIL = new Date(Date.now() + 3 * 864e5).toISOString()
const USER = { id: 'u1', email: 'ann@example.com', role: 'user', mfaEnabled: false, createdAt: '2026-12-01T00:00:00Z' }

beforeEach(() => { window.scrollTo = vi.fn(); Element.prototype.scrollIntoView = vi.fn() })
afterEach(() => vi.unstubAllGlobals())

function stubServer(user, breakUntil = null, s = slate('2026-12-04')) {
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

  it('hides the notices too: a tab open when the break began still holds its slate (iteration 146)', async () => {
    const news = { id: 'b', name: 'Mine', stake: 10, currency: 'R', savedAt: 'x', placedAt: '2026-12-04T01:00:00Z',
      legs: [{ date: '2026-12-04', sport: 'football', matchId: 'w', home: 'Arsenal', away: 'Chelsea', market: 'Match Result', pick: 'Arsenal to win', odds: 2 }] }
    const won = slate('2026-12-04', [{ key: 'football', name: 'Football', matches: [match({ id: 'w', home: 'Arsenal', away: 'Chelsea', result: { status: 'won', score: '2-0' } })] }])
    const visit = async (/** @type {string | null} */ until) => {
      window.localStorage.setItem('betpredict.saved.v1', JSON.stringify([news]))
      window.localStorage.setItem('betpredict.seen.v1', JSON.stringify({ b: 'pending' }))
      stubServer(null, until, won)
      window.history.replaceState(null, '', '/')
      return render(<App />)
    }
    const { unmount } = await visit(null)
    expect(await screen.findByText(/A tracked bet settled/)).toBeInTheDocument()
    unmount()
    await visit(UNTIL)
    await screen.findByRole('heading', { name: 'You are taking a break' })
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).startsWith('/api/slate'))).toBe(true))
    await new Promise((r) => { setTimeout(r, 50) }) // the slate is there
    expect(screen.queryByText(/^Updated /)).toBeNull()
    expect(screen.queryByText(/A tracked bet settled/)).toBeNull()
    window.localStorage.clear()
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

  /** The API refuses everything but the session during a break; the saved copy of the matches stays reachable. */
  const refusing = (/** @type {() => object} */ session) => {
    const day = slate('2026-12-04', [{ key: 'football', name: 'Football', matches: [match({ home: 'Arsenal', away: 'Chelsea' })] }])
    const get = vi.fn((/** @type {string} */ url) => {
      const { pathname } = new URL(url, 'http://localhost')
      const s = /** @type {{ user?: { excludedUntil?: string } | null, breakUntil?: string }} */ (session())
      if (pathname === '/api/auth/session') return json(s)
      if (pathname === '/api/health') return json({ status: 'ok', redis: true })
      if (pathname.startsWith('/data/')) return json(pathname.includes('dates') ? [] : day)
      if (s.breakUntil || s.user?.excludedUntil) return json({ error: 'self_excluded', until: UNTIL }, 403)
      return pathname === '/api/slate' ? json(day) : pathname === '/api/dates' ? json([]) : json({ error: 'not_found' }, 404)
    })
    vi.stubGlobal('fetch', get)
    return get
  }
  const search = async (/** @type {string} */ text) => {
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    const dialog = await screen.findByRole('dialog', { name: 'Command palette' })
    fireEvent.change(within(dialog).getByRole('combobox'), { target: { value: text } })
    return dialog
  }

  it('search says a break is running and until when, and lists no match or closed page (iteration 190, U3)', async () => {
    const get = refusing(() => ({ user: null, breakUntil: UNTIL }))
    window.history.replaceState(null, '', '/')
    render(<App />)
    await screen.findByRole('heading', { name: 'You are taking a break' })
    const dialog = await search('')
    const names = () => within(dialog).queryAllByRole('option').map((o) => o.textContent)
    expect(names()).toEqual(['Responsible gambling', expect.stringMatching(/^Switch to/)])
    const box = within(dialog).getByRole('combobox')
    expect(box).toHaveAccessibleDescription(`You are taking a break until ${fmtUntil(UNTIL)}. Matches and predictions cannot be searched until then.`)
    for (const text of ['ars', 'builder', 'refresh']) {
      fireEvent.change(box, { target: { value: text } })
      expect(names(), text).toEqual([])
      expect(within(dialog).getByText(/^You are taking a break until/)).toBeInTheDocument()
    }
    fireEvent.change(box, { target: { value: 'help' } })
    expect(names()).toEqual(['Responsible gambling'])
    // The refusal is an answer: no saved copy of the matches is fetched, and nothing hints at one.
    expect(get.mock.calls.map(([u]) => u).filter((u) => u.startsWith('/data/'))).toEqual([])
    expect(screen.queryByText('Snapshot')).toBeNull()
    expect(screen.queryByText(/^Updated /)).toBeNull()
    expect(screen.queryByRole('link', { name: /^Accumulator builder, / })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Refresh data' })).toBeNull()
  })

  it('a tab open when the break began elsewhere shows the break screen at its next refresh (iteration 190)', async () => {
    let session = /** @type {object} */ ({ user: USER })
    const get = refusing(() => session)
    window.history.replaceState(null, '', '/predictions')
    render(<App />)
    await screen.findAllByText('Arsenal')
    session = { user: { ...USER, excludedUntil: UNTIL } }
    get.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh data' }))
    expect(await screen.findByRole('heading', { name: 'You are taking a break' })).toBeInTheDocument()
    expect(screen.queryByText('Arsenal')).toBeNull()
    expect(within(await search('ars')).queryAllByRole('option')).toEqual([])
    expect(get.mock.calls.map(([u]) => u).filter((u) => u.startsWith('/data/'))).toEqual([])
  })

  it('reaches an open tab that uses less data, which does not refresh its matches by itself (iteration 198)', async () => {
    let session = /** @type {object} */ ({ user: USER })
    const get = refusing(() => session)
    setDataChoice('less')
    window.history.replaceState(null, '', '/predictions')
    render(<App />)
    await screen.findAllByText('Arsenal')
    await screen.findByText(/^Using less data/)
    session = { user: { ...USER, excludedUntil: UNTIL } }
    get.mockClear()
    const real = Date.now
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => real() + AUTO_REFRESH_MS + 1000)
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    clock.mockRestore()
    expect(await screen.findByRole('heading', { name: 'You are taking a break' })).toBeInTheDocument()
    expect(get.mock.calls.map(([u]) => u).filter((u) => u.startsWith('/api/slate'))).toEqual([])
    act(() => setDataChoice('auto'))
  })

  it('any request refused for a break asks who is signed in again; no answer changes nothing (iteration 198)', async () => {
    let session = /** @type {object} */ ({ user: USER })
    let down = false
    const get = refusing(() => session)
    vi.stubGlobal('fetch', (/** @type {string} */ url) => (down ? Promise.reject(new TypeError('offline')) : get(url)))
    const { result } = renderHook(() => useAuthState())
    await waitFor(() => expect(result.current.user).toEqual(USER))
    down = true
    act(() => result.current.recheck())
    await act(async () => { await new Promise((r) => { setTimeout(r, 20) }) })
    expect(result.current).toMatchObject({ user: USER, available: true })
    down = false
    session = { user: { ...USER, excludedUntil: UNTIL } }
    await act(async () => { await expect(fetchJson('/api/slate?mixed=only')).rejects.toThrow() })
    await waitFor(() => expect(result.current.user?.excludedUntil).toBe(UNTIL))
    // Known now: further refusals ask nothing.
    get.mockClear()
    await act(async () => { await expect(fetchJson('/api/stats')).rejects.toThrow() })
    expect(get.mock.calls.map(([u]) => u)).toEqual(['/api/stats'])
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

describe('starting a break leaves the dialog (iteration 183, review U22)', () => {
  const start = async () => {
    const serve = /** @type {typeof fetch} */ (globalThis.fetch)
    vi.stubGlobal('fetch', vi.fn((url, init) => (String(url).endsWith('/api/auth/self-exclusion') ? json({ user: { ...USER, excludedUntil: UNTIL } }) : serve(url, init))))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /cannot be ended early/ }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start my break' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  }
  it('from account settings: the break screen, with its heading in focus', async () => {
    stubServer(USER)
    window.history.replaceState(null, '', '/')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /^Account:/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Account settings' }))
    await start()
    await waitFor(() => expect(screen.getByRole('heading', { name: 'You are taking a break' })).toHaveFocus())
  })
  it('from the support page: stays with the help, and says until when', async () => {
    stubServer(USER)
    window.history.replaceState(null, '', '/responsible-gambling')
    render(<App />)
    const button = await screen.findByRole('button', { name: 'Take a break' })
    await waitFor(() => expect(button).toBeEnabled())
    fireEvent.click(button)
    await start()
    await waitFor(() => expect(screen.getByText(/^Your break runs until/)).toHaveFocus())
  })
  it('does not take the focus when a break was already running', async () => {
    stubServer({ ...USER, excludedUntil: UNTIL })
    window.history.replaceState(null, '', '/')
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'You are taking a break' })).not.toHaveFocus()
  })
})

describe('the break on the support page (RG-2)', () => {
  const open = (user, breakUntil) => {
    stubServer(user, breakUntil)
    window.history.replaceState(null, '', '/responsible-gambling')
    render(<App />)
  }

  it('opens the break form for a signed-in account, and closes back to the button', async () => {
    open(USER)
    const button = await screen.findByRole('button', { name: 'Take a break' })
    await waitFor(() => expect(button).toBeEnabled())
    fireEvent.click(button)
    const dialog = await screen.findByRole('dialog', { name: 'Take a break from BetPredict' })
    expect(within(dialog).getByRole('button', { name: 'Start my break' })).toBeDisabled()
    expect(within(dialog).getAllByRole('radio')).toHaveLength(5)
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('offers sign-in when signed out, and a longer break while one runs', async () => {
    open(null)
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in to take a break' }))
    expect(await screen.findByRole('dialog', { name: 'Sign in' })).toBeInTheDocument()
    cleanup()
    open({ ...USER, excludedUntil: UNTIL })
    expect(await screen.findByRole('button', { name: 'Make my break longer' })).toBeInTheDocument()
  })

  it('leaves it out where there are no accounts', () => {
    render(<AuthContext.Provider value={authState({ status: 'ready', available: false, user: null })}><ResponsibleGambling /></AuthContext.Provider>)
    expect(screen.queryByText('A break from BetPredict.')).toBeNull()
  })
})
