import { fmtDateShort } from '../lib/format.js'

/**
 * The "Today", "Tomorrow" and day-after sections (I-20, I-21). `days` are the next dates;
 * `upcoming` their slate summaries ([{ date, matches, tickets }]): a day is offered once
 * previews have put games on it.
 */
/**
 * @param {{ today: string, value?: string | null, days?: string[], upcoming?: Array<{ date: string, matches: number, tickets: number }>,
 *   onChange: (date: string) => void }} props
 */
export function DaySwitch({ today, value, days = [], upcoming = [], onChange }) {
  return (
    <div className="segmented day-switch" role="group" aria-label="Day">
      <button type="button" aria-pressed={value === today} className={value === today ? 'is-on' : ''} onClick={() => onChange(today)}>
        Today <span className="muted">{fmtDateShort(today)}</span>
      </button>
      {days.map((d, i) => {
        const u = upcoming.find((x) => x.date === d)
        const on = Boolean(u) && value === d
        // "Wed 30 Dec" as the day's name and its date, like the others: on a phone the date goes under it.
        const [name, ...date] = fmtDateShort(d).split(' ')
        return (
          <button
            key={d}
            type="button"
            aria-pressed={on}
            className={on ? 'is-on' : ''}
            disabled={!u}
            title={u ? `${u.matches} matches, ${u.tickets} provisional accumulators` : `No previews for ${i === 0 ? "tomorrow's" : `${fmtDateShort(d)}'s`} games yet`}
            onClick={() => onChange(d)}
          >
            {i === 0 ? 'Tomorrow' : name} <span className="muted">{i === 0 ? fmtDateShort(d) : date.join(' ')}</span>{' '}
            {/* The count's room is kept while it loads (a hidden "000"), so the button does not
                grow to two lines when it arrives and shove the page down (CLS, live 2026-12-14). */}
            {u ? <span className="sporttab-count num">{u.matches}</span> : <span className="sporttab-count num is-placeholder" aria-hidden="true">000</span>}
          </button>
        )
      })}
    </div>
  )
}
