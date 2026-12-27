// "Also when BetPredict is closed" (iteration 151): off until pressed, and only with the browser's permission.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import NoticeSwitch from '../../src/components/NoticeSwitch.jsx'
import { AuthContext } from '../../src/hooks/useAuth.js'
import { setNotice, setPush, seeMatches, NOTICES_KEY } from '../../src/hooks/useNotices.js'
import { toggleFollow } from '../../src/hooks/useFollowed.js'
import { usePushSync, SYNC_DELAY_MS } from '../../src/hooks/usePushSync.js'
import { authState } from './contexts.js'

const NAME = /Also notify this device/
const KEY = 'AQID' // bytes 1, 2, 3
const sub = { endpoint: 'https://fcm.googleapis.com/x', options: { applicationServerKey: new Uint8Array([1, 2, 3]).buffer }, toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/x' }), unsubscribe: vi.fn(async () => true) }
const pushManager = { getSubscription: vi.fn(async () => /** @type {typeof sub | null} */ (null)), subscribe: vi.fn(async () => sub) }
const notification = { permission: 'default', requestPermission: vi.fn(async () => notification.permission) }
/** @type {Array<{ method: string, path: string, body: Record<string, unknown> | null }>} */
let calls
let status = 204

beforeEach(() => {
  calls = []
  status = 204
  notification.permission = 'default'
  pushManager.getSubscription.mockResolvedValue(null)
  vi.stubGlobal('Notification', notification)
  vi.stubGlobal('PushManager', class {})
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => ({ pushManager }), ready: Promise.resolve({ pushManager }) } })
  vi.stubGlobal('fetch', vi.fn(async (/** @type {string} */ path, /** @type {RequestInit} */ init = {}) => {
    calls.push({ method: init.method ?? 'GET', path, body: init.body ? JSON.parse(String(init.body)) : null })
    if (path === '/api/push/key') return new Response(JSON.stringify({ key: KEY }), { headers: { 'Content-Type': 'application/json' } })
    return status === 204 ? new Response(null, { status }) : new Response(JSON.stringify({ error: 'x', message: 'x' }), { status, headers: { 'Content-Type': 'application/json' } })
  }))
  setNotice('matches', true)
  setNotice('tickets', false)
  setPush('')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  Reflect.deleteProperty(navigator, 'serviceWorker')
  setNotice('matches', false)
  setPush('')
})
const show = (/** @type {unknown} */ user = { id: 'u1' }, child = <NoticeSwitch kind="matches" />) => render(<AuthContext.Provider value={authState({ status: 'ready', user })}>{child}</AuthContext.Provider>)
const stored = () => JSON.parse(window.localStorage.getItem(NOTICES_KEY) ?? '{}').push

describe('the switch', () => {
  it('is offered only under a notice that is on, and starts off without asking the browser', () => {
    setNotice('matches', false)
    const { unmount } = show()
    expect(screen.queryByRole('checkbox', { name: NAME })).toBeNull()
    unmount()
    setNotice('matches', true)
    show()
    expect(screen.getByRole('checkbox', { name: NAME })).not.toBeChecked()
    expect(notification.requestPermission).not.toHaveBeenCalled()
  })
  it('turns on with permission, says when nothing comes, and turns off again', async () => {
    notification.permission = 'granted'
    show()
    await userEvent.click(screen.getByRole('checkbox', { name: NAME }))
    await waitFor(() => expect(screen.getByRole('checkbox', { name: NAME })).toBeChecked())
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /api/push/key', 'PUT /api/push/device'])
    expect(calls[1]?.body).toMatchObject({ matches: true, tickets: false, follow: [], timeZone: expect.any(String) })
    expect(screen.getByText(/during a break, on the day a tracked bet loses.*Signing in here again turns them back on/)).toBeInTheDocument()
    expect(stored()).toBe('u1')
    pushManager.getSubscription.mockResolvedValue(sub)
    await userEvent.click(screen.getByRole('checkbox', { name: NAME }))
    await waitFor(() => expect(calls.at(-1)).toMatchObject({ method: 'DELETE', body: { endpoint: sub.endpoint } }))
    expect(sub.unsubscribe).toHaveBeenCalled()
    expect(stored()).toBe('')
  })
  it('stays off when the browser says no, and says what to do', async () => {
    notification.permission = 'denied'
    show()
    await userEvent.click(screen.getByRole('checkbox', { name: NAME }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Your browser blocks notifications from this site')
    expect(screen.getByRole('checkbox', { name: NAME })).not.toBeChecked()
    expect(calls).toEqual([])
  })
  it('stays off when the server refuses', async () => {
    notification.permission = 'granted'
    status = 503
    show()
    await userEvent.click(screen.getByRole('checkbox', { name: NAME }))
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be turned on')
    expect(screen.getByRole('checkbox', { name: NAME })).not.toBeChecked()
  })
  it('is off for another account on this device; signed out it asks to sign in', () => {
    setPush('u1')
    const { unmount } = show({ id: 'u2' })
    expect(screen.getByRole('checkbox', { name: NAME })).not.toBeChecked()
    unmount()
    show(null)
    expect(screen.getByText(/Sign in to also get these/)).toBeInTheDocument()
  })
  it('a browser that cannot do it is offered nothing', () => {
    Reflect.deleteProperty(window, 'PushManager')
    show()
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
  })
})

describe('keeping the server up to date', () => {
  function Sync() { usePushSync(); return null }
  const wait = () => new Promise((r) => { setTimeout(r, SYNC_DELAY_MS + 200) })
  it('sends a change, only for the account that turned it on', async () => {
    notification.permission = 'granted'
    pushManager.getSubscription.mockResolvedValue(sub)
    show({ id: 'u1' }, <Sync />)
    await wait()
    expect(calls).toEqual([])
    setPush('u1')
    toggleFollow('football', 'Arsenal')
    await waitFor(() => expect(calls.at(-1)?.body).toMatchObject({ follow: [{ sport: 'football', name: 'Arsenal' }] }), { timeout: 4000 })
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1)
    toggleFollow('football', 'Arsenal')
    // A match notice closed in the app is not sent to the device either (iteration 152).
    const at = new Date(Date.now() + 600_000).toISOString()
    seeMatches([{ key: 'football|a', at }])
    await waitFor(() => expect(calls.at(-1)?.body).toMatchObject({ follow: [], matchesSeen: { 'football|a': at } }), { timeout: 4000 })
  }, 15_000)
  it('turns itself off when permission was withdrawn', async () => {
    notification.permission = 'denied'
    setPush('u1')
    show({ id: 'u1' }, <Sync />)
    await waitFor(() => expect(stored()).toBe(''), { timeout: 4000 })
  })
})
