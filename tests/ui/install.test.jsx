// Installing the app, and opening it without a connection (iteration 148).
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import InstallApp, { appleTab } from '../../src/components/InstallApp.jsx'
import StaleSlateNotice from '../../src/components/StaleSlateNotice.jsx'
import { watchInstall, WORKER_DELAY_MS } from '../../src/lib/install.js'
import { loadWithFallback } from '../../src/lib/api.js'
import { BREAK_KEY, useAuthState } from '../../src/hooks/useAuth.js'
import { useAutoRefresh } from '../../src/hooks/useAutoRefresh.js'

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); window.localStorage.clear() })
const offerInstall = (prompt = vi.fn(async () => {})) => {
  const e = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt })
  act(() => { window.dispatchEvent(e) })
  return { e, prompt }
}

describe('Install the app', () => {
  it('waits for the browser’s offer, uses it once, and goes', async () => {
    watchInstall({ worker: false })
    render(<InstallApp />)
    expect(screen.queryByText('Install the app')).toBeNull()
    const { e, prompt } = offerInstall()
    expect(e.defaultPrevented).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: 'Install the app' }))
    expect(prompt).toHaveBeenCalledOnce()
    expect(screen.queryByText('Install the app')).toBeNull()
    offerInstall()
    act(() => { window.dispatchEvent(new Event('appinstalled')) })
    expect(screen.queryByText('Install the app')).toBeNull()
  })

  it('explains how on an iPhone or iPad, unless already opened as an app', () => {
    const nav = (/** @type {object} */ n) => /** @type {Navigator} */ ({ maxTouchPoints: 0, ...n })
    expect(appleTab(nav({ userAgent: 'iPhone' }))).toBe(true)
    expect(appleTab(nav({ userAgent: 'Macintosh', maxTouchPoints: 5 }))).toBe(true)
    expect(appleTab(nav({ userAgent: 'Macintosh' }))).toBe(false)
    expect(appleTab(nav({ userAgent: 'iPhone', standalone: true }))).toBe(false)
    expect(appleTab(nav({ userAgent: 'Android' }))).toBe(false)
    const ua = vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('iPhone')
    render(<InstallApp />)
    expect(screen.getByText(/Add to Home Screen/)).toBeInTheDocument()
    ua.mockRestore()
  })

  it('starts the offline worker some time after the page has loaded, and lives without one', () => {
    vi.useFakeTimers()
    const register = vi.fn(async () => { throw new Error('refused') })
    vi.stubGlobal('navigator', { serviceWorker: { register } })
    watchInstall({ worker: true })
    expect(register).not.toHaveBeenCalled()
    vi.advanceTimersByTime(WORKER_DELAY_MS)
    expect(register).toHaveBeenCalledWith('/sw.js')
    vi.stubGlobal('navigator', {})
    expect(() => watchInstall({ worker: true })).not.toThrow()
  })

  it('has a manifest whose icons exist at the sizes it says', () => {
    const m = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'))
    expect(m).toMatchObject({ start_url: '/', scope: '/', display: 'standalone' })
    expect(m.description).toContain('18+')
    for (const i of m.icons) {
      const png = readFileSync(`public${i.src}`)
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(i.sizes)
    }
    expect(m.icons.some((/** @type {{ purpose?: string }} */ i) => i.purpose === 'maskable')).toBe(true)
    expect(readFileSync('index.html', 'utf8')).toContain('rel="manifest" href="/manifest.webmanifest"')
  })
})

describe('without a connection', () => {
  it('saved matches are never called live', async () => {
    const at = '2026-12-26T10:00:00.000Z'
    vi.stubGlobal('fetch', async () => new Response('{"a":1}', { headers: { 'Content-Type': 'application/json', 'X-BetPredict-Saved': at } }))
    expect(await loadWithFallback('/api/slate')).toEqual({ data: { a: 1 }, origin: 'saved', savedAt: at })
  })

  it('says so on today’s matches too, with when they were saved', () => {
    render(<StaleSlateNotice slateDate="2026-12-26" today="2026-12-26" origin="saved" savedAt="2026-12-26T10:00:00.000Z" />)
    expect(screen.getByRole('status')).toHaveTextContent(/You are offline\..*26 December 2026.*saved on this device.*10:00/)
  })

  it('reads the matches again when the connection is back', () => {
    const refresh = vi.fn()
    const { unmount } = renderHook(() => useAutoRefresh(refresh))
    window.dispatchEvent(new Event('online'))
    expect(refresh).toHaveBeenCalledOnce()
    unmount()
    window.dispatchEvent(new Event('online'))
    expect(refresh).toHaveBeenCalledOnce()
  })

  describe('a break still holds', () => {
    const until = new Date(Date.now() + 86_400_000).toISOString()
    const session = (/** @type {object} */ body) => vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }))
    beforeEach(() => vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch') }))
    const load = async () => {
      const { result } = renderHook(() => useAuthState())
      await waitFor(() => expect(result.current.status).toBe('ready'))
      return result.current
    }

    it.each([['signed in', { user: { id: 'u', excludedUntil: until } }], ['signed out', { user: null, breakUntil: until }]])('one begun %s is remembered', async (_, body) => {
      session(body)
      await load()
      expect(window.localStorage.getItem(BREAK_KEY)).toBe(until)
      vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch') })
      expect((await load()).breakUntil).toBe(until)
    })

    it('holds before the server has answered (iteration 149), and is lifted when it says there is none', async () => {
      window.localStorage.setItem(BREAK_KEY, until)
      /** @type {(r: Response) => void} */
      let answer = () => {}
      vi.stubGlobal('fetch', () => new Promise((done) => { answer = done }))
      const { result } = renderHook(() => useAuthState())
      expect(result.current).toMatchObject({ status: 'loading', breakUntil: until })
      expect(window.localStorage.getItem(BREAK_KEY)).toBe(until)
      answer(new Response('{"user":null}', { headers: { 'Content-Type': 'application/json' } }))
      await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', breakUntil: null }))
    })

    it('ends on time, or when the server says there is none', async () => {
      window.localStorage.setItem(BREAK_KEY, new Date(Date.now() - 1000).toISOString())
      expect((await load()).breakUntil).toBeNull()
      window.localStorage.setItem(BREAK_KEY, until)
      session({ user: null })
      expect((await load()).breakUntil).toBeNull()
      expect(window.localStorage.getItem(BREAK_KEY)).toBeNull()
    })
  })
})
