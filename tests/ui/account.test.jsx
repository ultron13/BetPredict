// B2 UI: sign in, create an account, the account menu and sign out (fetch is stubbed).
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import AccountMenu from '../../src/components/AccountMenu.jsx'
import { AuthContext, useAuthState } from '../../src/hooks/useAuth.js'
import { fetchMe, login, logout, AuthError } from '../../src/lib/auth.js'

// The state before publishing, whatever shared/pages.mjs says; legal-published.test.jsx has the other.
vi.mock('../../shared/pages.mjs', async (load) => ({ .../** @type {object} */ (await load()), LEGAL_PUBLISHED: false }))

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
    expect(await fetchMe()).toEqual({ available: true, user: USER, breakUntil: null })
    stub({ 'GET /api/auth/session': () => json({ user: null, breakUntil: '2027-01-01T00:00:00.000Z' }) })
    expect(await fetchMe()).toEqual({ available: true, user: null, breakUntil: '2027-01-01T00:00:00.000Z' })
    stub({ 'GET /api/auth/session': () => json({ error: 'unauthenticated' }, 401) })
    expect(await fetchMe()).toEqual({ available: true, user: null })
    stub({ 'GET /api/auth/session': () => new Response('<html>', { status: 200, headers: { 'Content-Type': 'text/html' } }) })
    expect(await fetchMe()).toEqual({ available: false }) // a static host answering with index.html
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
    expect(await fetchMe()).toEqual({ available: false, unreachable: true })
    for (const status of [500, 503, 429]) {
      stub({ 'GET /api/auth/session': () => json({ error: 'service_unavailable' }, status) })
      expect([status, await fetchMe()]).toEqual([status, { available: false, unreachable: true }])
    }
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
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
    const dialog = await screen.findByRole('dialog', { name: 'Sign in' })
    expect(within(dialog).getByLabelText('Email')).toHaveFocus() // focus moves into the dialog
    // A <header> in a dialog is a second page banner (live axe 2026-12-14); the page keeps one.
    expect(within(dialog).queryByRole('banner')).toBeNull()
    await user.type(within(dialog).getByLabelText('Email'), 'ann@example.com')
    await user.type(within(dialog).getByLabelText('Password'), 'wrong password!')
    // AC-1: shown on request, kept as typed, and hidden again once the form is sent.
    await user.click(within(dialog).getByRole('button', { name: 'Show password' }))
    expect(within(dialog).getByLabelText('Password')).toHaveAttribute('type', 'text')
    expect(within(dialog).getByLabelText('Password')).toHaveValue('wrong password!')
    expect(within(dialog).getByRole('button', { name: 'Hide password' })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Sign in' }))
    expect(within(dialog).getByLabelText('Password')).toHaveAttribute('type', 'password')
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
    await user.click(await screen.findByRole('button', { name: 'Create an account' }))
    const dialog = await screen.findByRole('dialog', { name: 'Create an account' })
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
    await user.click(await screen.findByRole('button', { name: 'Create an account' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign in' }))
    expect(screen.getByRole('dialog', { name: 'Sign in' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await user.click(await screen.findByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('B-21 / B-22 account settings', () => {
  const signedIn = (routes) => stub({ 'GET /api/auth/session': () => json({ user: USER }), ...routes })
  const open = async (user) => {
    render(<Harness />)
    await user.click(await screen.findByRole('button', { name: 'Account: ann@example.com' }))
    await user.click(screen.getByRole('button', { name: 'Account settings' }))
    return screen.findByRole('dialog', { name: 'Account settings' })
  }

  it('B-21-3 changes the password: field errors from the server, then a confirmation', async () => {
    const user = userEvent.setup()
    const fn = signedIn({
      'POST /api/auth/password': (b) => (b.currentPassword === 'correct horse battery'
        ? json({ user: USER })
        : json({ error: 'invalid_credentials', field: 'currentPassword', message: 'That password is not correct.' }, 401)),
    })
    const dialog = await open(user)
    expect(within(dialog).getByLabelText('Current password')).toHaveFocus()
    await user.type(within(dialog).getByLabelText('Current password'), 'wrong guess here')
    await user.type(within(dialog).getByLabelText('New password'), 'short')
    await user.click(within(dialog).getByRole('button', { name: 'Change password' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('at least 10 characters') // checked before sending
    expect(fn.mock.calls.filter(([u]) => u === '/api/auth/password')).toHaveLength(0)

    await user.type(within(dialog).getByLabelText('New password'), ' but longer now')
    await user.click(within(dialog).getByRole('button', { name: 'Change password' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('That password is not correct.')
    expect(within(dialog).getByLabelText('Current password')).toHaveAttribute('aria-invalid', 'true')

    await user.clear(within(dialog).getByLabelText('Current password'))
    await user.type(within(dialog).getByLabelText('Current password'), 'correct horse battery')
    await user.click(within(dialog).getByRole('button', { name: 'Change password' }))
    expect(await within(dialog).findByRole('status')).toHaveTextContent('Password changed. Other devices have been signed out.')
    const sent = fn.mock.calls.filter(([u]) => u === '/api/auth/password').at(-1)[1]
    expect(sent.headers['X-Requested-With']).toBe('BetPredict')
    expect(JSON.parse(sent.body)).toEqual({ currentPassword: 'correct horse battery', newPassword: 'short but longer now' })
    expect(within(dialog).getByLabelText('Current password')).toHaveValue('') // fields cleared
  })

  it('changes the email address: the server\'s error on its field, then the new address everywhere', async () => {
    const user = userEvent.setup()
    const fn = signedIn({
      'POST /api/auth/email': (b) => (b.email === 'bob@example.com'
        ? json({ error: 'email_taken', field: 'email', message: 'That email is already registered to another account.' }, 409)
        : json({ user: { ...USER, email: b.email } })),
    })
    const dialog = await open(user)
    const form = within(within(dialog).getByRole('form', { name: 'Change email address' }))
    const go = form.getByRole('button', { name: 'Change email address' })
    expect(form.queryByLabelText('Code to change email')).toBeNull()
    await user.type(form.getByLabelText('New email address'), 'bob@example.com')
    expect(go).toBeDisabled()
    await user.type(form.getByLabelText('Password to change email'), 'correct horse battery')
    await user.click(go)
    expect(await form.findByRole('alert')).toHaveTextContent('already registered to another account')
    expect(form.getByLabelText('New email address')).toHaveAttribute('aria-invalid', 'true')
    await user.clear(form.getByLabelText('New email address'))
    await user.type(form.getByLabelText('New email address'), 'new@example.com')
    await user.click(go)
    expect(await form.findByRole('status')).toHaveTextContent('From now on, sign in with new@example.com.')
    expect(within(dialog).getByText('Signed in as new@example.com.')).toBeInTheDocument()
    expect(form.getByLabelText('Password to change email')).toHaveValue('')
    expect(JSON.parse(fn.mock.calls.filter(([u]) => u === '/api/auth/email').at(-1)[1].body)).toEqual({ email: 'new@example.com', password: 'correct horse battery' })
  })

  it('asks for a code to change the email address with two-step sign-in on', async () => {
    const user = userEvent.setup()
    const fn = stub({ 'GET /api/auth/session': () => json({ user: { ...USER, mfaEnabled: true } }), 'POST /api/auth/email': () => json({ error: 'invalid_code', field: 'code', message: 'That code is not valid.' }, 400) })
    const form = within(within(await open(user)).getByRole('form', { name: 'Change email address' }))
    await user.type(form.getByLabelText('New email address'), 'new@example.com')
    await user.type(form.getByLabelText('Password to change email'), 'correct horse battery')
    expect(form.getByRole('button', { name: 'Change email address' })).toBeDisabled()
    await user.type(form.getByLabelText('Code to change email'), '123456')
    await user.click(form.getByRole('button', { name: 'Change email address' }))
    expect(await form.findByRole('alert')).toHaveTextContent('That code is not valid.')
    expect(form.getByLabelText('Code to change email')).toHaveValue('')
    expect(JSON.parse(fn.mock.calls.filter(([u]) => u === '/api/auth/email').at(-1)[1].body).code).toBe('123456')
  })

  it('B-22-3 deletes the account only after the box is ticked and the password given; then signed out', async () => {
    const user = userEvent.setup()
    const fn = signedIn({
      'DELETE /api/auth/me': (b) => (b.password === 'correct horse battery' ? new Response(null, { status: 204 }) : json({ error: 'invalid_credentials', field: 'password', message: 'That password is not correct.' }, 401)),
    })
    const dialog = await open(user)
    const del = within(dialog).getByRole('button', { name: 'Delete my account' })
    expect(del).toBeDisabled()
    await user.type(within(dialog).getByLabelText('Password to confirm'), 'correct horse battery')
    expect(del).toBeDisabled()
    await user.click(within(dialog).getByRole('checkbox', { name: /cannot be undone/ }))
    expect(del).toBeEnabled()
    await user.click(del)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(fn.mock.calls.some(([u, o]) => u === '/api/auth/me' && o.method === 'DELETE')).toBe(true)
  })

  it('downloads my data with the password; a wrong one saves nothing', async () => {
    const user = userEvent.setup()
    const saved = []
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b) => { saved.push(b); return 'blob:x' }, revokeObjectURL: () => {} }))
    const clicked = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { saved.push(this.download) })
    signedIn({ 'POST /api/auth/export': (b) => (b.password === 'correct horse battery' ? json({ account: USER, conversations: [] }) : json({ type: 'https://betpredict/problems/invalid_credentials', detail: 'That password is not correct.' }, 401)) })
    const form = within(within(await open(user)).getByRole('form', { name: 'Download my data' }))
    const go = form.getByRole('button', { name: 'Download my data' })
    expect(go).toBeDisabled()
    await user.type(form.getByLabelText('Password to download'), 'wrong')
    await user.click(go)
    expect(await form.findByRole('alert')).toBeInTheDocument()
    expect(saved).toEqual([])
    await user.clear(form.getByLabelText('Password to download'))
    await user.type(form.getByLabelText('Password to download'), 'correct horse battery')
    await user.click(go)
    expect(await form.findByRole('status')).toHaveTextContent('Your data has been downloaded.')
    expect(form.queryByRole('alert')).toBeNull()
    expect(saved[0].type).toBe('application/json')
    expect(saved[1]).toMatch(/^betpredict-my-data-\d{4}-\d\d-\d\d\.json$/)
    expect(form.getByLabelText('Password to download')).toHaveValue('')
    clicked.mockRestore()
  })

  it('B-22-4 shows why the last administrator cannot delete their account', async () => {
    const user = userEvent.setup()
    signedIn({ 'DELETE /api/auth/me': () => json({ error: 'last_admin', message: 'You are the only administrator. Make someone else an administrator first.' }, 409) })
    const dialog = await open(user)
    await user.type(within(dialog).getByLabelText('Password to confirm'), 'correct horse battery')
    await user.click(within(dialog).getByRole('checkbox', { name: /cannot be undone/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Delete my account' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('only administrator')
    expect(screen.getByRole('dialog', { name: 'Account settings' })).toBeInTheDocument()
  })
})
