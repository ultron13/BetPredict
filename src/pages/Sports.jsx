import { ArrowUpRight } from 'lucide-react'
import { Panel, AccuracyText, ICON, TableScroll } from '../components/ui.jsx'
import { SPORT_ORDER, sportMeta } from '../lib/catalog.js'
import { slateKpis } from '../lib/matches.js'
import { fmtInt, fmtDateShort, slateToday } from '../lib/format.js'

// `matches` is what the other pages list (today's finished games left out, I-19); the
// "Settled" column counts those finished games from the whole slate, as the Overview does.
// The slate shown may be another day's (live 2026-12-15, Thu 17 Dec: "Today's slate per sport").
/**
 * @typedef {import('../lib/matches.js').ViewMatch} ViewMatch
 * @param {{ matches: ViewMatch[], allMatches?: ViewMatch[], stats?: import('../hooks/useAppData.js').Stats | null, origins?: Record<string, string>,
 *   go: (path: string, params?: Record<string, string>) => void, slate?: { slateDate?: string } | null, today?: string }} props
 */
export default function Sports({ matches, allMatches = matches, stats, origins, go, slate, today = slateToday() }) {
  const day = !slate?.slateDate || slate.slateDate === today ? "Today's slate" : `The ${fmtDateShort(slate.slateDate)} slate`
  /** @type {Record<string, ViewMatch[]>} */
  const bySport = {}
  /** @type {Record<string, ViewMatch[]>} */
  const allBySport = {}
  for (const m of matches) (bySport[m.sportKey] ??= []).push(m)
  for (const m of allMatches) (allBySport[m.sportKey] ??= []).push(m)
  const keys = SPORT_ORDER.filter((k) => allBySport[k]).concat(Object.keys(allBySport).filter((k) => !SPORT_ORDER.includes(k)))

  return (
    <div className="page page--sports">
      <Panel title="Coverage by sport" meta={`${day} per sport, with each sport's settled record over the retained window.`}>
        <TableScroll className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Sport</th>
                <th scope="col">Hit rate (window)</th>
                <th scope="col" className="ta-r">Matches</th>
                <th scope="col" className="ta-r">Predictions</th>
                <th scope="col" className="ta-r">With expert verdict</th>
                <th scope="col" className="ta-r">Market-priced</th>
                <th scope="col" className="ta-r">Settled on this slate</th>
                <th scope="col"><span className="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => {
                const ms = bySport[k] ?? []
                const kp = slateKpis(ms)
                const done = slateKpis(allBySport[k] ?? [])
                const { Icon, name } = sportMeta(k)
                return (
                  <tr key={k}>
                    <th scope="row" className="strong"><span className="with-icon"><Icon {...ICON} /> {name}</span></th>
                    <td>{!stats && origins ? <span className="muted">{origins.stats === 'unavailable' ? 'Could not be loaded' : 'Loading…'}</span> : <AccuracyText row={stats?.bySport?.[k]} />}</td>
                    <td className="ta-r num">{fmtInt(kp.matches)}</td>
                    <td className="ta-r num">{fmtInt(kp.predictions)}</td>
                    <td className="ta-r num">{fmtInt(kp.expertMatches)}</td>
                    <td className="ta-r num">{fmtInt(ms.filter((m) => m.probsSource === 'market').length)}</td>
                    <td className="ta-r num">{done.settled ? `${done.won}–${done.lost}${done.void ? ` (${done.void} void)` : ''}` : '—'}</td>
                    <td>
                      <button type="button" className="btn btn--ghost" onClick={() => go('/predictions', { sport: k })} aria-label={`View ${name} predictions`}>
                        View <ArrowUpRight {...ICON} size={14} />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </TableScroll>
      </Panel>
    </div>
  )
}
