// "How we grade" (iteration 122, PRODUCT_FEATURES 1): when picks are published, where results come
// from and how a pick is marked. The examples are graded here by gradeTip, the function settlement
// uses, so the page cannot say one thing and the record another. When a rule in
// scripts/lib/settlement.mjs, scripts/lib/slate.mjs or shared/track-record.mjs changes, change the text too.
import { Panel, TableScroll } from '../components/ui.jsx'
import { PostedRecord } from '../components/PostedRecord.jsx'
import '../components/cards.css'
import { GradeBadge } from '../components/predictions.jsx'
import { gradeTip } from '../../shared/predictions.mjs'

/** The match every example is graded on. */
const HOME = 'Rovers', AWAY = 'United', HG = 2, AG = 1

export const EXAMPLES = [
  { market: 'Match Result', pick: 'Rovers to win', why: 'Rovers won.' },
  { market: 'Double Chance', pick: 'United or Draw', why: 'It covers a United win and a draw, and neither happened.' },
  { market: 'Both Teams To Score', pick: 'Yes', why: 'Each team scored.' },
  { market: 'Total Goals', pick: 'Over 2.5', why: 'There were 3 goals.' },
  { market: 'Total Goals', pick: 'Under 3', why: 'Exactly 3 goals: the stake would be returned.' },
  { market: 'Total Goals', pick: 'Over 3.25', why: 'Half the pick is on over 3, which is returned, and half on over 3.5, which lost.' },
  { market: 'Asian Handicap', pick: 'Rovers -0.75', why: 'Half the pick is on -0.5, which won, and half on -1, which is returned.' },
  { market: 'Half Time Result', pick: 'Rovers to win', why: 'The final score does not say who led at half-time.' },
  { market: 'Total Corners', pick: 'Over 9.5', why: 'The final score does not count corners.' },
].map((e) => ({ ...e, grade: gradeTip(e, HG, AG, HOME, AWAY) }))

/** @param {{ go?: (path: string) => void }} props */
export default function HowWeGrade({ go }) {
  const link = (/** @type {string} */ path, /** @type {string} */ text) => (
    <a href={path} onClick={go && ((e) => { e.preventDefault(); go(path) })}>{text}</a>
  )
  return (
    <div className="page">
      <Panel title="When a pick is published">
        <ul className="prose-list">
          <li>Open any match on {link('/predictions', 'Predictions')} to see when BetPredict first had each pick, next to the pick itself.</li>
          <li>If a source changes or removes a pick before kick-off, the match lists the old one with the time. The old pick is not graded; the new one is.</li>
          <li>Picks are locked at kick-off, with their prices. A pick we first see after that is listed with the match but not graded, and it does not count in any record.</li>
          <li>We can only do this when a source states the kick-off time. Matches graded before this rule began, in late December 2026, were not locked, so some of their picks may be marked &ldquo;after kick-off&rdquo;.</li>
          <li>The model&apos;s chances are fixed the first time the match is listed. They are never recalculated for the record.</li>
          <li>Our accumulators for the day are posted once, with the time shown. They change only if a match in them turns out to be wrong, and the page then says so.</li>
        </ul>
      </Panel>

      <Panel title="Where results come from">
        <ul className="prose-list">
          <li>Final scores come from the result sources named on {link('/sources', 'Data sources')}, checked through the day.</li>
          <li>A score is used only when it fits one match: the same teams, at most a day apart. If two games could fit, the pick stays pending.</li>
          <li>If two sources disagree, the one higher on our list is used. We can also correct a score by hand.</li>
          <li>A match shows &ldquo;No result source&rdquo; when nobody we use lists it 48 hours after kick-off. Its picks are left ungraded.</li>
          <li>Picks on a match marked postponed or abandoned are left ungraded, even if it is played on another day.</li>
          <li>Football is graded on the score after 90 minutes and stoppage time. Extra time and penalties do not count.</li>
        </ul>
      </Panel>

      <Panel title="How a pick is marked" meta={`Example: ${HOME} ${HG}-${AG} ${AWAY}. These marks come from the same code that grades real picks.`}>
        <TableScroll className="table-scroll">
          <table className="data-table">
            <caption className="sr-only">Example picks and their marks</caption>
            <thead><tr><th scope="col">Market</th><th scope="col">Pick</th><th scope="col">Mark and why</th></tr></thead>
            <tbody>
              {EXAMPLES.map((e) => (
                <tr key={`${e.market}|${e.pick}`}>
                  <td>{e.market}</td>
                  <th scope="row">{e.pick}</th>
                  <td><GradeBadge grade={e.grade} /> {e.why}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
        <p className="panel-pad muted">Void means the pick neither won nor lost: the stake would be returned, or the final score cannot settle it. A pick that asks for two things at once, such as a win with both teams to score, or a win by two goals, is void too: we do not grade one half of it. The same goes for any other condition, such as &ldquo;without conceding&rdquo;, &ldquo;after extra time&rdquo; or &ldquo;both teams to score twice&rdquo;.</p>
      </Panel>

      <Panel title="What goes into the record">
        <ul className="prose-list">
          <li>Hit rate is picks won out of picks won or lost. Void picks are left out. A half win counts as won and a half loss as lost.</li>
          <li>Each match counts once, even if it was listed on more than one day.</li>
          <li>Profit and yield use only prices a bookmaker or the source published, never the model&apos;s own fair price.</li>
          <li>Losing picks stay in the record, and a mark is not changed once given. When we improve a rule, older picks keep the mark they had.</li>
          <li>Past results do not predict future ones.</li>
        </ul>
        <p className="panel-pad">See the record on {link('/results', 'Results & history')} and {link('/analytics', 'Performance')}, and read {link('/numbers', 'What the numbers mean')}.</p>
      </Panel>

      <PostedRecord />
    </div>
  )
}
