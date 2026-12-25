// Iteration 134: once published, the legal pages open for everyone, before the 18+ question and
// during a break too, and every page links to them.
import { it, expect, vi, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import App from '../../src/App.jsx'
import { AgeGated } from '../../src/components/AgeGate.jsx'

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
  for (const name of ['Privacy', 'Terms of use', 'Cookies and browser storage']) expect(foot.getByRole('link', { name })).toBeInTheDocument()
})
