// Command palette (Ctrl/⌘ K): jump to any page, run an app action, or find a team
// on the current slate. Keyboard-first: ↑/↓ to move, Enter to run, Escape to close.
// ARIA combobox + listbox pattern; focus returns to where it was on close.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, CornerDownLeft, Users } from 'lucide-react'
import { ICON } from './ui.jsx'
import { useFocusTrap } from '../hooks/useFocusTrap.js'

const MAX_TEAMS = 8

const norm = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()

/**
 * Build the list for a query. Pages and actions match on label and keywords;
 * teams (only when typing ≥ 2 characters) match from the start of a word in the team name.
 */
export function paletteItems(commands, matches, query) {
  const q = norm(query).trim()
  const hit = (c) => !q || norm(`${c.label} ${c.keywords ?? ''}`).includes(q)
  const items = commands.filter(hit)
  if (q.length >= 2) {
    const seen = new Set()
    for (const m of matches) {
      for (const team of [m.home, m.away]) {
        const key = norm(team)
        // Match from the start of a word, so "ars" finds Arsenal, not "Stars" or "Bears".
        const wordStart = key.startsWith(q) || key.split(/[^a-z0-9]+/).some((w) => w.startsWith(q))
        if (seen.has(key) || !wordStart) continue
        seen.add(key)
        items.push({ id: `team:${key}`, group: 'Teams', label: team, hint: `${m.home} v ${m.away}`, Icon: Users, team })
        if (seen.size >= MAX_TEAMS) break
      }
      if (seen.size >= MAX_TEAMS) break
    }
  }
  return items
}

export function CommandPalette({ open, ...props }) {
  return open ? <PaletteDialog {...props} /> : null
}

function PaletteDialog({ onClose, commands, matches = [], onTeam }) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const dialogRef = useRef(null)
  const listRef = useRef(null)
  const items = useMemo(() => paletteItems(commands, matches, query), [commands, matches, query])

  // Focus starts in the search box, Tab stays in the dialog, and focus returns on close.
  // Escape is handled by the search box itself.
  useFocusTrap(dialogRef, true)

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [active])

  const run = (item) => {
    if (!item) return
    onClose()
    if (item.team) onTeam(item.team)
    else item.run()
  }
  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (items.length ? (i + 1) % items.length : 0)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (items.length ? (i - 1 + items.length) % items.length : 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); run(items[active]) }
    else if (e.key === 'Escape') { e.preventDefault(); onClose() }
  }

  return (
    <div className="palette-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette" ref={dialogRef}>
        <div className="palette-search">
          <Search {...ICON} aria-hidden="true" />
          <input
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={items[active] ? `palette-${items[active].id}` : undefined}
            aria-autocomplete="list"
            aria-label="Search pages, actions and teams"
            placeholder="Search pages, actions and teams…"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0) }}
            onKeyDown={onKeyDown}
          />
          <kbd>Esc</kbd>
        </div>
        <ul id="palette-list" ref={listRef} role="listbox" aria-label="Results" className="palette-list">
          {items.map((item, i) => {
            const header = item.group !== items[i - 1]?.group ? item.group : null
            const Icon = item.Icon
            return (
              <li key={item.id} role="presentation">
                {header && <div className="palette-group" aria-hidden="true">{header}</div>}
                <div
                  id={`palette-${item.id}`}
                  role="option"
                  aria-selected={i === active}
                  className={`palette-item ${i === active ? 'is-active' : ''}`}
                  onMouseMove={() => { if (i !== active) setActive(i) }}
                  onClick={() => run(item)}
                >
                  {Icon && <Icon {...ICON} aria-hidden="true" />}
                  <span className="palette-label">{item.label}</span>
                  {item.hint && <span className="palette-hint">{item.hint}</span>}
                  {i === active && <CornerDownLeft {...ICON} size={14} className="palette-enter" aria-hidden="true" />}
                </div>
              </li>
            )
          })}
        </ul>
        {!items.length && <p className="palette-empty" role="status">No page, action or team matches “{query}”.</p>}
        <p className="palette-foot" aria-hidden="true"><kbd>↑</kbd><kbd>↓</kbd> move <kbd>Enter</kbd> open <kbd>Esc</kbd> close</p>
      </div>
    </div>
  )
}

/** Ctrl/⌘ K anywhere toggles the palette; "/" opens it outside text fields. */
export function usePaletteShortcut(setOpen) {
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((o) => !o)
        return
      }
      const t = e.target
      const typing = t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        setOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setOpen])
}
