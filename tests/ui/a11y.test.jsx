import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { computeAccessibleName } from 'dom-accessibility-api'
import { render, screen, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import App from '../../src/App.jsx'
import { computeStats, summariseSlate } from '../../scripts/lib/stats.mjs'
import { slate, match, tip } from '../fixtures.mjs'
import { visible } from './queries.js'

// ---------- data ----------
const settledWon = match({
  id: 'won', home: 'Bolton', away: 'Wigan', kickoff: '12:00',
  tips: [tip('sm', 'Match Result', 'Bolton to win'), tip('model', 'Match Result', 'Wigan to win', { odds: 2.1, oddsKind: 'model-fair', confidence: 3 })],
  result: { status: 'won', score: '2-0', tip: { source: 'sm', market: 'Match Result', pick: 'Bolton to win' }, tipResults: ['won', 'lost'], settledAt: '2026-12-04T22:00:00Z' },
})
const split = match({ id: 'split', home: 'Leeds', away: 'Hull', kickoff: '13:00', tips: [tip('sm', 'Match Result', 'Leeds to win'), tip('sk', 'Match Result', 'Hull to win'), tip('model', 'Match Result', 'Leeds to win')] })
const latest = slate('2026-12-04', [
  { key: 'football', name: 'Football', count: 3, matches: [match(), settledWon, split] },
  { key: 'basketball', name: 'Basketball', count: 1, matches: [match({ id: 'nba', home: 'Celtics', away: 'Knicks', probsSource: 'market', tips: [tip('oddsapi', 'Moneyline', 'Celtics to win', { odds: 1.5, oddsKind: 'bookmaker' })] })] },
], {
  ingest: {
    finishedAt: '2026-12-04T06:01:00Z',
    providers: {
      bettingexpert: { status: 'ok', count: 4, at: '2026-12-04T06:00:30Z' },
      sm: { status: 'error', count: 0, error: 'HTTP 503', at: '2026-12-04T06:00:10Z' },
      oddsapi: { status: 'skipped', count: 0, error: 'THE_ODDS_API_KEY not configured' },
      curated: { status: 'inactive', note: 'Curated tips apply to 2026-06-09 only' },
    },
  },
})
const older = slate('2026-12-03', [{ key: 'football', name: 'Football', count: 1, matches: [match({ id: 'old', home: 'Derby', away: 'Stoke', result: { status: 'lost', score: '0-1', tip: { source: 'model', market: 'Match Result', pick: 'Derby to win' }, settledAt: '2026-12-03T22:00:00Z' } })] }])
const SLATES = { '2026-12-04': latest, '2026-12-03': older }

const json = (body, status = 200) => ({ ok: status < 400, status, headers: { get: (/** @type {string} */ h) => (/type/i.test(h) ? 'application/json' : null) }, json: async () => body })
const html = () => ({ ok: true, status: 200, headers: { get: () => 'text/html' }, json: async () => { throw new Error('html') } })

function mockServer(mode = 'live', { stats = true } = {}) {
  // Answers like fetch would for the calls the app makes: JSON, HTML or a network error.
  const fn = vi.fn(async (/** @type {string} */ url, /** @type {RequestInit} */ _init = {}) => /** @type {Response} */ (/** @type {unknown} */ (await answer(url))))
  const answer = async (/** @type {string} */ url) => {
    const u = new URL(url, 'http://localhost')
    if (mode === 'down') throw new Error('offline')
    if (u.pathname.startsWith('/api/')) {
      if (mode !== 'live') return html()
      if (u.pathname === '/api/health') return json({ status: 'ok', redis: true })
      if (u.pathname === '/api/assistant') return json({ configured: true, model: 'test/model' }) // so the assistant can be opened
      if (u.pathname === '/api/dates') return json(Object.values(SLATES).map((s) => summariseSlate(s)))
      if (u.pathname === '/api/stats') return stats ? json(computeStats(Object.values(SLATES), new Date('2026-12-04T23:00:00Z'), { days: Number(u.searchParams.get('days')) || 31 })) : json({ error: 'x' }, 500)
      if (u.pathname === '/api/slate') {
        const d = u.searchParams.get('date') || '2026-12-04'
        return SLATES[d] ? json(SLATES[d]) : json({ error: 'not_found' }, 404)
      }
    }
    if (u.pathname === '/data/predictions.json') return json(latest)
    if (u.pathname === '/data/history/2026-12-03.json') return json(older)
    return json({ error: 'missing' }, 404)
  }
  vi.stubGlobal('fetch', fn)
  return fn
}

function renderAt(path) {
  window.history.replaceState(null, '', path)
  return render(<App />)
}

// UI-A11Y-01: every interactive control on every page has an accessible name, nothing
// uses a positive tabindex (it breaks the reading order), and every focusable SVG
// mark has a role so its label is announced.
const INTERACTIVE = 'button, a[href], input:not([type=hidden]), select, textarea, [tabindex]:not([tabindex="-1"]), [role=button], [role=link], [role=tab], [role=switch], [role=checkbox], [role=menuitem], [role=option]'

function unnamed() {
  return [...document.querySelectorAll(INTERACTIVE)]
    .filter((el) => !el.closest('[hidden], [aria-hidden="true"]'))
    .filter((el) => !computeAccessibleName(el).trim())
    .map((el) => el.outerHTML.slice(0, 140))
}

beforeEach(() => { window.scrollTo = vi.fn(); Element.prototype.scrollIntoView = vi.fn() })
afterEach(() => { vi.unstubAllGlobals(); window.localStorage.clear() })

const PAGES = ['/', '/predictions', '/sports', '/insights', '/accumulators', '/builder', '/tracker', '/results', '/analytics', '/calls', '/how-we-grade', '/numbers', '/sources', '/source-record', '/health', '/admin', '/responsible-gambling']

describe('UI-A11Y-01 accessible names on every page', () => {
  it.each(PAGES)('%s', async (path) => {
    mockServer()
    renderAt(path)
    // Wait for the slate to load (the date navigator shows the slate date), or the standalone page.
    await waitFor(() => expect(document.querySelector('.loading, [aria-busy="true"]')).toBeNull(), { timeout: 8000 })
    await waitFor(() => expect(document.querySelectorAll(INTERACTIVE).length).toBeGreaterThan(3))
    expect(unnamed()).toEqual([])
    expect([...document.querySelectorAll('[tabindex]')].filter((el) => Number(el.getAttribute('tabindex')) > 0).map((el) => el.outerHTML.slice(0, 100))).toEqual([])
    expect([...document.querySelectorAll('svg [tabindex]')].filter((el) => !el.getAttribute('role')).map((el) => el.outerHTML.slice(0, 100))).toEqual([])
  })

  it('the assistant panel, when open, names every control too', async () => {
    mockServer()
    renderAt('/')
    await waitFor(() => expect(document.querySelectorAll(INTERACTIVE).length).toBeGreaterThan(3))
    // visible(): the same check as findByRole, without its ~1 s visibility walk per poll (B-15).
    await userEvent.click(await visible().findByRole('button', { name: 'Ask the assistant' }))
    expect(await visible().findByRole('textbox', { name: 'Ask the assistant' })).toBeInTheDocument() // loaded on demand (I-09)
    expect(unnamed()).toEqual([])
  })

  it('opening the assistant asks again whether the free allowance is used up (2026-12-14)', async () => {
    const fn = mockServer()
    let calls = 0
    const base = fn.getMockImplementation()
    fn.mockImplementation(async (url, init) => (new URL(url, 'http://localhost').pathname === '/api/assistant'
      ? new Response(JSON.stringify({ configured: true, model: 'test/model', ...(calls++ ? { quotaUntil: new Date(Date.now() + 3600_000).toISOString() } : {}) }), { headers: { 'content-type': 'application/json' } })
      : base(url, init)))
    renderAt('/')
    await waitFor(() => expect(document.querySelectorAll(INTERACTIVE).length).toBeGreaterThan(3))
    // Loaded with the allowance still there; it runs out before the panel is opened.
    await userEvent.click(await visible().findByRole('button', { name: 'Ask the assistant' }))
    const box = await visible().findByRole('textbox', { name: 'Ask the assistant' })
    await waitFor(() => expect(box).toBeDisabled())
    expect(box).toHaveAttribute('placeholder', 'Available again after midnight UTC')
    expect(calls).toBe(2)
  })

  it('closing the assistant with Escape returns focus to the button that opened it (live 2026-12-14: it went to <body>)', async () => {
    mockServer()
    renderAt('/')
    await waitFor(() => expect(document.querySelectorAll(INTERACTIVE).length).toBeGreaterThan(3))
    const opener = await visible().findByRole('button', { name: 'Ask the assistant' })
    await userEvent.click(opener)
    expect(await visible().findByRole('textbox', { name: 'Ask the assistant' })).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'AI assistant' })).toBeNull())
    expect(opener).toHaveFocus()
  })
})

