// Iteration 134: once published, the legal pages open for everyone, before the 18+ question and
// during a break too, and every page links to them.
import { it, expect, vi, afterEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import App from '../../src/App.jsx'
import { AgeGated, AGE_KEY } from '../../src/components/AgeGate.jsx'
import { TERMS_VERSION } from '../../shared/pages.mjs'

vi.mock('../../shared/pages.mjs', async (load) => ({ .../** @type {object} */ (await load()), LEGAL_PUBLISHED: true }))
afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, '', '/') })

it.each([[null], ['2099-01-01T00:00:00.000Z']])('a visitor who has not confirmed their age reads them (break until %s)', async (breakUntil) => {
  window.scrollTo = vi.fn()
  vi.stubGlobal('fetch', vi.fn(async (/** @type {string} */ url) => (new URL(url, 'http://localhost').pathname === '/api/auth/session'
    ? new Response(JSON.stringify({ user: null, breakUntil }), { headers: { 'content-type': 'application/json' } })
    : new Response('{"error":"not_found"}', { status: 404, headers: { 'content-type': 'application/json' } }))))
  window.history.replaceState(null, '', '/privacy')
  render(<AgeGated><App /></AgeGated>)
  expect(await screen.findByRole('heading', { name: 'Your rights' })).toBeInTheDocument()
  expect(screen.queryByText(/Draft, not legal advice/)).toBeNull()
  const foot = within(screen.getByRole('contentinfo'))
  for (const name of ['Privacy', 'Terms of use', 'Cookies and browser storage', 'Access to information']) expect(foot.getByRole('link', { name })).toBeInTheDocument()
})

/**
 * The app with an API that answers only the account routes given; returns what was sent to each.
 * @param {Record<string, (body: Record<string, unknown>) => [number, unknown]>} routes
 */
function start(routes, path = '/health') {
  window.scrollTo = vi.fn()
  localStorage.setItem(AGE_KEY, new Date().toISOString())
  /** @type {Record<string, Record<string, unknown>[]>} */
  const sent = {}
  vi.stubGlobal('fetch', vi.fn(async (/** @type {string} */ url, /** @type {RequestInit | undefined} */ init) => {
    const key = `${init?.method ?? 'GET'} ${new URL(url, 'http://localhost').pathname}`
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {}
    ;(sent[key] ??= []).push(body)
    const [status, answer] = routes[key]?.(body) ?? [404, { error: 'not_found' }]
    return new Response(status === 204 ? null : JSON.stringify(answer), { status, headers: { 'content-type': 'application/json' } })
  }))
  window.history.replaceState(null, '', path)
  render(<AgeGated><App /></AgeGated>)
  return sent
}
const ANN = { id: 'u1', email: 'ann@example.com', role: 'user', mfaEnabled: false }

it('sign-up needs the box ticked, and sends the version of the terms it links to', async () => {
  const user = userEvent.setup()
  const sent = start({ 'GET /api/auth/session': () => [200, { user: null }], 'POST /api/auth/register': () => [201, { user: ANN }] })
  await user.click(await screen.findByRole('button', { name: 'Sign in' }))
  await user.click(await screen.findByRole('button', { name: 'Create an account' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Create an account' }))
  const box = dialog.getByRole('checkbox', { name: 'I accept the terms of use.' })
  expect(box).not.toBeChecked()
  expect(dialog.getByRole('link', { name: 'terms of use' })).toHaveAttribute('href', '/terms')
  await user.type(dialog.getByLabelText('Email'), 'ann@example.com')
  await user.type(dialog.getByLabelText('Password'), 'correct horse battery')
  await user.click(dialog.getByRole('button', { name: 'Create account' }))
  expect(dialog.getByRole('alert')).toHaveTextContent('Tick the box to accept the terms of use.')
  expect(box).toHaveAttribute('aria-invalid', 'true')
  expect(sent['POST /api/auth/register']).toBeUndefined()
  await user.click(box)
  await user.click(dialog.getByRole('button', { name: 'Create account' }))
  expect(await screen.findByRole('button', { name: 'Account: ann@example.com' })).toBeInTheDocument()
  expect(sent['POST /api/auth/register']).toEqual([{ email: 'ann@example.com', password: 'correct horse battery', acceptTerms: TERMS_VERSION }])
})

it('an account that has not accepted is asked first; accepting opens the page', async () => {
  const user = userEvent.setup()
  let fail = true
  const sent = start({
    'GET /api/auth/session': () => [200, { user: { ...ANN, termsDue: 'changed' } }],
    'POST /api/auth/terms': () => (fail ? [409, { type: 'urn:betpredict:problem:terms_changed', detail: 'The terms have changed. Reload the page to read the current ones.' }] : [200, { user: ANN }]),
  })
  expect(await screen.findByRole('heading', { name: 'Our terms of use have changed' })).toBeInTheDocument()
  // Search offers only what is open until they are accepted (iteration 190).
  await user.keyboard('{Control>}k{/Control}')
  const dialog = await screen.findByRole('dialog', { name: 'Command palette' })
  expect(within(dialog).getByRole('combobox')).toHaveAccessibleDescription('Accept the terms of use to search matches and predictions.')
  expect(within(dialog).queryByRole('option', { name: /Accumulator builder/ })).toBeNull()
  expect(within(dialog).getByRole('option', { name: /Terms of use/ })).toBeInTheDocument()
  await user.keyboard('{Escape}')
  await user.click(screen.getByRole('button', { name: 'I accept the terms of use' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Reload the page')
  // The terms themselves stay readable, and the account menu is there to leave by.
  await user.click(within(screen.getByRole('main')).getByRole('link', { name: 'terms of use' }))
  expect(await screen.findByRole('heading', { name: 'What BetPredict is' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Account: ann@example.com' })).toBeInTheDocument()
  window.history.back()
  fail = false
  await user.click(await screen.findByRole('button', { name: 'I accept the terms of use' }))
  await waitFor(() => expect(screen.queryByRole('heading', { name: /terms of use/ })).toBeNull())
  expect(sent['POST /api/auth/terms']).toEqual([{ acceptTerms: TERMS_VERSION }, { acceptTerms: TERMS_VERSION }])
})

it('a break comes before the terms', async () => {
  start({ 'GET /api/auth/session': () => [200, { user: { ...ANN, termsDue: 'first', excludedUntil: '2099-01-01T00:00:00.000Z' } }] })
  expect(await screen.findByRole('heading', { name: 'You are taking a break' })).toBeInTheDocument()
  expect(screen.queryByText(/accept/i)).toBeNull()
})
it('signing out instead of accepting leaves BetPredict readable', async () => {
  const user = userEvent.setup()
  start({ 'GET /api/auth/session': () => [200, { user: { ...ANN, termsDue: 'first' } }], 'POST /api/auth/logout': () => [204, null] })
  expect(await screen.findByRole('heading', { name: 'Please accept our terms of use' })).toBeInTheDocument()
  await user.click(within(screen.getByRole('main')).getByRole('button', { name: 'Sign out' }))
  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: /terms of use/ })).toBeNull()
})
