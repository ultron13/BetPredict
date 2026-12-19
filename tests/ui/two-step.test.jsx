// B-31-b-2: screens for two-step sign-in (TOTP): the code step at sign-in, and setting it up and
// turning it off in account settings (fetch is stubbed; the server side is tested in mfa.test.mjs).
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import AccountMenu from '../../src/components/AccountMenu.jsx'
import { AuthContext, useAuthState } from '../../src/hooks/useAuth.js'

const json = (body, status = 200) => new Response(body == null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const USER = { id: 'u1', email: 'ann@example.com', role: 'admin', mfaEnabled: false, createdAt: '2026-12-05T10:00:00.000Z' }
const PW = 'correct horse battery'
const SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
const URI = `otpauth://totp/BetPredict:ann%40example.com?issuer=BetPredict&secret=${SECRET}`
const CODES = ['aaaaa-bbbbb', 'ccccc-ddddd', 'eeeee-fffff', 'ggggg-hhhhh', 'iiiii-jjjjj', 'kkkkk-mmmmm', 'nnnnn-ppppp', 'qqqqq-rrrrr']

function stub(routes) {
  const fn = vi.fn(async (url, opts = {}) => {
    const h = routes[`${opts.method || 'GET'} ${url}`]
    if (!h) return json({ error: 'not_found' }, 404)
    return h(opts.body ? JSON.parse(opts.body) : undefined)
  })
  vi.stubGlobal('fetch', fn)
  return fn
}
function Harness() {
  const auth = useAuthState()
  return <AuthContext.Provider value={auth}><AccountMenu /></AuthContext.Provider>
}
afterEach(() => vi.unstubAllGlobals())

describe('B-31-b-2 sign-in with a second step', () => {
  it('asks for a code after a right password, shows a wrong code, then signs in', async () => {
    const user = userEvent.setup()
    const fn = stub({
      'GET /api/auth/session': () => json({ error: 'unauthenticated' }, 401),
      'POST /api/auth/login': (b) => {
        if (b.password !== PW) return json({ error: 'invalid_credentials', message: 'Email or password is incorrect.' }, 401)
        if (!b.code) return json({ error: 'mfa_required', message: 'Enter the code from your authenticator app, or a recovery code.' }, 401)
        if (b.code !== '123456') return json({ error: 'invalid_code', message: 'That code is not valid. Codes work once and change every 30 seconds.' }, 401)
        return json({ user: { ...USER, mfaEnabled: true } })
      },
    })
    render(<Harness />)
    await user.click(await screen.findByRole('button', { name: 'Sign in' }))
    const dialog = await screen.findByRole('dialog', { name: 'Sign in' })
    await user.type(within(dialog).getByLabelText('Email'), 'ann@example.com')
    await user.type(within(dialog).getByLabelText('Password'), `${PW}{Enter}`)

    const code = await within(dialog).findByLabelText('Authentication code')
    expect(code).toHaveFocus()
    expect(code).toHaveAttribute('autocomplete', 'one-time-code')
    expect(within(dialog).queryByRole('alert')).toBeNull() // the second step is not an error
    expect(within(dialog).getByText(/authenticator app, or one of your recovery codes/)).toBeInTheDocument()

    await user.type(code, '999999{Enter}')
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('That code is not valid.')
    expect(code).toHaveAttribute('aria-invalid', 'true')

    await user.clear(code)
    await user.type(code, '123456{Enter}')
    expect(await screen.findByRole('button', { name: 'Account: ann@example.com' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
    const last = JSON.parse(fn.mock.calls.at(-1)[1].body)
    expect(last).toEqual({ email: 'ann@example.com', password: PW, code: '123456' })
  })

  it('B-43 moves focus to the code field after a mouse submit, and links the hint to it', async () => {
    const user = userEvent.setup()
    stub({
      'GET /api/auth/session': () => json({ error: 'unauthenticated' }, 401),
      'POST /api/auth/login': () => json({ error: 'mfa_required', message: 'Enter the code.' }, 401),
    })
    render(<Harness />)
    await user.click(await screen.findByRole('button', { name: 'Sign in' }))
    const dialog = await screen.findByRole('dialog', { name: 'Sign in' })
    await user.type(within(dialog).getByLabelText('Email'), 'ann@example.com')
    await user.type(within(dialog).getByLabelText('Password'), PW)
    await user.click(within(dialog).getByRole('button', { name: 'Sign in' }))
    const code = await within(dialog).findByLabelText('Authentication code')
    expect(code).toHaveFocus()
    expect(code).toHaveAttribute('type', 'text') // a new field, not the password input reused
    expect(code).toHaveValue('')
    expect(code).toHaveAccessibleDescription(/authenticator app, or one of your recovery codes/)
  })

  it('goes back to the password step from the code step', async () => {
    const user = userEvent.setup()
    stub({
      'GET /api/auth/session': () => json({ error: 'unauthenticated' }, 401),
      'POST /api/auth/login': () => json({ error: 'mfa_required', message: 'Enter the code.' }, 401),
    })
    render(<Harness />)
    await user.click(await screen.findByRole('button', { name: 'Sign in' }))
    const dialog = await screen.findByRole('dialog', { name: 'Sign in' })
    await user.type(within(dialog).getByLabelText('Email'), 'ann@example.com')
    await user.type(within(dialog).getByLabelText('Password'), `${PW}{Enter}`)
    await within(dialog).findByLabelText('Authentication code')
    await user.click(within(dialog).getByRole('button', { name: 'Use a different account' }))
    expect(within(dialog).getByLabelText('Email')).toHaveValue('ann@example.com')
    expect(within(dialog).getByLabelText('Password')).toHaveValue('')
    expect(within(dialog).queryByLabelText('Authentication code')).toBeNull()
  })
})

describe('B-31-b-2 account settings: two-step sign-in', () => {
  const open = async (user) => {
    render(<Harness />)
    await user.click(await screen.findByRole('button', { name: 'Account: ann@example.com' }))
    await user.click(screen.getByRole('button', { name: 'Account settings' }))
    const dialog = await screen.findByRole('dialog', { name: 'Account settings' })
    return within(within(dialog).getByRole('region', { name: 'Two-step sign-in' }))
  }

  it('sets it up: password, then the secret and a first code, then the recovery codes once', async () => {
    const user = userEvent.setup()
    stub({
      'GET /api/auth/session': () => json({ user: USER }),
      'POST /api/auth/mfa/setup': (b) => (b.password === PW ? json({ secret: SECRET, uri: URI }) : json({ error: 'invalid_credentials', field: 'password', message: 'That password is not correct.' }, 401)),
      'POST /api/auth/mfa/enable': (b) => (b.code === '654321' ? json({ recoveryCodes: CODES }) : json({ error: 'invalid_code', field: 'code', message: 'That code is not valid.' }, 400)),
    })
    const s = await open(user)
    expect(s.getByText('Off')).toBeInTheDocument()
    await user.type(s.getByLabelText('Password to set up'), 'wrong password!')
    await user.click(s.getByRole('button', { name: 'Set up two-step sign-in' }))
    expect(await s.findByRole('alert')).toHaveTextContent('That password is not correct.')

    await user.clear(s.getByLabelText('Password to set up'))
    await user.type(s.getByLabelText('Password to set up'), PW)
    await user.click(s.getByRole('button', { name: 'Set up two-step sign-in' }))
    // The secret, grouped in fours for typing, and a link that opens an authenticator app.
    expect(await s.findByText('JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP')).toBeInTheDocument()
    expect(s.getByRole('link', { name: 'Open in an authenticator app' })).toHaveAttribute('href', URI)

    await user.type(s.getByLabelText('Code from the app'), '000000')
    await user.click(s.getByRole('button', { name: 'Turn on' }))
    expect(await s.findByRole('alert')).toHaveTextContent('That code is not valid.')
    await user.clear(s.getByLabelText('Code from the app'))
    await user.type(s.getByLabelText('Code from the app'), '654321')
    await user.click(s.getByRole('button', { name: 'Turn on' }))

    const list = await s.findByRole('list', { name: 'Recovery codes' })
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(CODES)
    expect(list).toHaveFocus() // B-43: the codes, not <body>
    expect(s.getByRole('status')).toHaveTextContent('Two-step sign-in is on.')
    await user.click(s.getByRole('button', { name: 'I have saved these codes' }))
    expect(s.queryByRole('list', { name: 'Recovery codes' })).toBeNull() // shown once
    expect(s.getByRole('heading', { name: 'Two-step sign-in' })).toHaveFocus() // B-43
    expect(s.getByText('On')).toBeInTheDocument()
    expect(s.getByRole('button', { name: 'Turn off two-step sign-in' })).toBeInTheDocument()
  })

  it('says when the server cannot offer it', async () => {
    const user = userEvent.setup()
    stub({
      'GET /api/auth/session': () => json({ user: USER }),
      'POST /api/auth/mfa/setup': () => json({ error: 'mfa_unavailable', message: 'Two-step sign-in is not set up on this server (MFA_KEY).' }, 503),
    })
    const s = await open(user)
    await user.type(s.getByLabelText('Password to set up'), PW)
    await user.click(s.getByRole('button', { name: 'Set up two-step sign-in' }))
    expect(await s.findByRole('alert')).toHaveTextContent('not set up on this server')
  })

  it('turns it off with the password and a code', async () => {
    const user = userEvent.setup()
    const fn = stub({
      'GET /api/auth/session': () => json({ user: { ...USER, mfaEnabled: true } }),
      'POST /api/auth/mfa/disable': (b) => (b.code === '111111' ? json({ user: { ...USER, mfaEnabled: false } }) : json({ error: 'invalid_code', field: 'code', message: 'That code is not valid.' }, 400)),
    })
    const s = await open(user)
    expect(s.getByText('On')).toBeInTheDocument()
    await user.type(s.getByLabelText('Password to turn off'), PW)
    await user.type(s.getByLabelText('Code or recovery code'), '222222')
    await user.click(s.getByRole('button', { name: 'Turn off two-step sign-in' }))
    expect(await s.findByRole('alert')).toHaveTextContent('That code is not valid.')
    await user.clear(s.getByLabelText('Code or recovery code'))
    await user.type(s.getByLabelText('Code or recovery code'), '111111')
    await user.click(s.getByRole('button', { name: 'Turn off two-step sign-in' }))
    expect(await s.findByText('Off')).toBeInTheDocument()
    expect(JSON.parse(fn.mock.calls.at(-1)[1].body)).toEqual({ password: PW, code: '111111' })
    expect(s.getByRole('heading', { name: 'Two-step sign-in' })).toHaveFocus() // B-43
  })
})

describe('ADMIN_REQUIRE_MFA: turning two-step sign-in on clears the admin flag at once', () => {
  it('mfaEnable drops adminMfaRequired, so the admin page opens without a reload', async () => {
    const { renderHook, act, waitFor } = await import('@testing-library/react')
    stub({
      'GET /api/auth/session': () => json({ user: { ...USER, adminMfaRequired: true } }),
      'POST /api/auth/mfa/enable': () => json({ recoveryCodes: CODES }),
    })
    const { result } = renderHook(() => useAuthState())
    await waitFor(() => expect(result.current.user?.adminMfaRequired).toBe(true))
    await act(async () => { await result.current.mfaEnable('123456') })
    expect(result.current.user).toMatchObject({ mfaEnabled: true })
    expect(result.current.user.adminMfaRequired).toBeUndefined()
  })
})

// B-41: renewing recovery codes from account settings.
describe('B-41 new recovery codes', () => {
  const open = async (user) => {
    render(<Harness />)
    await user.click(await screen.findByRole('button', { name: 'Account: ann@example.com' }))
    await user.click(screen.getByRole('button', { name: 'Account settings' }))
    const dialog = await screen.findByRole('dialog', { name: 'Account settings' })
    return within(within(dialog).getByRole('region', { name: 'Two-step sign-in' }))
  }
  it('shows how many are left, and makes new ones with the password and a code', async () => {
    const user = userEvent.setup()
    const NEW = CODES.map((c) => c.replace(/a/g, 'z'))
    const fn = stub({
      'GET /api/auth/session': () => json({ user: { ...USER, mfaEnabled: true, mfaRecoveryLeft: 2 } }),
      'POST /api/auth/mfa/recovery': (b) => (b.code === '111111' ? json({ recoveryCodes: NEW, user: { ...USER, mfaEnabled: true, mfaRecoveryLeft: 8 } }) : json({ error: 'invalid_code', field: 'code', message: 'That code is not valid.' }, 400)),
    })
    const s = await open(user)
    expect(s.getByText(/Recovery codes left: 2 of 8\./)).toBeInTheDocument()
    await user.click(s.getByRole('button', { name: 'Get new recovery codes' }))
    expect(s.getByLabelText('Password')).toHaveFocus()
    await user.type(s.getByLabelText('Password'), PW)
    await user.type(s.getByLabelText('Code or recovery code'), '222222')
    await user.click(s.getByRole('button', { name: 'Make new recovery codes' }))
    expect(await s.findByRole('alert')).toHaveTextContent('That code is not valid.')
    await user.clear(s.getByLabelText('Code or recovery code'))
    await user.type(s.getByLabelText('Code or recovery code'), '111111')
    await user.click(s.getByRole('button', { name: 'Make new recovery codes' }))
    const list = await s.findByRole('list', { name: 'Recovery codes' })
    expect(list).toHaveFocus()
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(NEW)
    expect(s.getByRole('status')).toHaveTextContent('Your old codes no longer work.')
    expect(JSON.parse(fn.mock.calls.at(-1)[1].body)).toEqual({ password: PW, code: '111111' })
    await user.click(s.getByRole('button', { name: 'I have saved these codes' }))
    expect(s.getByText(/Recovery codes left: 8 of 8\./)).toBeInTheDocument()
  })

  it('can be cancelled, and says so when none are left', async () => {
    const user = userEvent.setup()
    stub({ 'GET /api/auth/session': () => json({ user: { ...USER, mfaEnabled: true, mfaRecoveryLeft: 0 } }) })
    const s = await open(user)
    expect(s.getByText(/You have no recovery codes left\./)).toBeInTheDocument()
    await user.click(s.getByRole('button', { name: 'Get new recovery codes' }))
    await user.click(s.getByRole('button', { name: 'Cancel' }))
    expect(s.getByLabelText('Password to turn off')).toBeInTheDocument()
    expect(s.getByRole('heading', { name: 'Two-step sign-in' })).toHaveFocus()
  })
})
