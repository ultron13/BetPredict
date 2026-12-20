// Iteration 68: the web app reports caught errors to POST /api/client-errors.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import ErrorBoundary from '../../src/components/ErrorBoundary.jsx'
import { reportClientError, resetClientErrors, watchClientErrors, describeError, MAX_REPORTS } from '../../src/lib/clientErrors.js'

/** @type {import('vitest').Mock} */
let fetchMock
beforeEach(() => {
  resetClientErrors()
  fetchMock = vi.fn(async () => new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

const sentBodies = () => fetchMock.mock.calls.map((c) => JSON.parse(String(c[1].body)))

describe('reportClientError', () => {
  it('posts the error with the CSRF header and the page path, once per distinct error', async () => {
    window.history.replaceState(null, '', '/tracker?q=x')
    await reportClientError('error', new TypeError('bad'))
    await reportClientError('error', new TypeError('bad'))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/client-errors')
    expect(init).toMatchObject({ method: 'POST', keepalive: true, headers: { 'X-Requested-With': 'BetPredict' } })
    expect(sentBodies()[0]).toMatchObject({ kind: 'error', name: 'TypeError', message: 'bad', page: '/tracker' })
  })

  it(`sends at most ${MAX_REPORTS} a page load and never throws`, async () => {
    for (let i = 0; i < MAX_REPORTS + 3; i++) await reportClientError('error', `e${i}`)
    expect(fetchMock).toHaveBeenCalledTimes(MAX_REPORTS)
    resetClientErrors()
    fetchMock.mockRejectedValueOnce(new TypeError('offline'))
    await expect(reportClientError('error', 'x')).resolves.toBeUndefined()
  })

  it('describes anything thrown', () => {
    expect(describeError('plain')).toEqual({ name: null, message: 'plain', stack: null })
    expect(describeError({ code: 1 })).toMatchObject({ message: '{"code":1}' })
    expect(describeError(new Error(''))).toMatchObject({ name: 'Error', message: 'Error' })
  })
})

describe('where reports come from', () => {
  it('the error boundary reports a page that failed to render, with its component stack', async () => {
    /** @returns {import('react').ReactNode} */
    function Boom() { throw new Error('bad data') }
    render(<ErrorBoundary><Boom /></ErrorBoundary>)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(sentBodies()[0]).toMatchObject({ kind: 'render', message: 'bad data', componentStack: expect.stringContaining('Boom') })
  })

  it('a page whose code could not load is a chunk report', async () => {
    /** @returns {import('react').ReactNode} */
    function Stale() { throw new TypeError('Failed to fetch dynamically imported module: /assets/x.js') }
    render(<ErrorBoundary><Stale /></ErrorBoundary>)
    await waitFor(() => expect(sentBodies()[0]).toMatchObject({ kind: 'chunk' }))
  })

  it('uncaught errors and rejections, until stopped', async () => {
    const stop = watchClientErrors()
    window.dispatchEvent(new ErrorEvent('error', { error: new Error('uncaught'), message: 'uncaught' }))
    const ev = new Event('unhandledrejection')
    Object.assign(ev, { reason: new Error('rejected') })
    window.dispatchEvent(ev)
    await waitFor(() => expect(sentBodies().map((b) => [b.kind, b.message])).toEqual([['error', 'uncaught'], ['rejection', 'rejected']]))
    stop()
    // A plain Event, so jsdom does not report it as an uncaught error once nothing listens.
    const late = new Event('unhandledrejection')
    Object.assign(late, { reason: new Error('after') })
    window.dispatchEvent(late)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
