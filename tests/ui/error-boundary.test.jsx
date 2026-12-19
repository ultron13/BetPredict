// B17 finding: a match with `link: null` crashed the Predictions page (linkLabel's default
// parameter does not cover null), and with no error boundary the whole app went blank.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import ErrorBoundary, { isChunkLoadError } from '../../src/components/ErrorBoundary.jsx'
import { linkLabel } from '../../src/lib/catalog.js'

afterEach(() => vi.restoreAllMocks())

/** @returns {import('react').ReactNode} */
function Boom() { throw new Error('bad data') }

describe('linkLabel', () => {
  it('accepts a missing link', () => {
    expect([linkLabel(null), linkLabel(undefined), linkLabel(''), linkLabel('https://www.sportsmole.co.uk/x')]).toEqual(['Source', 'Source', 'Source', 'SportsMole'])
  })
})

describe('ErrorBoundary', () => {
  it('shows a message with reload and overview actions instead of a blank app', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const onHome = vi.fn()
    const reload = vi.fn()
    vi.stubGlobal('location', { ...window.location, reload })
    render(<><nav>Menu</nav><ErrorBoundary onHome={onHome}><Boom /></ErrorBoundary></>)
    expect(screen.getByRole('alert')).toHaveTextContent('This page could not be shown')
    expect(screen.getByText('Menu')).toBeInTheDocument() // the rest of the shell survives
    await userEvent.click(screen.getByRole('button', { name: 'Go to overview' }))
    expect(onHome).toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Reload the page' }))
    expect(reload).toHaveBeenCalled()
    const line = vi.mocked(console.error).mock.calls.map(([l]) => l).find((l) => typeof l === 'string' && l.includes('page_render_failed'))
    expect(JSON.parse(line)).toMatchObject({ level: 'error', msg: 'page_render_failed', error: { name: 'Error' }, page: expect.any(String) })
    vi.unstubAllGlobals()
  })
  it('renders its children when nothing fails, and omits the overview button without onHome', () => {
    const { unmount } = render(<ErrorBoundary><p>fine</p></ErrorBoundary>)
    expect(screen.getByText('fine')).toBeInTheDocument()
    unmount()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<ErrorBoundary><Boom /></ErrorBoundary>)
    expect(screen.queryByRole('button', { name: 'Go to overview' })).toBeNull()
  })
})

// 2026-12-13: a tab opened before a deploy cannot load a page's code (its files are gone), and
// the page said "Something in its data was not as expected".
describe('ErrorBoundary after a deploy', () => {
  it('recognises a failed page load in each browser\'s wording', () => {
    for (const m of [
      'Failed to fetch dynamically imported module: https://x/assets/Results-abc.js', // Chrome
      'error loading dynamically imported module: https://x/assets/Results-abc.js', // Firefox
      'Importing a module script failed.', // Safari
      'Unable to preload CSS for /assets/Results-abc.css', // Vite
    ]) expect(isChunkLoadError(new TypeError(m))).toBe(true)
    expect(isChunkLoadError(new Error('bad data'))).toBe(false)
    expect(isChunkLoadError(null)).toBe(false)
  })

  it('asks for a reload to get the new version', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const reload = vi.fn()
    vi.stubGlobal('location', { ...window.location, reload })
    /** @returns {import('react').ReactNode} */
    function Stale() { throw new TypeError('Failed to fetch dynamically imported module: https://x/assets/Results-old.js') }
    render(<ErrorBoundary onHome={vi.fn()}><Stale /></ErrorBoundary>)
    expect(screen.getByRole('alert')).toHaveTextContent('BetPredict has been updated')
    expect(screen.queryByText(/not as expected/)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Reload the page' }))
    expect(reload).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})
