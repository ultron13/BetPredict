// The signed-in user's stored assistant conversations, inside the assistant panel (B7):
// open one (its messages and the accumulator it ended with), rename or delete it.
import { useEffect, useRef, useState } from 'react'
import { Pencil, Trash2, Check, X } from 'lucide-react'
import { IconButton } from './ui.jsx'
import { besideItem, useFocusAfter } from '../hooks/useFocusAfter.js'
import { remoteConversations } from '../lib/conversations.js'
import { fmtDateTime } from '../lib/format.js'
import './conversation-history.css'

/**
 * @typedef {{ id: string, title: string, messageCount?: number, updatedAt?: string | null }} ConvSummary
 * @typedef {{ list: () => Promise<unknown>, rename: (id: string, title: string) => Promise<unknown>, remove: (id: string) => Promise<unknown> }} ConvClient
 * @typedef {{ status: 'loading' | 'ready' | 'error', items: ConvSummary[], error: string | null }} HistoryState
 */

/** @param {unknown} e */
const errText = (e) => (e instanceof Error ? e.message : String(e))

/**
 * @param {{ activeId?: string | null, onOpen: (id: string) => void, onDeleted?: (id: string) => void, conversations?: ConvClient }} props
 */
export default function ConversationHistory({ activeId, onOpen, onDeleted, conversations = remoteConversations }) {
  const [state, setState] = useState(/** @type {HistoryState} */ ({ status: 'loading', items: [], error: null }))
  const [editing, setEditing] = useState(/** @type {{ id: string, title: string } | null} */ (null))
  const [busy, setBusy] = useState(false)
  const focusAfter = useFocusAfter()
  const noneRef = useRef(/** @type {HTMLParagraphElement | null} */ (null))
  const renaming = useRef(/** @type {HTMLLIElement | null} */ (null))
  /** The form gives way to the item's buttons again: back on Rename. */
  const closeRename = () => { focusAfter(() => renaming.current?.querySelector('[data-rename]')); setEditing(null) }

  useEffect(() => {
    let live = true
    conversations.list().then(
      (items) => { if (live) setState({ status: 'ready', items: /** @type {ConvSummary[]} */ (items), error: null }) },
      (e) => { if (live) setState({ status: 'error', items: [], error: errText(e) }) },
    )
    return () => { live = false }
  }, [conversations])

  const act = async (/** @type {() => Promise<void>} */ fn) => {
    setBusy(true)
    try {
      await fn()
      setState((s) => ({ ...s, error: null }))
    } catch (e) {
      setState((s) => ({ ...s, error: errText(e) }))
    } finally {
      setBusy(false)
    }
  }
  const rename = (/** @type {import('react').FormEvent<HTMLFormElement>} */ e) => {
    e.preventDefault()
    if (!editing) return
    const { id, title } = editing
    if (!title.trim()) return
    act(async () => {
      const c = /** @type {{ title: string }} */ (await conversations.rename(id, title))
      setState((s) => ({ ...s, items: s.items.map((x) => (x.id === id ? { ...x, title: c.title } : x)) }))
      closeRename()
    })
  }
  const remove = (/** @type {ConvSummary} */ c, /** @type {HTMLElement} */ button) => act(async () => {
    const beside = besideItem(button, () => noneRef.current)
    try {
      await conversations.remove(c.id)
    } catch (e) {
      focusAfter(() => button) // it was off while busy, which dropped the focus
      throw e
    }
    focusAfter(beside)
    setState((s) => ({ ...s, items: s.items.filter((x) => x.id !== c.id) }))
    onDeleted?.(c.id)
  })

  if (state.status === 'loading') return <p className="history-note" role="status">Loading your conversations…</p>
  if (state.status === 'error') return <p className="history-note" role="alert">Your conversations could not be loaded: {state.error}</p>
  if (!state.items.length) return <p ref={noneRef} className="history-note">No saved conversations yet. Conversations are saved to your account as you ask questions.</p>

  return (
    <div className="history">
      {state.error && <p role="alert" className="history-error">{state.error}</p>}
      <ul className="history-list" aria-label="Your conversations">
        {state.items.map((c) => (
          <li key={c.id} className={c.id === activeId ? 'is-active' : ''}>
            {editing?.id === c.id ? (
              <form className="history-rename" onSubmit={rename}>
                <label className="sr-only" htmlFor={`rename-${c.id}`}>New title for {c.title}</label>
                <input id={`rename-${c.id}`} value={editing?.title ?? ''} maxLength={80} autoFocus onChange={(e) => setEditing({ id: c.id, title: e.target.value })} />
                <IconButton icon={Check} label="Save title" type="submit" disabled={busy || !editing?.title.trim()} />
                <IconButton icon={X} label="Cancel renaming" onClick={closeRename} />
              </form>
            ) : (
              <>
                <button type="button" className="history-open" onClick={() => onOpen(c.id)} aria-current={c.id === activeId ? 'true' : undefined}>
                  <span className="history-title">{c.title}</span>
                  <span className="history-meta">{c.messageCount} message{c.messageCount === 1 ? '' : 's'} · {fmtDateTime(c.updatedAt)}</span>
                </button>
                <IconButton icon={Pencil} label={`Rename ${c.title}`} disabled={busy} data-rename onClick={(e) => { renaming.current = e.currentTarget.closest('li'); setEditing({ id: c.id, title: c.title }) }} />
                <IconButton icon={Trash2} label={`Delete ${c.title}`} disabled={busy} onClick={(e) => remove(c, e.currentTarget)} />
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
