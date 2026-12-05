// B17 finding: a match with `link: null` crashed the Predictions page (linkLabel's default
// parameter does not cover null), and with no error boundary the whole app went blank.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ErrorBoundary from '../../src/components/ErrorBoundary.jsx'
import { linkLabel } from '../../src/lib/catalog.js'

afterEach(() => vi.restoreAllMocks())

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
    expect(console.error).toHaveBeenCalledWith('page_render_failed', expect.any(Error), expect.anything())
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
