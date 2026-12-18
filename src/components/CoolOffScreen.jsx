// Shown in place of a tips page during a self-chosen cool-off (B-11). A file of its own so
// the main chunk does not carry the tracker's budget and cool-off forms.
import { PauseCircle } from 'lucide-react'
import { ICON } from './ui.jsx'
import { coolOffEnd, fmtRemaining } from '../lib/limits.js'
import { fmtDateTime } from '../lib/format.js'
import { useNow } from '../hooks/useNow.js'

/** Shown in place of a page during a cool-off. */
export default function CoolOffScreen({ until, go, now: fixedNow }) {
  const ticking = useNow()
  const now = fixedNow ?? ticking
  const end = coolOffEnd(until, now)
  return (
    <section className="cooloff-screen" aria-labelledby="cooloff-title">
      <PauseCircle {...ICON} size={32} aria-hidden="true" />
      <h2 id="cooloff-title">You are taking a break</h2>
      <p>Tips, predictions and accumulators are hidden until <strong>{end ? fmtDateTime(new Date(end).toISOString()) : 'the end of your cool-off'}</strong>{end ? ` (${fmtRemaining(end, now)} left)` : ''}.</p>
      <p>Your bet tracker and the support pages are still open.</p>
      <div className="row-actions">
        <button type="button" className="btn" onClick={() => go('/tracker')}>Open my bet tracker</button>
        <button type="button" className="btn btn--ghost" onClick={() => go('/responsible-gambling')}>Get support</button>
      </div>
    </section>
  )
}