// UI-BTN-01: no dead controls. React keeps each element's props on its DOM node
// (`__reactProps$…`), so a button counts as live when it has an onClick (or onMouseDown /
// onKeyDown), or is a submit button in a form with onSubmit; a link when it has a real href
// or an onClick. Native controls that work without a handler (summary, label) are not checked.
const propsOf = (el) => el[Object.keys(el).find((k) => k.startsWith('__reactProps$'))] ?? {}
function deadControls() {
  const live = (el) => {
    const p = propsOf(el)
    if (p.onClick || p.onMouseDown || p.onKeyDown || p.onPointerDown) return true
    if (el.tagName === 'A') { const h = el.getAttribute('href'); return Boolean(h && h !== '#' && !h.startsWith('javascript:')) }
    if (el.type === 'submit' && el.form && propsOf(el.form).onSubmit) return true
    return false
  }
  return [...document.querySelectorAll('button, a, [role=button], [role=tab], [role=menuitem]')]
    .filter((el) => !el.closest('[hidden], [aria-hidden="true"]'))
    .filter((el) => !live(el))
    .map((el) => el.outerHTML.slice(0, 160))
}

describe('UI-BTN-01 no dead buttons or links', () => {
  it.each(PAGES)('%s', async (path) => {
    mockServer()
    renderAt(path)
    await waitFor(() => expect(document.querySelectorAll('.skeleton')).toHaveLength(0), { timeout: 8000 })
    await waitFor(() => expect(document.querySelectorAll('button').length).toBeGreaterThan(3))
    expect(deadControls()).toEqual([])
  })
  it('the open assistant, the command palette and an expanded match have none either', async () => {
    mockServer()
    renderAt('/predictions')
    await waitFor(() => expect(document.querySelectorAll('.skeleton')).toHaveLength(0), { timeout: 8000 })
    const expand = await screen.findAllByRole('button', { name: /: show (all \d+ predictions|1 prediction|match details)$/ })
    await userEvent.click(expand[0])
    // visible(): the same check as findByRole, without its ~1 s visibility walk per poll (B-15).
    await userEvent.click(await visible().findByRole('button', { name: 'Ask the assistant' }))
    expect(await visible().findByRole('textbox', { name: 'Ask the assistant' })).toBeInTheDocument() // loaded on demand (I-09)
    await userEvent.click(screen.getByRole('button', { name: /Search pages/ }))
    expect(await screen.findByRole('dialog', { name: 'Command palette' })).toBeInTheDocument() // loaded on demand
    expect(deadControls()).toEqual([])
  })
  it('the sweep itself flags a button without a handler and a link to "#"', () => {
    render(<div><button type="button">Nothing</button><a href="#">Nowhere</a><button type="button" onClick={() => {}}>Live</button><a href="/x">Somewhere</a></div>)
    expect(deadControls()).toEqual(['<button type="button">Nothing</button>', '<a href="#">Nowhere</a>'])
  })
})
