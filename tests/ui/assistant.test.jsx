import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, within, waitFor, fireEvent } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { assistantStatus, askAssistant, toBlocks, toInline, errorText, ERROR_TEXT } from '../../src/lib/assistant.js'
import AssistantPanel, { Reply } from '../../src/components/AssistantPanel.jsx'
import { SlipContext, useSlipState } from '../../src/hooks/useSlip.js'

const json = (body, status = 200) => ({ ok: status < 400, status, headers: { get: (/** @type {string} */ h) => (/type/i.test(h) ? 'application/json' : null) }, json: async () => body })
const html = (status = 200) => ({ ok: status < 400, status, headers: { get: () => 'text/html' }, json: async () => { throw new Error('html') } })
const brokenJson = (status) => ({ ok: false, status, headers: { get: () => 'application/json' }, json: async () => { throw new Error('bad') } })
/** @param {(url: string, init: RequestInit & { headers: Record<string, string> }) => unknown} impl */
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
    // Iteration 73: the code of a problem document with only the standard members.
    stubFetch(async () => json({ type: 'urn:betpredict:problem:assistant_busy', title: 'Too Many Requests', status: 429 }, 429))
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
  it('turns Markdown table rows into bullets and drops separator rows', () => {
    expect(toBlocks('Your picks:\n| Match | Pick |\n|---|:---:|\n| Napoli v Lecce | Napoli |\n| | |')).toEqual([
      { type: 'p', lines: ['Your picks:'] },
      { type: 'ul', lines: ['Match · Pick', 'Napoli v Lecce · Napoli'] },
    ])
  })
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

// A streamed (SSE) response whose chunks are released one by one via push(); end() closes it.
function sseResponse() {
  const enc = new TextEncoder()
  let ctrl
  const body = new ReadableStream({ start(c) { ctrl = c } })
  return {
    res: { ok: true, status: 200, headers: { get: () => 'text/event-stream; charset=utf-8' }, body },
    push: (text) => ctrl.enqueue(enc.encode(text)),
    end: () => ctrl.close(),
    fail: () => ctrl.error(new Error('reset')),
  }
}

