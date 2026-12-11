import { useCallback, useEffect, useRef, useState } from 'react'
import { askAssistant } from '../lib/assistant.js'
import { remoteConversations } from '../lib/conversations.js'

const CLIENT_TIMEOUT_MS = 60_000

/** localStorage: the conversation a signed-in user had open, restored after a reload. */
export const activeConversationKey = (userId) => `betpredict.conversation.${userId}`
const remember = (userId, id) => {
  try {
    if (id) window.localStorage.setItem(activeConversationKey(userId), id)
    else window.localStorage.removeItem(activeConversationKey(userId))
  } catch { /* not remembered; the conversation is still stored */ }
}

/**
 * Conversation state for the assistant panel. One request in flight at a time.
 * `getSlip()` supplies the user's current accumulator with each question; when the
 * assistant changes it, `onSlip(slip)` receives the new version; `onActions(actions)` gets
 * the tools it ran (e.g. to reload the saved list after it saved an accumulator).
 *
 * Signed in (`user`), the server stores each conversation: the hook keeps its id, sends it
 * with every question, remembers the open one, and after a reload shows its messages again
 * (not its slip: the builder keeps its own, possibly newer, slip). `open(id)` from the
 * history also restores the slip the conversation ended with, through `onSlip` (undoable).
 */
/**
 * @param {{
 *   getSlip?: () => any,
 *   onSlip?: (slip: any) => void,
 *   onActions?: (actions: any[]) => void,
 *   user?: { id: string } | null,
 *   conversations?: typeof remoteConversations,
 * }} [opts]
 */
export function useAssistant({ getSlip, onSlip, onActions, user = null, conversations = remoteConversations } = {}) {
  const [messages, setMessages] = useState([])
  const [conversationId, setConversationId] = useState(null)
  const [loading, setLoading] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(null)
  const [steps, setSteps] = useState([])
  // The answer as it streams in: text of the latest model round only.
  const [draft, setDraft] = useState({ round: -1, text: '' })
  const inflight = useRef(null)
  const slipIO = useRef({ getSlip, onSlip, onActions })
  useEffect(() => { slipIO.current = { getSlip, onSlip, onActions } }, [getSlip, onSlip, onActions])
  const userId = user?.id ?? null
  const convRef = useRef({ userId, id: null })
  useEffect(() => { convRef.current = { userId, id: conversationId } }, [userId, conversationId])

  useEffect(() => () => inflight.current?.abort(), [])

  // Ask with an explicit history whose last entry is the user's question.
  const run = useCallback(async (history, /** @type {{ date?: string, focusId?: string }} */ { date, focusId } = {}) => {
    if (inflight.current) return
    setMessages(history)
    setError(null)
    setSteps([])
    setDraft({ round: -1, text: '' })
    setPending(true)
    const ctrl = new AbortController()
    inflight.current = ctrl
    const timer = setTimeout(() => ctrl.abort(), CLIENT_TIMEOUT_MS)
    try {
      const { userId: who, id: convId } = convRef.current
      const out = await askAssistant({
        messages: history, date, focusId, slip: slipIO.current.getSlip?.(), signal: ctrl.signal,
        conversationId: who ? convId ?? undefined : undefined,
        onStep: (step) => { if (inflight.current === ctrl) setSteps((s) => [...s, step]) },
        onDelta: ({ round, text }) => {
          if (inflight.current !== ctrl) return
          setDraft((d) => (round === d.round ? { round, text: d.text + text } : round > d.round ? { round, text } : d))
        },
      })
      if (who && out.conversationId) {
        setConversationId(out.conversationId)
        remember(who, out.conversationId)
      }
      if (out.slip) slipIO.current.onSlip?.(out.slip)
      if (out.actions?.length) slipIO.current.onActions?.(out.actions)
      setMessages([...history, { role: 'assistant', content: out.reply, truncated: out.truncated, slip: out.slip ?? null }])
    } catch (e) {
      if (ctrl.signal.reason === 'reset') return
      // The stored conversation is gone (deleted elsewhere) or the session ended: the
      // retry starts a new conversation instead of failing again.
      if (e.code === 'conversation_not_found' || e.code === 'unauthenticated') {
        setConversationId(null)
        if (convRef.current.userId) remember(convRef.current.userId, null)
        convRef.current = { ...convRef.current, id: null }
      }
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

  const clear = useCallback(() => {
    inflight.current?.abort('reset')
    inflight.current = null
    setMessages([])
    setError(null)
    setSteps([])
    setDraft({ round: -1, text: '' })
    setPending(false)
    setConversationId(null)
  }, [])
  /** Start a new conversation (the stored ones stay in the history). */
  const reset = useCallback(() => {
    clear()
    if (convRef.current.userId) remember(convRef.current.userId, null)
  }, [clear])

  /** Show a stored conversation; `restoreSlip` also brings back the slip it ended with. */
  const open = useCallback(async (id, { restoreSlip = true } = {}) => {
    const who = convRef.current.userId
    if (!who) return false
    clear()
    setLoading(true)
    try {
      const c = await conversations.get(id)
      if (convRef.current.userId !== who) return false
      setMessages(c.messages.map(({ role, content }) => ({ role, content })))
      setConversationId(c.id)
      remember(who, c.id)
      if (restoreSlip && c.slip) slipIO.current.onSlip?.(c.slip)
      return true
    } catch (e) {
      if (e.status === 404) remember(who, null)
      else setError('history_unavailable')
      return false
    } finally {
      setLoading(false)
    }
  }, [clear, conversations])

  // Signing in brings back the conversation that was open (messages only); signing out
  // or switching account clears the panel, so one account never sees another's chat.
  const [shownFor, setShownFor] = useState(userId)
  if (shownFor !== userId) {
    setShownFor(userId)
    if (shownFor) {
      setMessages([])
      setConversationId(null)
      setError(null)
    }
  }
  const messagesRef = useRef(messages)
  useEffect(() => { messagesRef.current = messages }, [messages])
  useEffect(() => {
    if (!userId) return undefined
    let id = null
    try { id = window.localStorage.getItem(activeConversationKey(userId)) } catch { /* nothing to restore */ }
    // A chat already started (before signing in) is not replaced.
    if (!id || messagesRef.current.length) return undefined
    let live = true
    conversations.get(id).then((c) => {
      if (!live || messagesRef.current.length) return
      setMessages(c.messages.map(({ role, content }) => ({ role, content })))
      setConversationId(c.id)
    }, (e) => { if (live && e.status === 404) remember(userId, null) })
    return () => { live = false }
  }, [userId, conversations])

  return { messages, pending, error, steps, draft: draft.text, send, retry, reset, open, loading, conversationId }
}
