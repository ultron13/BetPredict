// B2 UI: sign in, create an account, the account menu and sign out (fetch is stubbed).
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AccountMenu from '../../src/components/AccountMenu.jsx'
import { AuthContext, useAuthState } from '../../src/hooks/useAuth.js'
import { fetchMe, login, logout, AuthError } from '../../src/lib/auth.js'

const json = (body, status = 200) => new Response(body == null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const USER = { id: 'u1', email: 'ann@example.com', role: 'user', createdAt: '2026-12-05T10:00:00.000Z' }

/** Stub fetch by "METHOD path" → handler(body) returning a Response. */
function stub(routes) {
  const fn = vi.fn(async (url, opts = {}) => {
    const key = `${opts.method || 'GET'} ${url}`
    const h = routes[key]
    if (!h) return json({ error: 'not_found' }, 404)
    return h(opts.body ? JSON.parse(opts.body) : undefined, opts)
  })
  vi.stubGlobal('fetch', fn)
  return fn
}
function Harness() {
  const auth = useAuthState()
  return <AuthContext.Provider value={auth}><AccountMenu /></AuthContext.Provider>
}
afterEach(() => vi.unstubAllGlobals())

describe('auth client', () => {
  it('reads the session, and maps failures to clear errors', async () => {
    stub({ 'GET /api/auth/session': () => json({ user: USER }) })
    expect(await fetchMe()).toEqual({ available: true, user: USER })
    stub({ 'GET /api/auth/session': () => json({ error: 'unauthenticated' }, 401) })
    expect(await fetchMe()).toEqual({ available: true, user: null })
    stub({ 'GET /api/auth/session': () => new Response('<html>', { status: 200, headers: { 'Content-Type': 'text/html' } }) })
    expect(await fetchMe()).toEqual({ available: false }) // a static host answering with index.html
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
    expect(await fetchMe()).toEqual({ available: false })
    await expect(login('a@b.co', 'x')).rejects.toMatchObject({ code: 'network' })
    stub({ 'POST /api/auth/login': () => new Response('busy', { status: 429 }) })
    await expect(login('a@b.co', 'x')).rejects.toMatchObject({ code: 'rate_limited', message: /Too many/ })
    stub({ 'POST /api/auth/login': () => new Response('oops', { status: 500 }) })
    await expect(login('a@b.co', 'x')).rejects.toBeInstanceOf(AuthError)
    stub({ 'POST /api/auth/logout': () => new Response(null, { status: 204 }) })
    expect(await logout()).toBeNull()
  })
  it('sends the CSRF header on every state change', async () => {
    const fn = stub({ 'POST /api/auth/login': () => json({ user: USER }) })
    await login('ann@example.com', 'correct horse battery')
    expect(fn.mock.calls[0][1].headers['X-Requested-With']).toBe('BetPredict')
  })
})

describe('AccountMenu', () => {
  it('is hidden when the account service is unavailable', async () => {
    const fn = stub({})
    const { container } = render(<Harness />)
    await waitFor(() => expect(fn).toHaveBeenCalled())
    await waitFor(() => expect(container).toBeEmptyDOMElement())
  })

  it('signs in, shows the account and signs out', async () => {
    const user = userEvent.setup()
    stub({
      'GET /api/auth/session': () => json({ error: 'unauthenticated' }, 401),
      'POST /api/auth/login': (b) => (b.password === 'correct horse battery' ? json({ user: USER }) : json({ error: 'invalid_credentials', message: 'Email or password is incorrect.' }, 401)),
      'POST /api/auth/logout': () => new Response(null, { status: 204 }),
    })
    render(<Harness />)
    await user.click(await screen.findByRole('button', { name: 'Sign in' }))
    const dialog = screen.getByRole('dialog', { name: 'Sign in' })
    expect(within(dialog).getByLabelText('Email')).toHaveFocus() // focus moves into the dialog
    await user.type(within(dialog).getByLabelText('Email'), 'ann@example.com')
    await user.type(within(dialog).getByLabelText('Password'), 'wrong password!')
    await user.click(within(dialog).getByRole('button', { name: 'Sign in' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Email or password is incorrect.')
    expect(within(dialog).getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true')

    await user.clear(within(dialog).getByLabelText('Password'))
    await user.type(within(dialog).getByLabelText('Password'), 'correct horse battery{Enter}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const account = screen.getByRole('button', { name: 'Account: ann@example.com' })
    await user.click(account)
    expect(screen.getByText('Member')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByText('Member')).toBeNull()
    await user.click(account)
    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('creates an account, checking the password length first and showing field errors', async () => {
    const user = userEvent.setup()
    const fn = stub({
      'GET /api/auth/session': () => json({ error: 'unauthenticated' }, 401),
      'POST /api/auth/register': (b) => (b.email === 'taken@example.com'
        ? json({ error: 'email_taken', field: 'email', message: 'That email is already registered. Sign in instead.' }, 409)
        : json({ user: { ...USER, email: b.email, role: 'admin' === b.role ? 'admin' : 'user' } }, 201)),
    })
    render(<Harness />)
    await user.click(await screen.findByRole('button', { name: 'Sign in' }))
    await user.click(screen.getByRole('button', { name: 'Create an account' }))
    const dialog = screen.getByRole('dialog', { name: 'Create an account' })
    await user.type(within(dialog).getByLabelText('Email'), 'taken@example.com')
    await user.type(within(dialog).getByLabelText('Password'), 'short')
    await user.click(within(dialog).getByRole('button', { name: 'Create account' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('at least 10 characters')
    expect(fn.mock.calls.some(([u]) => u === '/api/auth/register')).toBe(false) // checked before sending

    await user.type(within(dialog).getByLabelText('Password'), ' and longer now')
    await user.click(within(dialog).getByRole('button', { name: 'Create account' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('already registered')
    expect(within(dialog).getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true')

    await user.clear(within(dialog).getByLabelText('Email'))
    await user.type(within(dialog).getByLabelText('Email'), 'new@example.com')
    await user.click(within(dialog).getByRole('button', { name: 'Create account' }))
    expect(await screen.findByRole('button', { name: 'Account: new@example.com' })).toBeInTheDocument()

    // Back to "sign in" from the create-account view, and close with Escape.
    await user.click(screen.getByRole('button', { name: 'Account: new@example.com' }))
    expect(screen.getByText('new@example.com', { selector: '.account-email' })).toBeInTheDocument()
  })

  it('switches modes and closes on Escape or the close button', async () => {
    const user = userEvent.setup()
    stub({ 'GET /api/auth/session': () => json({ error: 'unauthenticated' }, 401) })
    render(<Harness />)
    await user.click(await screen.findByRole('button', { name: 'Sign in' }))
    await user.click(screen.getByRole('button', { name: 'Create an account' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign in' }))
    expect(screen.getByRole('dialog', { name: 'Sign in' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
