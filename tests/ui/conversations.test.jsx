// B7 UI: stored assistant conversations (TEST.md AI-CONV-01, AI-CONV-02).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, renderHook, screen, waitFor, within, act } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { useAssistant, activeConversationKey } from '../../src/hooks/useAssistant.js'
import ConversationHistory from '../../src/components/ConversationHistory.jsx'
import AssistantPanel from '../../src/components/AssistantPanel.jsx'
import { AuthContext } from '../../src/hooks/useAuth.js'
import { remoteConversations } from '../../src/lib/conversations.js'
import { ApiError } from '../../src/lib/http.js'
import { authState } from './contexts.js'

const ANN = { id: 'u-ann', email: 'ann@example.com', role: 'user' }
const BOB = { id: 'u-bob', email: 'bob@example.com', role: 'user' }
const json = (body, status = 200) => new Response(body == null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const SLIP = { legs: [{ key: 'k', matchId: 'm', home: 'A', away: 'B', market: 'Match Result', pick: 'A to win', odds: 2, prob: 0.5 }], stake: 10, currency: 'R' }

/** fetch stub: POST /api/assistant answers in turn from `answers`; records bodies. */
function stubAssistant(answers) {
  const bodies = []
  vi.stubGlobal('fetch', vi.fn(async (url, opts = {}) => {
    if (url === '/api/assistant') {
      bodies.push(JSON.parse(opts.body))
      const a = answers.shift()
      return a instanceof Response ? a : json(a)
    }
    return json({ error: 'not_found' }, 404)
  }))
  return bodies
}
function fakeConversations(store = {}) {
  return {
    list: vi.fn(async () => Object.values(store).map((c) => ({ id: c.id, title: c.title, messageCount: c.messages.length, updatedAt: '2026-12-05T10:00:00.000Z' }))),
    get: vi.fn(async (id) => { if (!store[id]) throw new ApiError(404, 'gone', 'not_found'); return store[id] }),
    rename: vi.fn(async (id, title) => ({ ...store[id], title: title.trim() })),
    remove: vi.fn(async (id) => { delete store[id]; return null }),
  }
}
const stored = (id, title = 'Earlier chat', slip = SLIP) => ({ id, title, slip, messages: [{ role: 'user', content: 'Build one', at: 't' }, { role: 'assistant', content: 'Built.', at: 't' }] })

beforeEach(() => { window.localStorage.clear() })
afterEach(() => vi.unstubAllGlobals())

describe('useAssistant with an account', () => {
  it('AI-CONV-01 sends the conversation id after the first answer and remembers it; a reload shows the messages, not the slip', async () => {
    const bodies = stubAssistant([{ reply: 'First.', conversationId: 'c1' }, { reply: 'Second.', conversationId: 'c1' }])
    const onSlip = vi.fn()
    const conversations = fakeConversations({ c1: { ...stored('c1'), messages: [{ role: 'user', content: 'Q1' }, { role: 'assistant', content: 'First.' }, { role: 'user', content: 'Q2' }, { role: 'assistant', content: 'Second.' }] } })
    const { result, unmount } = renderHook(() => useAssistant({ user: ANN, onSlip, conversations }))
    await act(async () => { result.current.send('Q1') })
    await waitFor(() => expect(result.current.conversationId).toBe('c1'))
    expect(bodies[0].conversationId).toBeUndefined()
    await act(async () => { result.current.send('Q2') })
    await waitFor(() => expect(result.current.messages).toHaveLength(4))
    expect(bodies[1].conversationId).toBe('c1')
    expect(window.localStorage.getItem(activeConversationKey('u-ann'))).toBe('c1')
    unmount()

    const again = renderHook(() => useAssistant({ user: ANN, onSlip, conversations }))
    await waitFor(() => expect(again.result.current.messages.map((m) => m.content)).toEqual(['Q1', 'First.', 'Q2', 'Second.']))
    expect(again.result.current.conversationId).toBe('c1')
    expect(onSlip).not.toHaveBeenCalled() // the builder keeps its own slip after a reload
  })

  it('opening from the history restores the slip; New conversation forgets the open one', async () => {
    stubAssistant([])
    const onSlip = vi.fn()
    const conversations = fakeConversations({ c2: stored('c2') })
    const { result } = renderHook(() => useAssistant({ user: ANN, onSlip, conversations }))
    let ok
    await act(async () => { ok = await result.current.open('c2') })
    expect(ok).toBe(true)
    expect(result.current.messages.map((m) => m.content)).toEqual(['Build one', 'Built.'])
    expect(onSlip).toHaveBeenCalledWith(SLIP)
    act(() => { result.current.reset() })
    expect(result.current.messages).toEqual([])
    expect(result.current.conversationId).toBeNull()
    expect(window.localStorage.getItem(activeConversationKey('u-ann'))).toBeNull()
  })

  it('a deleted conversation is forgotten; a history failure is reported; signed out nothing is opened', async () => {
    stubAssistant([])
    window.localStorage.setItem(activeConversationKey('u-ann'), 'gone')
    const conversations = fakeConversations()
    const { result } = renderHook(() => useAssistant({ user: ANN, conversations }))
    await waitFor(() => expect(conversations.get).toHaveBeenCalledWith('gone'))
    await waitFor(() => expect(window.localStorage.getItem(activeConversationKey('u-ann'))).toBeNull())
    expect(result.current.messages).toEqual([])

    conversations.get.mockRejectedValueOnce(new ApiError(0, 'Could not reach the server.'))
    await act(async () => { await result.current.open('x') })
    expect(result.current.error).toBe('history_unavailable')

    const out = renderHook(() => useAssistant({ conversations }))
    let ok
    await act(async () => { ok = await out.result.current.open('c') })
    expect(ok).toBe(false)
  })

  it('a conversation deleted elsewhere: the error clears the id so Try again starts a new one', async () => {
    const bodies = stubAssistant([{ reply: 'One.', conversationId: 'c1' }, json({ error: 'conversation_not_found' }, 404), { reply: 'Fresh.', conversationId: 'c9' }])
    const { result } = renderHook(() => useAssistant({ user: ANN, conversations: fakeConversations() }))
    await act(async () => { result.current.send('Q1') })
    await waitFor(() => expect(result.current.conversationId).toBe('c1'))
    await act(async () => { result.current.send('Q2') })
    await waitFor(() => expect(result.current.error).toBe('conversation_not_found'))
    expect(result.current.conversationId).toBeNull()
    await act(async () => { result.current.retry() })
    await waitFor(() => expect(result.current.conversationId).toBe('c9'))
    expect(bodies.map((b) => b.conversationId)).toEqual([undefined, 'c1', undefined])
  })

  it('signing out or switching account clears the chat; a chat started before signing in is kept', async () => {
    stubAssistant([{ reply: 'Hi.', conversationId: null }])
    window.localStorage.setItem(activeConversationKey('u-ann'), 'c3')
    const conversations = fakeConversations({ c3: stored('c3') })
    const { result, rerender } = renderHook(({ user }) => useAssistant({ user, conversations }), { initialProps: { user: null } })
    await act(async () => { result.current.send('Signed-out question') })
    await waitFor(() => expect(result.current.messages).toHaveLength(2))
    rerender({ user: ANN })
    await new Promise((r) => setTimeout(r, 20))
    expect(result.current.messages[0].content).toBe('Signed-out question') // not replaced by c3
    rerender({ user: BOB })
    expect(result.current.messages).toEqual([])
    rerender({ user: null })
    expect(result.current.messages).toEqual([])
  })
})

describe('ConversationHistory (AI-CONV-02)', () => {
  it('lists, opens, renames and deletes', async () => {
    const user = userEvent.setup()
    const conversations = fakeConversations({ a: stored('a', 'Saturday acca'), b: stored('b', 'Leeds question') })
    const onOpen = vi.fn()
    const onDeleted = vi.fn()
    render(<ConversationHistory activeId="b" onOpen={onOpen} onDeleted={onDeleted} conversations={conversations} />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading your conversations…')
    const list = await screen.findByRole('list', { name: 'Your conversations' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)
    expect(within(list).getByRole('button', { name: /^Leeds question/ })).toHaveAttribute('aria-current', 'true')
    expect(within(list).getByRole('button', { name: /^Saturday acca/ })).toHaveTextContent('2 messages')

    await user.click(within(list).getByRole('button', { name: /^Saturday acca/ }))
    expect(onOpen).toHaveBeenCalledWith('a')

    await user.click(screen.getByRole('button', { name: 'Rename Saturday acca' }))
    const input = screen.getByLabelText('New title for Saturday acca')
    expect(input).toHaveFocus()
    await user.clear(input)
    expect(screen.getByRole('button', { name: 'Save title' })).toBeDisabled()
    await user.type(input, 'Sunday acca{Enter}')
    expect(conversations.rename).toHaveBeenCalledWith('a', 'Sunday acca')
    expect(await screen.findByRole('button', { name: /^Sunday acca/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Rename Sunday acca' }))
    await user.click(screen.getByRole('button', { name: 'Cancel renaming' }))
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.getByRole('button', { name: 'Rename Sunday acca' })).toHaveFocus()

    conversations.remove.mockRejectedValueOnce(new ApiError(0, 'Could not reach the server.'))
    await user.click(screen.getByRole('button', { name: 'Delete Leeds question' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server.')
    expect(screen.getByRole('button', { name: 'Delete Leeds question' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Delete Leeds question' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Leeds question/ })).toBeNull())
    expect(onDeleted).toHaveBeenCalledWith('b')
    expect(screen.queryByRole('alert')).toBeNull()
    // Iteration 163: on to the item beside it, then to the line that says there are none.
    await waitFor(() => expect(screen.getByRole('listitem')).toHaveFocus())
    await user.click(screen.getByRole('button', { name: 'Delete Sunday acca' }))
    await waitFor(() => expect(screen.getByText(/No saved conversations yet/)).toHaveFocus())
  })
  it('empty and failed lists', async () => {
    const { unmount } = render(<ConversationHistory conversations={fakeConversations()} onOpen={vi.fn()} />)
    expect(await screen.findByText(/No saved conversations yet/)).toBeInTheDocument()
    unmount()
    const failing = { ...fakeConversations(), list: vi.fn(async () => { throw new ApiError(500, 'The server answered 500.') }) }
    render(<ConversationHistory conversations={failing} onOpen={vi.fn()} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Your conversations could not be loaded: The server answered 500.')
  })
})

describe('in the assistant panel', () => {
  const withAuth = (user, ui) => <AuthContext.Provider value={authState({ status: 'ready', user })}>{ui}</AuthContext.Provider>

  it('signed out there is no history; signed in, opening one shows its messages and deleting the open one starts afresh', async () => {
    const user = userEvent.setup()
    const store = { c1: stored('c1', 'Saturday acca') }
    vi.stubGlobal('fetch', vi.fn(async (url, opts = {}) => {
      if (url === '/api/conversations') return json(Object.values(store).map((c) => ({ id: c.id, title: c.title, messageCount: 2, updatedAt: '2026-12-05T10:00:00.000Z' })))
      if (url === '/api/conversations/c1' && (opts.method ?? 'GET') === 'GET') return json(store.c1)
      if (url === '/api/conversations/c1' && opts.method === 'DELETE') { delete store.c1; return new Response(null, { status: 204 }) }
      return json({ error: 'not_found' }, 404)
    }))
    const { rerender } = render(withAuth(null, <AssistantPanel open onClose={vi.fn()} />))
    expect(screen.queryByRole('button', { name: 'Conversation history' })).toBeNull()
    rerender(withAuth(ANN, <AssistantPanel open onClose={vi.fn()} />))
    expect(screen.getByText(/Conversations are saved to your account/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Conversation history' }))
    await user.click(await screen.findByRole('button', { name: /^Saturday acca/ }))
    expect(await screen.findByText('Built.')).toBeInTheDocument()
    expect(screen.getByRole('log')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Conversation history' }))
    expect(screen.getByRole('button', { name: 'Back to the conversation' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(await screen.findByRole('button', { name: 'Delete Saturday acca' }))
    await screen.findByText(/No saved conversations yet/)
    await user.click(screen.getByRole('button', { name: 'Back to the conversation' }))
    expect(screen.queryByText('Built.')).toBeNull()
  })
})

describe('conversations client', () => {
  it('calls the API with the CSRF header on changes', async () => {
    const fn = vi.fn(async (/** @type {string} */ _u, /** @type {RequestInit & { headers: Record<string, string> }} */ _o) => json({ id: 'a', title: 'T' }))
    vi.stubGlobal('fetch', fn)
    await remoteConversations.list()
    await remoteConversations.get('a/b')
    await remoteConversations.rename('a', 'T')
    fn.mockResolvedValueOnce(new Response(null, { status: 204 }))
    expect(await remoteConversations.remove('a')).toBeNull()
    expect(fn.mock.calls.map(([u, o]) => `${o.method} ${u}`)).toEqual(['GET /api/conversations', 'GET /api/conversations/a%2Fb', 'PATCH /api/conversations/a', 'DELETE /api/conversations/a'])
    expect(fn.mock.calls[2][1].headers['X-Requested-With']).toBe('BetPredict')
    expect(JSON.parse(String(fn.mock.calls[2][1].body))).toEqual({ title: 'T' })
    fn.mockResolvedValueOnce(json({ error: 'not_found' }, 404))
    await expect(remoteConversations.get('x')).rejects.toMatchObject({ status: 404, code: 'not_found' })
  })
})
