// Turns one of the notices on or off, beside what it is about.
import { useNotices, setNotice, seeTickets } from '../hooks/useNotices.js'

const LABEL = {
  matches: 'Show a notice here in the hour before a match I follow starts',
  tickets: "Show a notice when the day's accumulators are posted",
}

/** @param {{ kind: import('../hooks/useNotices.js').NoticeKind, today?: string | null }} props */
export default function NoticeSwitch({ kind, today }) {
  const on = useNotices()[kind]
  return (
    <label className="auth-check toolbar-note">
      <input type="checkbox" style={{ accentColor: 'var(--accent)' }} checked={on} onChange={(e) => {
        setNotice(kind, e.target.checked)
        // From the next ones on: today's are not news to someone who asks for this now.
        if (kind === 'tickets' && today) seeTickets(today)
      }} />
      <span>{LABEL[kind]}</span>
    </label>
  )
}
