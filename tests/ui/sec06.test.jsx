// SEC-06 (TEST.md; I-08 in PROMPT_IMPROVE.md): saved-accumulator names and chat text that
// contain markup are shown as the characters typed, never turned into elements. React escapes
// text and the app sets no raw HTML (no dangerouslySetInnerHTML or innerHTML in src/); these
// tests pin that down on every place such text appears.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import AssistantPanel, { Reply } from '../../src/components/AssistantPanel.jsx'
import ConversationHistory from '../../src/components/ConversationHistory.jsx'
import Builder from '../../src/pages/Builder.jsx'
import Tracker from '../../src/pages/Tracker.jsx'
import { SlateContext } from '../../src/components/predictions.jsx'
import { SlipContext, useSlipState, SAVED_KEY } from '../../src/hooks/useSlip.js'
import { slate, match, tip } from '../fixtures.mjs'
import { slateCtx } from './contexts.js'

// Markup an attacker might type: a script, an image whose error handler runs code, a link.
const SCRIPT = '<script>window.__sec06 = "script"</script>'
const IMG = '<img src=x onerror="window.__sec06 = \'img\'">'
const LINK = '<a href="javascript:window.__sec06=1">click</a>'
const NAME = `${SCRIPT}Acca`
const D = '2026-12-04'

const json = (body, status = 200) => ({ ok: status < 400, status, headers: { get: (/** @type {string} */ h) => (/type/i.test(h) ? 'application/json' : null) }, json: async () => body })
/** Nothing the payload could create is in `root`, and no handler ran. */
function inert(root) {
  expect(root.querySelector('script')).toBeNull()
  expect(root.querySelector('img')).toBeNull()
  expect(root.querySelector('a[href^="javascript:"]')).toBeNull()
  expect(root.querySelector('[onerror]')).toBeNull()
  expect(Reflect.get(window, '__sec06')).toBeUndefined()
}

function testSlate() {
  return slate(D, [{ key: 'football', name: 'Football', matches: [
    match({ id: 'w', home: 'Arsenal', away: 'Chelsea', result: { status: 'won', score: '2-0' }, tips: [tip('model', 'Match Result', 'Arsenal to win', { prob: 0.6 })] }),
    match({ id: 'p', home: 'Derby', away: 'Stoke', tips: [tip('model', 'Match Result', 'Derby to win', { prob: 0.6 })] }),
  ] }])
}
const leg = (matchId, home, away) => ({ date: D, sport: 'football', matchId, home, away, market: 'Match Result', pick: `${home} to win`, odds: 2, oddsKind: 'model-fair', prob: 0.6 })
const savedSlip = (id, name) => ({ id, name, legs: [leg('w', 'Arsenal', 'Chelsea'), leg('p', 'Derby', 'Stoke')], stake: 10, currency: 'R', savedAt: `${D}T08:00:00Z`, placedAt: `${D}T09:00:00Z` })

function Providers({ s, children }) {
  const value = useSlipState()
  return (
    <SlateContext.Provider value={slateCtx({ sources: s.sources, generatedAt: s.generatedAt, slateDate: s.slateDate })}>
      <SlipContext.Provider value={value}>{children}</SlipContext.Provider>
    </SlateContext.Provider>
  )
}

beforeEach(() => {
  window.localStorage.clear()
  Reflect.deleteProperty(window, '__sec06')
  vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).startsWith('/api/accumulators/history') ? json([]) : json({ error: 'not_found' }, 404))))
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('SEC-06 chat text with markup renders as text', () => {
  it('a question and an answer containing <script>, <img onerror> and a javascript: link show the characters typed', async () => {
    const reply = `Here: ${SCRIPT} and ${IMG} and **bold ${LINK}**`
    vi.stubGlobal('ReadableStream', undefined) // the JSON path; the stream path ends in the same renderer
    const f = vi.fn(async (/** @type {string} */ _url, /** @type {RequestInit} */ _init) => json({ reply }))
    vi.stubGlobal('fetch', f)
    const { container } = render(<AssistantPanel open onClose={() => {}} date={D} />)
    const question = `What about ${SCRIPT}${IMG}?`
    await userEvent.type(screen.getByLabelText('Ask the assistant'), question.replace(/[{[]/g, (c) => c + c))
    await userEvent.click(screen.getByRole('button', { name: 'Send question' }))
    const log = await screen.findByText((_, el) => el?.tagName === 'P' && el.textContent === question)
    expect(log).toBeInTheDocument()
    await waitFor(() => expect(container.textContent).toContain('window.__sec06 = "script"'))
    expect(container.textContent).toContain(`and ${IMG} and`)
    expect(container.querySelector('strong')).toHaveTextContent(`bold ${LINK}`)
    inert(container)
    // what was sent is the text as typed, not escaped or stripped
    expect(JSON.parse(String(f.mock.calls[0][1]?.body)).messages.at(-1).content).toBe(question)
  })

  it('the reply renderer keeps markup as text in lists, citations and line breaks', () => {
    const { container } = render(<Reply text={`- ${SCRIPT}\n- [${IMG}]\n\n${LINK}\nnext`} />)
    expect(container.querySelectorAll('li')).toHaveLength(2)
    expect(container.textContent).toContain(SCRIPT)
    expect(container.textContent).toContain(LINK)
    inert(container)
  })

  it('a conversation title with markup is text in the history list', async () => {
    const conversations = {
      list: vi.fn(async () => [{ id: 'x', title: `${SCRIPT}${IMG}`, messageCount: 2, updatedAt: `${D}T10:00:00.000Z` }]),
      get: vi.fn(), rename: vi.fn(), remove: vi.fn(),
    }
    const { container } = render(<ConversationHistory conversations={conversations} onOpen={vi.fn()} />)
    expect(await screen.findByText(`${SCRIPT}${IMG}`)).toBeInTheDocument()
    inert(container)
  })
})

describe('SEC-06 saved-accumulator names with markup render as text', () => {
  it('in the builder: the name field, the saved list and the compare table', async () => {
    const s = testSlate()
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([savedSlip('a', NAME), savedSlip('b', `${IMG}Two`)]))
    const { container } = render(<Providers s={s}><Builder slate={s} go={() => {}} /></Providers>)
    expect(await screen.findByRole('cell', { name: NAME })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: `Open ${NAME}` })).toBeInTheDocument()
    inert(container)
    // open it: the name field holds the text as typed
    await userEvent.click(screen.getByRole('button', { name: `Open ${NAME}` }))
    expect(await screen.findByDisplayValue(NAME)).toBeInTheDocument()
    expect(screen.getByText(`editing “${NAME}”`, { exact: false })).toBeInTheDocument()
    inert(container)
    // compare both: the column headings are text
    await userEvent.click(screen.getByRole('checkbox', { name: `Compare ${NAME}` }))
    await userEvent.click(screen.getByRole('checkbox', { name: `Compare ${IMG}Two` }))
    await userEvent.click(screen.getByRole('button', { name: /^Compare \(\d\)$/ }))
    expect(await screen.findAllByRole('columnheader', { name: `${IMG}Two` })).toHaveLength(2)
    inert(container)
  })

  it('in the bet tracker', async () => {
    const s = testSlate()
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([savedSlip('a', NAME)]))
    const { container } = render(<Providers s={s}><Tracker slate={s} go={vi.fn()} /></Providers>)
    await waitFor(() => expect(within(container).getAllByText(NAME, { exact: false }).length).toBeGreaterThan(0))
    inert(container)
  })
})
