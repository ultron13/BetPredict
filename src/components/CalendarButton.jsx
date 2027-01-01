// "Add to calendar" (iteration 197): saves the kick-offs still to come as a file the reader's own calendar opens.
import { useState } from 'react'
import { CalendarPlus } from 'lucide-react'
import { ICON } from './ui.jsx'
import { icsText, kickOffs } from '../lib/calendar.js'
import { downloadText } from '../lib/csv.js'

/**
 * Nothing when no match has an exact start still to come.
 * @param {{ matches: Parameters<typeof kickOffs>[0], ghost?: boolean }} props `ghost`: no border, as the buttons beside it
 */
export default function CalendarButton({ matches, ghost }) {
  const [msg, setMsg] = useState('')
  const [openedAt] = useState(() => Date.now())
  if (!kickOffs(matches, openedAt).list.length) return null
  const save = () => {
    const { list, untimed } = kickOffs(matches) // a match may have started since
    if (!list.length) { setMsg('Every match has started.'); return }
    downloadText(`kick-offs-${list[0].kickoffUtc.slice(0, 10)}.ics`, icsText(list), 'text/calendar;charset=utf-8')
    setMsg(`Saved ${list.length} kick-off${list.length === 1 ? '' : 's'}: open the file to add ${list.length === 1 ? 'it' : 'them'}.`
      + (untimed ? ` ${untimed} ${untimed === 1 ? 'match has' : 'matches have'} no exact time yet and ${untimed === 1 ? 'is' : 'are'} not in it.` : ''))
  }
  return (
    <>
      <button type="button" className={`btn ${ghost ? 'btn--ghost' : ''}`} onClick={save}><CalendarPlus {...ICON} size={14} /> Add to calendar</button>
      <span className="muted" role="status">{msg}</span>
    </>
  )
}
