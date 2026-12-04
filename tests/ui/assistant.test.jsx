import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, within, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { assistantStatus, askAssistant, toBlocks, toInline, errorText, ERROR_TEXT } from '../../src/lib/assistant.js'
import AssistantPanel, { Reply } from '../../src/components/AssistantPanel.jsx'

const json = (body, status = 200) => ({ ok: status < 400, status, headers: { get: () => 'application/json' }, json: async () => body })
const html = (status = 200) => ({ ok: status < 400, status, headers: { get: () => 'text/html' }, json: async () => { throw new Error('html') } })
const brokenJson = (status) => ({ ok: false, status, headers: { get: () => 'application/json' }, json: async () => { throw new Error('bad') } })
const stubFetch = (impl) => { const fn = vi.fn(impl); vi.stubGlobal('fetch', fn); return fn }
const bodyOf = (fn, i = 0) => JSON.parse(fn.mock.calls[i][1].body)

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('assistant API client', () => {
  it('reads the configuration, treating any failure as not configured', async () => {
    stubFetch(async () => json({ configured: true, model: 'm' }))
    expect(await assistantStatus()).toEqual({ configured: true, model: 'm' })
    stubFetch(async () => html())
    expect(await assistantStatus()).toEqual({ configured: false })
    stubFetch(async () => json({}, 500))
    expect(await assistantStatus()).toEqual({ configured: false })
    stubFetch(async () => ({ ok: true, headers: { get: () => null }, json: async () => ({}) }))
    expect(await assistantStatus()).toEqual({ configured: false })
    stubFetch(async () => { throw new Error('offline') })
    expect(await assistantStatus()).toEqual({ configured: false })
  })
  it('posts the question and returns the reply', async () => {
    const fn = stubFetch(async () => json({ reply: 'hi', model: 'm' }))
    expect(await askAssistant({ messages: [{ role: 'user', content: 'q' }], date: '2026-12-04', focusId: 'x' })).toEqual({ reply: 'hi', model: 'm' })
    expect(fn.mock.calls[0][0]).toBe('/api/assistant')
    expect(bodyOf(fn)).toEqual({ messages: [{ role: 'user', content: 'q' }], date: '2026-12-04', focusId: 'x' })
  })
  it('rejects with a code the UI can explain', async () => {
    const code = (p) => p.then(() => 'resolved', (e) => e.code)
    stubFetch(async () => json({ error: 'assistant_busy' }, 429))
    expect(await code(askAssistant({ messages: [] }))).toBe('assistant_busy')
    stubFetch(async () => json({ model: 'm' }))
    expect(await code(askAssistant({ messages: [] }))).toBe('assistant_unavailable')
    stubFetch(async () => brokenJson(502))
    expect(await code(askAssistant({ messages: [] }))).toBe('assistant_unavailable')
    stubFetch(async () => html(404))
    expect(await code(askAssistant({ messages: [] }))).toBe('offline')
    stubFetch(async () => { throw new TypeError('failed to fetch') })
    expect(await code(askAssistant({ messages: [] }))).toBe('offline')
    stubFetch(async () => { throw Object.assign(new Error('aborted'), { name: 'AbortError' }) })
    await expect(askAssistant({ messages: [] })).rejects.toMatchObject({ name: 'AbortError' })
  })
  it('has a message for every error and a fallback', () => {
    expect(errorText('assistant_busy')).toBe(ERROR_TEXT.assistant_busy)
    expect(errorText('who_knows')).toBe(ERROR_TEXT.assistant_unavailable)
  })
})

describe('reply formatting', () => {
  it('splits paragraphs and lists, dropping heading marks', () => {
    expect(toBlocks('## Summary\nLine two\n\n- a\n* b\n• c\n1. d\n2) e\n\nEnd')).toEqual([
      { type: 'p', lines: ['Summary', 'Line two'] },
      { type: 'ul', lines: ['a', 'b', 'c', 'd', 'e'] },
      { type: 'p', lines: ['End'] },
    ])
    expect(toBlocks('- a\nafter')).toEqual([{ type: 'ul', lines: ['a'] }, { type: 'p', lines: ['after'] }])
    expect(toBlocks('')).toEqual([])
  })
  it('surfaces citations, bold text and inference markers', () => {
    expect(toInline('[SportsMole] says **Arsenal**. Inference: close. **[The Odds API]** agrees')).toEqual([
      { t: 'cite', v: 'SportsMole' },
      { t: 'text', v: ' says ' },
      { t: 'strong', v: 'Arsenal' },
      { t: 'text', v: '. ' },
      { t: 'inference', v: 'Inference:' },
      { t: 'text', v: ' close. ' },
      { t: 'cite', v: 'The Odds API' },
      { t: 'text', v: ' agrees' },
    ])
    expect(toInline('plain')).toEqual([{ t: 'text', v: 'plain' }])
  })
  it('renders replies as text, never as HTML', () => {
    const { container } = render(<Reply text={'**Bold** [SM] <img src=x onerror=alert(1)>\nnext\n\n- Inference: maybe'} />)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('strong')).toHaveTextContent('Bold')
    expect(container.querySelector('cite.ai-cite')).toHaveTextContent('SM')
    expect(container.querySelector('br')).not.toBeNull()
    expect(container.querySelector('li em.ai-inference')).toHaveTextContent('Inference:')
  })
})

