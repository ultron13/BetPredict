// Iteration 134: the draft legal pages, and who can see them.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import App from '../../src/App.jsx'
import { Privacy, Terms, Cookies, Paia } from '../../src/pages/Legal.jsx'
import { BROWSER_ITEMS, DETAILS, SERVER_RECORDS, RECIPIENTS } from '../../shared/legal.mjs'

// The state before publishing, whatever shared/pages.mjs says; legal-published.test.jsx has the other.
vi.mock('../../shared/pages.mjs', async (load) => ({ .../** @type {object} */ (await load()), LEGAL_PUBLISHED: false }))

const user = (/** @type {string} */ role) => ({ id: 'u1', email: `${role}@example.com`, role, mfaEnabled: false, createdAt: '2026-12-01T00:00:00Z' })
/** @param {string | null} role @param {string} path */
function open(role, path) {
  vi.stubGlobal('fetch', vi.fn(async (/** @type {string} */ url) => {
    const p = new URL(url, 'http://localhost').pathname
    if (p === '/api/auth/session') return new Response(JSON.stringify({ user: role ? user(role) : null }), { headers: { 'content-type': 'application/json' } })
    return new Response('{"error":"not_found"}', { status: 404, headers: { 'content-type': 'application/json' } })
  }))
  window.history.replaceState(null, '', path)
  render(<App />)
}
beforeEach(() => { window.scrollTo = vi.fn() })
afterEach(() => { vi.unstubAllGlobals(); window.localStorage.clear(); window.history.replaceState(null, '', '/') })

describe('who sees a draft', () => {
  it.each([[null], ['user']])('role %s: the page does not exist, and nothing links to it', async (role) => {
    open(role, '/privacy')
    if (role) await screen.findByRole('button', { name: /^Account:/ })
    expect(await screen.findByText("This page doesn't exist")).toBeInTheDocument()
    expect(document.title).toBe('Not found · BetPredict')
    expect(document.querySelector('a[href="/privacy"], a[href="/terms"], a[href="/cookies"], a[href="/paia"]')).toBeNull()
  })
  it('an administrator reads it, marked as a draft, and follows its links', async () => {
    open('admin', '/privacy')
    expect(await screen.findByText(/Draft, not legal advice/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Privacy' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('link', { name: 'Cookies and browser storage' }))
    expect(await screen.findByRole('table', { name: 'Browser storage' })).toBeInTheDocument()
  })
})

describe('the text', () => {
  it('shows every missing detail as a marked gap on one of the pages', () => {
    const { container } = render(<><Privacy /><Terms /><Paia /></>)
    const gaps = [...container.querySelectorAll('mark')].map((m) => m.textContent)
    for (const d of Object.values(DETAILS).filter((x) => !x.value)) expect(gaps).toContain(`[${d.who === 'lawyer' ? 'Lawyer' : 'Owner'} to add: ${d.ask}]`)
  })
  it('shows a detail once it is given', () => {
    const was = DETAILS.operator.value
    DETAILS.operator.value = 'Example (Pty) Ltd'
    try {
      render(<Terms />)
      expect(screen.getByText(/BetPredict is run by Example \(Pty\) Ltd/)).toBeInTheDocument()
    } finally { DETAILS.operator.value = was }
  })
  it('the PAIA manual names each part the Regulator asks for, and the same records and companies as Privacy', () => {
    render(<Paia />)
    for (const name of ['Who to contact', "The Regulator's guide to PAIA", 'What you can see without asking', 'Records available under other laws', 'What records we hold', 'Personal information', 'How to ask for a record', 'If you disagree with our answer', 'Getting this manual']) expect(screen.getByRole('heading', { name })).toBeInTheDocument()
    const kept = within(screen.getByRole('table', { name: 'Information kept on our servers' }))
    for (const r of SERVER_RECORDS) expect(kept.getByText(r.what)).toBeInTheDocument()
    const who = within(screen.getByRole('table', { name: 'Companies that handle information for us' }))
    for (const r of RECIPIENTS) expect(who.getByText(r.who)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Form 2' })).toHaveAttribute('href', 'https://inforegulator.org.za/paia-forms/')
  })
  it('lists each cookie and storage key', () => {
    render(<Cookies />)
    for (const i of BROWSER_ITEMS) expect(within(screen.getByRole('table', { name: i.kind === 'cookie' ? 'Cookies' : 'Browser storage' })).getByText(i.name)).toBeInTheDocument()
  })
})
