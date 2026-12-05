// The signed-in user's stored assistant conversations, inside the assistant panel (B7):
// open one (its messages and the accumulator it ended with), rename or delete it.
import { useEffect, useState } from 'react'
import { Pencil, Trash2, Check, X } from 'lucide-react'
import { IconButton } from './ui.jsx'
import { remoteConversations } from '../lib/conversations.js'
import { fmtDateTime } from '../lib/format.js'

export default function ConversationHistory({ activeId, onOpen, onDeleted, conversations = remoteConversations }) {
  const [state, setState] = useState({ status: 'loading', items: [], error: null })
  const [editing, setEditing] = useState(null) // { id, title }
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    conversations.list().then(
      (items) => { if (live) setState({ status: 'ready', items, error: null }) },
      (e) => { if (live) setState({ status: 'error', items: [], error: e.message }) },
    )
    return () => { live = false }
  }, [conversations])

  const act = async (fn) => {
    setBusy(true)
    try {
      await fn()
      setState((s) => ({ ...s, error: null }))
    } catch (e) {
      setState((s) => ({ ...s, error: e.message }))
    } finally {
      setBusy(false)
    }
  }
  const rename = (e) => {
    e.preventDefault()
    const { id, title } = editing
    if (!title.trim()) return
    act(async () => {
      const c = await conversations.rename(id, title)
      setState((s) => ({ ...s, items: s.items.map((x) => (x.id === id ? { ...x, title: c.title } : x)) }))
      setEditing(null)
    })
  }
  const remove = (c) => act(async () => {
    await conversations.remove(c.id)
    setState((s) => ({ ...s, items: s.items.filter((x) => x.id !== c.id) }))
    onDeleted?.(c.id)
  })

  if (state.status === 'loading') return <p className="history-note" role="status">Loading your conversations…</p>
  if (state.status === 'error') return <p className="history-note" role="alert">Your conversations could not be loaded: {state.error}</p>
  if (!state.items.length) return <p className="history-note">No saved conversations yet. Conversations are saved to your account as you ask questions.</p>

  return (
    <div className="history">
      {state.error && <p role="alert" className="history-error">{state.error}</p>}
      <ul className="history-list" aria-label="Your conversations">
        {state.items.map((c) => (
          <li key={c.id} className={c.id === activeId ? 'is-active' : ''}>
            {editing?.id === c.id ? (
              <form className="history-rename" onSubmit={rename}>
                <label className="sr-only" htmlFor={`rename-${c.id}`}>New title for {c.title}</label>
                <input id={`rename-${c.id}`} value={editing.title} maxLength={80} autoFocus onChange={(e) => setEditing({ id: c.id, title: e.target.value })} />
                <IconButton icon={Check} label="Save title" type="submit" disabled={busy || !editing.title.trim()} />
                <IconButton icon={X} label="Cancel renaming" onClick={() => setEditing(null)} />
              </form>
            ) : (
              <>
                <button type="button" className="history-open" onClick={() => onOpen(c.id)} aria-current={c.id === activeId ? 'true' : undefined}>
                  <span className="history-title">{c.title}</span>
                  <span className="history-meta">{c.messageCount} message{c.messageCount === 1 ? '' : 's'} · {fmtDateTime(c.updatedAt)}</span>
                </button>
                <IconButton icon={Pencil} label={`Rename ${c.title}`} disabled={busy} onClick={() => setEditing({ id: c.id, title: c.title })} />
                <IconButton icon={Trash2} label={`Delete ${c.title}`} disabled={busy} onClick={() => remove(c)} />
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
