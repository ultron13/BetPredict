import { useCallback, useEffect, useRef, useState } from 'react'
import { askAssistant } from '../lib/assistant.js'
import { remoteConversations } from '../lib/conversations.js'

const CLIENT_TIMEOUT_MS = 60_000

/** localStorage: the conversation a signed-in user had open, restored after a reload. */
export const activeConversationKey = (/** @type {string} */ userId) => `betpredict.conversation.${userId}`
/** @param {string} userId @param {string | null} id */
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
 * A message in the panel: the user's question or the assistant's answer.
 * @typedef {{ role: string, content: string, truncated?: unknown, slip?: unknown }} ChatMessage
 * The stored conversation `conversations.get` returns (server/conversations.mjs).
 * @typedef {{ id: string, messages: Array<{ role: string, content: string }>, slip?: unknown }} StoredConversation
 * @typedef {{ date?: string, focusId?: string }} AskOptions
 */
/** @param {unknown} e @returns {{ code?: string, name?: string, status?: number }} */
const errorFields = (e) => (e && typeof e === 'object' ? /** @type {{ code?: string, name?: string, status?: number }} */ (e) : {})

/**
 * @param {{
 *   getSlip?: () => unknown,
 *   onSlip?: (slip: unknown) => void,
 *   onActions?: (actions: unknown[]) => void,
 *   user?: { id: string } | null,
 *   conversations?: typeof remoteConversations,
 * }} [opts]
 */
export function useAssistant({ getSlip, onSlip, onActions, user = null, conversations = remoteConversations } = {}) {
  const [messages, setMessages] = useState(/** @type {ChatMessage[]} */ ([]))
  const [conversationId, setConversationId] = useState(/** @type {string | null} */ (null))
  const [loading, setLoading] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(/** @type {string | null | undefined} */ (null))
  const [steps, setSteps] = useState(/** @type {Record<string, unknown>[]} */ ([]))
  // The answer as it streams in: text of the latest model round only.
  const [draft, setDraft] = useState({ round: -1, text: '' })
  const inflight = useRef(/** @type {AbortController | null} */ (null))
  const slipIO = useRef({ getSlip, onSlip, onActions })
  useEffect(() => { slipIO.current = { getSlip, onSlip, onActions } }, [getSlip, onSlip, onActions])
  const userId = user?.id ?? null
  const convRef = useRef(/** @type {{ userId: string | null, id: string | null }} */ ({ userId, id: null }))
  useEffect(() => { convRef.current = { userId, id: conversationId } }, [userId, conversationId])

  useEffect(() => () => inflight.current?.abort(), [])

  // Ask with an explicit history whose last entry is the user's question.
  const run = useCallback(async (/** @type {ChatMessage[]} */ history, /** @type {AskOptions} */ { date, focusId } = {}) => {
    if (inflight.current) return
    setMessages(history)
    setError(null)
    setSteps([])
    setDraft({ round: -1, text: '' })
    setPending(true)
    const ctrl = new AbortController()
    inflight.current = ctrl
    const timer = setTimeout(() => ctrl.abort(), CLIENT_TIMEOUT_MS)
    /** @type {Record<string, unknown>[]} */
    const ran = []
    try {
      const { userId: who, id: convId } = convRef.current
      const out = await askAssistant({
        messages: history, date, focusId, slip: slipIO.current.getSlip?.(), signal: ctrl.signal,
        conversationId: who ? convId ?? undefined : undefined,
        onStep: (step) => { ran.push(step); if (inflight.current === ctrl) setSteps((s) => [...s, step]) },
        onDelta: ({ round, text }) => {
          if (inflight.current !== ctrl) return
          setDraft((d) => (round === d.round ? { round, text: d.text + text } : round > d.round ? { round, text } : d))
        },
      })
      if (who && typeof out.conversationId === 'string') {
        setConversationId(out.conversationId)
        remember(who, out.conversationId)
      }
      if (out.slip) slipIO.current.onSlip?.(out.slip)
      if (out.actions?.length) slipIO.current.onActions?.(out.actions)
      setMessages([...history, { role: 'assistant', content: out.reply, truncated: out.truncated, slip: out.slip ?? null }])
    } catch (err) {
      // What it did before it ended still counts (it may have saved an accumulator).
      if (ran.length) slipIO.current.onActions?.(ran)
      if (ctrl.signal.reason === 'reset') return
      const e = errorFields(err)
      // The stored conversation is gone (deleted elsewhere) or the session ended: the
      // retry starts a new conversation instead of failing again.
      if (e.code === 'conversation_not_found' || e.code === 'unauthenticated') {
        setConversationId(null)
        if (convRef.current.userId) remember(convRef.current.userId, null)
        convRef.current = { ...convRef.current, id: null }
      }
      setError(ctrl.signal.reason === 'closed' ? 'assistant_stopped' : e.name === 'AbortError' ? 'assistant_timeout' : e.code)
    } finally {
      clearTimeout(timer)
      if (inflight.current === ctrl) inflight.current = null
      setPending(false)
    }
  }, [])

  const send = useCallback((/** @type {string} */ text, /** @type {AskOptions} */ opts = {}) => {
    const question = text.trim()
    if (!question) return
    run([...messages, { role: 'user', content: question }], opts)
  }, [messages, run])

  /** Ask the unanswered last question again. */
  const retry = useCallback((/** @type {AskOptions} */ opts = {}) => {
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
  /** The panel was closed: end the answer being written; the question stays, to ask again. */
  const stop = useCallback(() => inflight.current?.abort('closed'), [])
  /** Start a new conversation (the stored ones stay in the history). */
  const reset = useCallback(() => {
    clear()
    if (convRef.current.userId) remember(convRef.current.userId, null)
  }, [clear])

  /** Show a stored conversation; `restoreSlip` also brings back the slip it ended with. */
  const open = useCallback(async (/** @type {string} */ id, /** @type {{ restoreSlip?: boolean }} */ { restoreSlip = true } = {}) => {
    const who = convRef.current.userId
    if (!who) return false
    clear()
    setLoading(true)
    try {
      const c = /** @type {StoredConversation} */ (await conversations.get(id))
      if (convRef.current.userId !== who) return false
      setMessages(c.messages.map(({ role, content }) => ({ role, content })))
      setConversationId(c.id)
      remember(who, c.id)
      if (restoreSlip && c.slip) slipIO.current.onSlip?.(c.slip)
      return true
    } catch (e) {
      if (errorFields(e).status === 404) remember(who, null)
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
    /** @type {string | null} */
    let id = null
    try { id = window.localStorage.getItem(activeConversationKey(userId)) } catch { /* nothing to restore */ }
    // A chat already started (before signing in) is not replaced.
    if (!id || messagesRef.current.length) return undefined
    let live = true
    conversations.get(id).then((/** @type {StoredConversation} */ c) => {
      if (!live || messagesRef.current.length) return
      setMessages(c.messages.map(({ role, content }) => ({ role, content })))
      setConversationId(c.id)
    }, (e) => { if (live && errorFields(e).status === 404) remember(userId, null) })
    return () => { live = false }
  }, [userId, conversations])

  return { messages, pending, error, steps, draft: draft.text, send, retry, stop, reset, open, loading, conversationId }
}