describe('streamed answers', () => {
  it('asks for a stream, reports steps as they arrive (even split across chunks), and resolves on done', async () => {
    const s = sseResponse()
    const fn = stubFetch(async () => s.res)
    const steps = []
    const p = askAssistant({ messages: [{ role: 'user', content: 'q' }], onStep: (x) => steps.push(x) })
    await waitFor(() => expect(fn).toHaveBeenCalled())
    expect(fn.mock.calls[0][1].headers.Accept).toBe('text/event-stream, application/json')
    s.push('event: step\ndata: {"tool":"find_selections","ok":true}\n\nevent: st')
    s.push('ep\ndata: {"tool":"build_accumulator","ok":false}\n\nevent: step\ndata: {oops}\n\n')
    s.push('event: done\ndata: {"reply":"Built it.","slip":{"legs":[]}}\n\n')
    await expect(p).resolves.toEqual({ reply: 'Built it.', slip: { legs: [] } })
    expect(steps).toEqual([{ tool: 'find_selections', ok: true }, { tool: 'build_accumulator', ok: false }])
  })
  it('rejects with the streamed error code, or when the stream ends or breaks without an answer', async () => {
    let s = sseResponse()
    stubFetch(async () => s.res)
    let p = askAssistant({ messages: [{ role: 'user', content: 'q' }], onStep: () => {} })
    s.push('event: error\ndata: {"error":"assistant_busy"}\n\n')
    await expect(p).rejects.toMatchObject({ code: 'assistant_busy' })
    s = sseResponse()
    p = askAssistant({ messages: [{ role: 'user', content: 'q' }], onStep: () => {} })
    s.push('event: error\ndata: \n\n')
    await expect(p).rejects.toMatchObject({ code: 'assistant_unavailable' })
    s = sseResponse()
    p = askAssistant({ messages: [{ role: 'user', content: 'q' }], onStep: () => {} })
    s.end()
    await expect(p).rejects.toMatchObject({ code: 'assistant_unavailable' })
    s = sseResponse()
    p = askAssistant({ messages: [{ role: 'user', content: 'q' }], onStep: () => {} })
    s.fail()
    await expect(p).rejects.toMatchObject({ code: 'assistant_unavailable' })
  })
  it('shows the answer as it is written, dropping text from rounds that ended in tool calls', async () => {
    const s = sseResponse()
    stubFetch(async () => s.res)
    const { container } = render(<AssistantPanel open onClose={() => {}} date="2026-12-04" />)
    await userEvent.type(screen.getByLabelText('Ask the assistant'), 'Who wins?{Enter}')
    s.push('event: delta\ndata: {"round":0,"text":"Let me check."}\n\n')
    await waitFor(() => expect(container.querySelector('.msg--streaming')).toHaveTextContent('Let me check.'))
    expect(screen.getByText('Writing the answer…')).toBeInTheDocument()
    expect(container.querySelector('.msg--streaming')).toHaveAttribute('aria-hidden', 'true')
    s.push('event: step\ndata: {"tool":"find_selections","ok":true}\n\nevent: delta\ndata: {"round":1,"text":"Per [SportsMole], "}\n\n')
    s.push('event: delta\ndata: {"round":1,"text":"Arsenal."}\n\nevent: delta\ndata: {"round":0,"text":"late"}\n\nevent: delta\ndata: {"round":2}\n\n')
    await waitFor(() => expect(container.querySelector('.msg--streaming')).toHaveTextContent('Per SportsMole, Arsenal.'))
    expect(container.querySelector('.msg--streaming')).not.toHaveTextContent('Let me check.')
    s.push('event: done\ndata: {"reply":"Per [SportsMole], Arsenal."}\n\n')
    await waitFor(() => expect(container.querySelector('.msg--streaming')).toBeNull())
    expect(within(screen.getByRole('log')).getByText('SportsMole')).toBeInTheDocument()
  })

  it('the panel lists each step while the assistant works, then shows the answer', async () => {
    const s = sseResponse()
    stubFetch(async () => s.res)
    render(<AssistantPanel open onClose={() => {}} date="2026-12-04" />)
    await userEvent.type(screen.getByLabelText('Ask the assistant'), 'Build me a double{Enter}')
    expect(await screen.findByText('Checking the matches…')).toBeInTheDocument()
    s.push('event: step\ndata: {"tool":"find_selections","ok":true}\n\n')
    const steps = await screen.findByRole('list', { name: 'Steps so far' })
    expect(screen.getByText('Working on it…')).toBeInTheDocument()
    s.push('event: step\ndata: {"tool":"replace_selection","ok":false}\n\nevent: step\ndata: {"tool":"mystery","ok":true}\n\n')
    await waitFor(() => expect(within(steps).getAllByRole('listitem')).toHaveLength(3))
    expect(within(steps).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '✓ Searching selections for the day', '✕ Replacing a selection (not possible)', '✓ Working',
    ])
    s.push('event: done\ndata: {"reply":"Here is your double."}\n\n')
    expect(await screen.findByText('Here is your double.')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Steps so far' })).toBeNull()
  })
  it('AI-STREAM-02 an error mid-stream shows Try again and leaves the slip as it was', async () => {
    window.localStorage.clear()
    /** @type {ReturnType<typeof useSlipState>} */
    let api = /** @type {ReturnType<typeof useSlipState>} */ ({})
    function WithSlip() {
      api = useSlipState()
      return <SlipContext.Provider value={api}><AssistantPanel open onClose={() => {}} date="2026-12-04" /></SlipContext.Provider>
    }
    let s = sseResponse()
    stubFetch(async () => s.res)
    render(<WithSlip />)
    const before = JSON.stringify(api.slip)
    await userEvent.type(screen.getByLabelText('Ask the assistant'), 'Build a 3-selection acca{Enter}')
    s.push('event: step\ndata: {"tool":"build_accumulator","ok":true}\n\nevent: delta\ndata: {"round":1,"text":"Here is"}\n\n')
    await screen.findByRole('list', { name: 'Steps so far' })
    s.push('event: error\ndata: {"error":"assistant_unavailable"}\n\n')
    expect(await screen.findByRole('alert')).toHaveTextContent(errorText('assistant_unavailable'))
    expect(JSON.stringify(api.slip)).toBe(before) // the tool ran on the server, but no done: nothing applied
    expect(screen.queryByText('Here is')).toBeNull() // the partial text is dropped
    s = sseResponse()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    s.push('event: done\ndata: {"reply":"Built it this time."}\n\n')
    expect(await screen.findByText('Built it this time.')).toBeInTheDocument()
  })
})

describe('stream fallbacks (AI-STREAM-03)', () => {
  it('a browser that cannot read streams asks for JSON and gets the reply', async () => {
    const fn = stubFetch(async () => json({ reply: 'Plain JSON.' }))
    vi.stubGlobal('ReadableStream', undefined)
    const steps = []
    expect(await askAssistant({ messages: [{ role: 'user', content: 'q' }], onStep: (x) => steps.push(x) })).toEqual({ reply: 'Plain JSON.' })
    expect(fn.mock.calls[0][1].headers.Accept).toBe('application/json')
    expect(steps).toEqual([])
  })
  it('an event stream without a readable body is read whole', async () => {
    const text = 'event: step\ndata: {"tool":"get_fixtures","ok":true}\n\nevent: done\ndata: {"reply":"Read whole."}\n\n'
    stubFetch(async () => ({ ok: true, status: 200, headers: { get: () => 'text/event-stream' }, body: null, text: async () => text }))
    const steps = []
    expect(await askAssistant({ messages: [{ role: 'user', content: 'q' }], onStep: (x) => steps.push(x) })).toEqual({ reply: 'Read whole.' })
    expect(steps).toEqual([{ tool: 'get_fixtures', ok: true }])
    stubFetch(async () => ({ ok: true, status: 200, headers: { get: () => 'text/event-stream' }, body: null, text: async () => { throw new TypeError('network') } }))
    await expect(askAssistant({ messages: [{ role: 'user', content: 'q' }], onStep: () => {} })).rejects.toMatchObject({ code: 'assistant_unavailable' })
    const abort = new DOMException('aborted', 'AbortError')
    stubFetch(async () => ({ ok: true, status: 200, headers: { get: () => 'text/event-stream' }, body: null, text: async () => { throw abort } }))
    await expect(askAssistant({ messages: [{ role: 'user', content: 'q' }], onStep: () => {} })).rejects.toBe(abort)
  })
})

