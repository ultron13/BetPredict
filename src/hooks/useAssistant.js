import { useCallback, useEffect, useRef, useState } from 'react'
import { askAssistant } from '../lib/assistant.js'

const CLIENT_TIMEOUT_MS = 60_000

/**
 * Conversation state for the assistant panel. One request in flight at a time.
 * `getSlip()` supplies the user's current accumulator with each question; when the
 * assistant changes it, `onSlip(slip)` receives the new version.
 */
export function useAssistant({ getSlip, onSlip } = {}) {
  const [messages, setMessages] = useState([])
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(null)
  const inflight = useRef(null)
  const slipIO = useRef({ getSlip, onSlip })
  useEffect(() => { slipIO.current = { getSlip, onSlip } }, [getSlip, onSlip])

  useEffect(() => () => inflight.current?.abort(), [])

  // Ask with an explicit history whose last entry is the user's question.
  const run = useCallback(async (history, { date, focusId } = {}) => {
    if (inflight.current) return
    setMessages(history)
    setError(null)
    setPending(true)
    const ctrl = new AbortController()
    inflight.current = ctrl
    const timer = setTimeout(() => ctrl.abort(), CLIENT_TIMEOUT_MS)
    try {
      const out = await askAssistant({ messages: history, date, focusId, slip: slipIO.current.getSlip?.(), signal: ctrl.signal })
      if (out.slip) slipIO.current.onSlip?.(out.slip)
      setMessages([...history, { role: 'assistant', content: out.reply, truncated: out.truncated, slip: out.slip ?? null }])
    } catch (e) {
      if (ctrl.signal.reason === 'reset') return
      setError(e.name === 'AbortError' ? 'assistant_timeout' : e.code)
    } finally {
      clearTimeout(timer)
      if (inflight.current === ctrl) inflight.current = null
      setPending(false)
    }
  }, [])

  const send = useCallback((text, opts) => {
    const question = text.trim()
    if (!question) return
    run([...messages, { role: 'user', content: question }], opts)
  }, [messages, run])

  /** Ask the unanswered last question again. */
  const retry = useCallback((opts) => {
    if (messages.at(-1)?.role === 'user') run(messages, opts)
  }, [messages, run])

  const reset = useCallback(() => {
    inflight.current?.abort('reset')
    inflight.current = null
    setMessages([])
    setError(null)
    setPending(false)
  }, [])

  return { messages, pending, error, send, retry, reset }
}
