// Turns one of the notices on or off, beside what it is about.
import PushSwitch from './PushSwitch.jsx'
import { useNotices, setNotice, seeTickets } from '../hooks/useNotices.js'

const LABEL = {
  matches: 'Show a notice here in the hour before a match I follow starts',
  tickets: "Show a notice when the day's accumulators are posted",
}

/**
 * @param {{ kind: import('../hooks/useNotices.js').NoticeKind, seen?: string | null }} props
 *   `seen`: the day whose posted accumulators are on screen
 */
export default function NoticeSwitch({ kind, seen }) {
  const on = useNotices()[kind]
  return (
    <>
    <label className="auth-check toolbar-note">
      <input type="checkbox" style={{ accentColor: 'var(--accent)' }} checked={on} onChange={(e) => {
        setNotice(kind, e.target.checked)
        // From the next ones on: those on screen are not news.
        if (seen) seeTickets(seen)
      }} />
      <span>{LABEL[kind]}</span>
    </label>
    {on && <PushSwitch />}
    </>
  )
}