describe('AssistantPanel', () => {
  const focus = { id: 'ars-che', home: 'Arsenal', away: 'Chelsea' }
  const renderPanel = (props = {}) => {
    const onClose = vi.fn()
    const onClearFocus = vi.fn()
    const utils = render(<AssistantPanel open onClose={onClose} onClearFocus={onClearFocus} date="2026-12-04" {...props} />)
    return { onClose, onClearFocus, ...utils }
  }
  const input = () => screen.getByLabelText('Ask the assistant')

  it('with the free allowance used up, says so before a question and does not take one (2026-12-14)', () => {
    renderPanel({ quotaUntil: '2026-12-15T00:00:00.000Z' })
    expect(screen.getByRole('status')).toHaveTextContent("The assistant has used today's free allowance of questions.")
    expect(input()).toBeDisabled()
    expect(input()).toHaveAttribute('placeholder', 'Available again after midnight UTC')
    expect(screen.getByRole('button', { name: 'Send question' })).toBeDisabled()
  })

  it('renders nothing while closed', () => {
    const { container } = render(<AssistantPanel open={false} onClose={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the disclaimer, focus and suggestions, and closes on Escape', async () => {
    const { onClose, onClearFocus } = renderPanel({ focus })
    expect(screen.getByText(/cannot guarantee any result/)).toHaveTextContent('Do not type personal details: questions go to an outside AI service, which may keep them.')
    expect(screen.getByText(/cannot guarantee any result/)).toHaveTextContent("AI answers drawn from BetPredict's data. It can be wrong") // AS-1: no model ID
    expect(screen.getByText(/cannot guarantee any result/)).toHaveTextContent('18+') // UI-RG-02
    expect(screen.getByRole('link', { name: 'Responsible gambling' })).toHaveAttribute('href', '/responsible-gambling')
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
    /** @type {(v: unknown) => void} */
    let answer = () => {}
    const fn = stubFetch(() => new Promise((r) => { answer = r }))
    renderPanel()
    await userEvent.type(input(), 'Who wins?{Enter}')
    expect(await screen.findByText('Checking the matches…')).toBeInTheDocument()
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
    await screen.findByText('Checking the matches…')
    await userEvent.click(screen.getByRole('button', { name: 'New conversation' }))
    await waitFor(() => expect(screen.queryByText('Checking the matches…')).toBeNull())
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText(/Ask about today's fixtures/)).toBeInTheDocument()
    expect(fn.mock.calls.map(([u]) => u)).toEqual(['/api/assistant', '/api/assistant/stop'])
  })

  it('closing the panel ends the answer, tells the server, and offers the question again (iteration 93)', async () => {
    const fn = stubFetch((_u, { signal }) => new Promise((_r, reject) => signal?.addEventListener('abort', () => reject(signal.reason))))
    const { rerender } = render(<AssistantPanel open onClose={() => {}} />)
    await userEvent.type(input(), 'Question{Enter}')
    await screen.findByText('Checking the matches…')
    expect(fn).toHaveBeenCalledTimes(1)
    rerender(<AssistantPanel open={false} onClose={() => {}} />)
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(2))
    const [asked, stopped] = fn.mock.calls
    expect(stopped[0]).toBe('/api/assistant/stop')
    expect(stopped[1]).toMatchObject({ method: 'POST', keepalive: true })
    expect(JSON.parse(String(stopped[1].body))).toEqual({ askId: JSON.parse(String(asked[1].body)).askId })
    expect(asked[1].signal.aborted).toBe(true)
    rerender(<AssistantPanel open onClose={() => {}} />)
    expect(await screen.findByRole('alert')).toHaveTextContent(ERROR_TEXT.assistant_stopped)
    expect(screen.getByText('Question')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('an answer that arrived sends no stop, also when the panel is closed later', async () => {
    const fn = stubFetch(async () => new Response(JSON.stringify({ reply: 'Here.' }), { headers: { 'Content-Type': 'application/json' } }))
    const { rerender } = render(<AssistantPanel open onClose={() => {}} />)
    await userEvent.type(input(), 'Question{Enter}')
    await screen.findByText('Here.')
    rerender(<AssistantPanel open={false} onClose={() => {}} />)
    await new Promise((r) => setTimeout(r, 20))
    expect(fn).toHaveBeenCalledTimes(1)
  })
})
