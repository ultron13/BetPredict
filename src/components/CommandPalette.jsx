// Command palette (Ctrl/⌘ K): jump to any page, run an app action, or find a team
// on the current slate. Keyboard-first: ↑/↓ to move, Enter to run, Escape to close.
// ARIA combobox + listbox pattern; focus returns to where it was on close.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, CornerDownLeft, Users } from 'lucide-react'
import { ICON } from './ui.jsx'
import { useFocusTrap } from '../hooks/useFocusTrap.js'
import { fmtUntil } from './SelfExclusion.jsx'
import { teamKey } from '../../shared/identity.mjs'

const MAX_TEAMS = 8

const norm = (/** @type {unknown} */ s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()

/**
 * Build the list for a query. Pages and actions match on label and keywords;
 * teams (only when typing ≥ 2 characters) match from the start of a word in the team's name,
 * as listed or in full ("Man City" is also "manchester city").
 * @typedef {{ id: string, group: string, label: string, hint?: string | null, Icon?: import('lucide-react').LucideIcon,
 *   keywords?: string, first?: boolean, run?: () => void, team?: string }} PaletteItem
 * @param {PaletteItem[]} commands @param {Array<{ home?: string | null, away?: string | null }>} matches @param {string} query
 * @returns {PaletteItem[]}
 */
export function paletteItems(commands, matches, query) {
  const q = norm(query).trim()
  const hit = (/** @type {PaletteItem} */ c) => !q || norm(`${c.label} ${c.keywords ?? ''}`).includes(q)
  const items = commands.filter(hit)
  // Support comes before anything else that matches ("help", UX review U9).
  if (q.length > 2) items.sort((a, b) => Number(b.first ?? false) - Number(a.first ?? false))
  if (q.length >= 2) {
    const seen = new Set()
    for (const m of matches) {
      for (const team of [m.home, m.away]) {
        if (!team) continue
        const key = norm(team)
        // Match from the start of a word, so "ars" finds Arsenal, not "Stars" or "Bears"; in the
        // name as listed or the full one, so "manchester" finds Man City and "tottenham
        // hotspur" finds Tottenham (as the Predictions search does).
        const starts = (/** @type {string} */ name) => name.startsWith(q) || name.split(/[^a-z0-9]+/).some((w) => w.startsWith(q))
        const wordStart = starts(key) || starts(teamKey(team))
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

/**
 * @typedef {{ onClose: () => void, commands: Parameters<typeof paletteItems>[0], matches?: Parameters<typeof paletteItems>[1], onTeam: (team: string) => void,
 *   held?: boolean, breakUntil?: string | null }} PaletteProps `held`: a break (until `breakUntil`) or terms not yet accepted close the pages (iteration 190)
 * @param {{ open: boolean } & PaletteProps} props
 */
export function CommandPalette({ open, ...props }) {
  return open ? <PaletteDialog {...props} /> : null
}

/** @param {PaletteProps} props */
function PaletteDialog({ onClose, commands, matches = [], onTeam, held = false, breakUntil = null }) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const dialogRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const listRef = useRef(/** @type {HTMLUListElement | null} */ (null))
  const items = useMemo(() => paletteItems(commands, matches, query), [commands, matches, query])

  // Focus starts in the search box, Tab stays in the dialog, and focus returns on close.
  // Escape closes it wherever focus is.
  useFocusTrap(dialogRef, true, onClose)

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [active])

  const run = (/** @type {PaletteItem | undefined} */ item) => {
    if (!item) return
    onClose()
    if (item.team) onTeam(item.team)
    else item.run?.()
  }
  const onKeyDown = (/** @type {import('react').KeyboardEvent<HTMLInputElement>} */ e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (items.length ? (i + 1) % items.length : 0)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (items.length ? (i - 1 + items.length) % items.length : 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); run(items[active]) }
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
            aria-label={held ? 'Search open pages' : 'Search pages, actions and teams'}
            aria-describedby={held ? 'palette-note' : undefined}
            placeholder={held ? 'Search open pages…' : 'Search pages, actions and teams…'}
            value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0) }}
            onKeyDown={onKeyDown}
          />
          <kbd>Esc</kbd>
        </div>
        {held && (
          <p id="palette-note" className="palette-empty">
            {breakUntil ? <>You are taking a break until <strong>{fmtUntil(breakUntil)}</strong>. Matches and predictions cannot be searched until then.</> : 'Accept the terms of use to search matches and predictions.'}
          </p>
        )}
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
        {!items.length && <p className="palette-empty" role="status">{held ? 'No open page' : 'No page, action or team'} matches “{query}”.</p>}
        <p className="palette-foot" aria-hidden="true"><kbd>↑</kbd><kbd>↓</kbd> move <kbd>Enter</kbd> open <kbd>Esc</kbd> close</p>
      </div>
    </div>
  )
}

export { usePaletteShortcut } from '../hooks/usePaletteShortcut.js'
