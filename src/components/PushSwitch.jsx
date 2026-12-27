// "Also when BetPredict is closed", under a notice that is on (iteration 151): one choice for this
// device, for whichever of the notices are on.
import { useState } from 'react'
import { useAuth } from '../hooks/useAuth.js'
import { useNotices, setPush } from '../hooks/useNotices.js'
import { useFollowed } from '../hooks/useFollowed.js'
import { canPush, pushBlocked, pushOff, pushOn } from '../lib/push.js'
import { appleTab } from './InstallApp.jsx'

export default function PushSwitch() {
  const auth = useAuth()
  const notices = useNotices()
  const follow = useFollowed()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const user = auth?.user
  const note = (/** @type {string} */ text) => <p className="note">{text}</p>
  if (!auth?.available) return null
  if (!canPush()) return appleTab() ? note('To get these when BetPredict is closed, install the app first: open the menu and choose Install the app.') : null
  if (!user) return note('Sign in to also get these on this device when BetPredict is closed.')
  const on = notices.push === user.id

  const change = async (/** @type {boolean} */ want) => {
    setBusy(true)
    setProblem('')
    try {
      if (!want) await pushOff()
      else if (!(await pushOn(user.id, { matches: notices.matches, tickets: notices.tickets, ticketsSeen: notices.ticketsSeen, matchesSeen: notices.matchesSeen, follow }))) {
        setProblem(pushBlocked() ? 'Your browser blocks notifications from this site. Allow them in its settings, then try again.' : 'Your browser did not allow notifications, so this stays off.')
      }
    } catch {
      setPush('')
      setProblem('This could not be turned on. Please try again later.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <label className="auth-check toolbar-note">
        <input type="checkbox" style={{ accentColor: 'var(--accent)' }} checked={on} disabled={busy} aria-describedby="push-note" onChange={(e) => { change(e.target.checked) }} />
        <span>Also notify this device when BetPredict is closed</span>
      </label>
      <p className="note" id="push-note">For every notice you turned on. Match notices also keep the teams and competitions you follow with your account. None between 23:00 and 08:00, during a break, on the day a tracked bet loses or the day after, or while you are signed out. Signing in here again turns them back on.</p>
      {problem && <p className="note" role="alert">{problem}</p>}
    </>
  )
}