describe('AssistantPanel', () => {
  const focus = { id: 'ars-che', home: 'Arsenal', away: 'Chelsea' }
  const renderPanel = (props = {}) => {
    const onClose = vi.fn()
    const onClearFocus = vi.fn()
    const utils = render(<AssistantPanel open onClose={onClose} onClearFocus={onClearFocus} date="2026-12-04" model="test-model" {...props} />)
    return { onClose, onClearFocus, ...utils }
  }
  const input = () => screen.getByLabelText('Ask the assistant')

  it('renders nothing while closed', () => {
    const { container } = render(<AssistantPanel open={false} onClose={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the disclaimer, focus and suggestions, and closes on Escape', async () => {
    const { onClose, onClearFocus } = renderPanel({ focus })
    expect(screen.getByText(/cannot guarantee any result/)).toHaveTextContent('(test-model)')
    expect(input()).toHaveFocus()
    expect(screen.getByText('Arsenal v Chelsea')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Summarise the predictions for Arsenal v Chelsea' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send question' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Stop asking about this match' }))
    expect(onClearFocus).toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Expand panel' }))
    expect(screen.getByRole('complementary', { name: 'AI assistant' })).toHaveClass('is-tall')
    await userEvent.click(screen.getByRole('button', { name: 'Shrink panel' }))
    fireEvent.keyDown(input(), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole('button', { name: 'Close assistant' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('asks with the date and focus, shows the answer, and continues the conversation', async () => {
    const fn = stubFetch(async () => json({ reply: 'Per [SportsMole], Arsenal.', model: 'm', truncated: true }))
    renderPanel({ focus })
    await userEvent.click(screen.getByRole('button', { name: 'Where do the expert sources disagree today?' }))
    const log = screen.getByRole('log')
    expect(await within(log).findByText('SportsMole')).toBeInTheDocument()
    expect(within(log).getByText('Where do the expert sources disagree today?')).toBeInTheDocument()
    expect(within(log).getByText(/cut short/)).toBeInTheDocument()
    expect(bodyOf(fn)).toMatchObject({ date: '2026-12-04', focusId: 'ars-che', messages: [{ role: 'user', content: 'Where do the expert sources disagree today?' }] })

    await userEvent.type(input(), '  And the model?  {Enter}')
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(2))
    expect(bodyOf(fn, 1).messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user'])
    expect(bodyOf(fn, 1).messages.at(-1).content).toBe('And the model?')
    expect(input()).toHaveValue('')

    // Shift+Enter adds a line instead of sending; blank questions are ignored.
    await userEvent.type(input(), 'line{Shift>}{Enter}{/Shift}')
    expect(fn).toHaveBeenCalledTimes(2)
    await userEvent.clear(input())
    fireEvent.submit(input().closest('form'))
    expect(fn).toHaveBeenCalledTimes(2)

    await userEvent.click(screen.getByRole('button', { name: 'New conversation' }))
    expect(within(screen.getByRole('log')).queryByText('SportsMole')).toBeNull()
  })

  it('shows a pending state, explains errors and retries the same question', async () => {
    let answer
    const fn = stubFetch(() => new Promise((r) => { answer = r }))
    renderPanel()
    await userEvent.type(input(), 'Who wins?{Enter}')
    expect(await screen.findByText('Checking the slate…')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send question' })).toBeDisabled()
    answer(json({ error: 'assistant_busy' }, 429))
    expect(await screen.findByRole('alert')).toHaveTextContent(ERROR_TEXT.assistant_busy)

    fn.mockImplementationOnce(async () => json({ reply: 'Second time lucky.' }))
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Second time lucky.')).toBeInTheDocument()
    expect(bodyOf(fn, 1).messages).toEqual([{ role: 'user', content: 'Who wins?' }])
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('offers no retry when the assistant is not set up', async () => {
    stubFetch(async () => json({ error: 'assistant_not_configured' }, 503))
    renderPanel()
    await userEvent.type(input(), 'Hello{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent(ERROR_TEXT.assistant_not_configured)
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('reports a timeout when the request is aborted', async () => {
    stubFetch(async () => { throw Object.assign(new Error('aborted'), { name: 'AbortError' }) })
    renderPanel()
    await userEvent.type(input(), 'Slow?{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent(ERROR_TEXT.assistant_timeout)
  })

  it('drops the answer to a conversation that was reset mid-flight', async () => {
    const fn = stubFetch((_u, { signal }) => new Promise((_r, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))))
    renderPanel()
    await userEvent.type(input(), 'Question{Enter}')
    await screen.findByText('Checking the slate…')
    await userEvent.click(screen.getByRole('button', { name: 'New conversation' }))
    await waitFor(() => expect(screen.queryByText('Checking the slate…')).toBeNull())
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText(/Ask about today's fixtures/)).toBeInTheDocument()
    expect(fn).toHaveBeenCalledTimes(1)
  })
})
