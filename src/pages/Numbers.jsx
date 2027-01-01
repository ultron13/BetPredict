// "What the numbers mean" (iteration 154, PRODUCT_FEATURES 6): chance, the bookmaker's margin, value,
// closing prices and small samples in plain words. Every figure is worked out here by the functions
// the rest of the app uses, so the page cannot explain one sum while the app does another. When a
// rule in shared/value.mjs, shared/odds.mjs, shared/closing.mjs or shared/metrics.mjs changes, change
// the text too.
import { Panel, TableScroll } from '../components/ui.jsx'
import { useFmtOdds, useOddsFormat } from '../hooks/useOddsFormat.js'
import { fmtInt, fmtProb } from '../lib/format.js'
import { pctRange } from '../lib/analytics.js'
import { demargin } from '../../shared/odds.mjs'
import { formatOdds } from '../../shared/odds-format.mjs'
import { valueAt, evText } from '../../shared/value.mjs'
import { compoundedMargin } from '../../shared/acca-math.mjs'
import { oneIn } from '../../shared/accumulators.mjs'
import { wilson95 as wilson, SMALL_SAMPLE } from '../../shared/wilson.mjs'

/** One made-up bookmaker's prices for Rovers against United. */
const OUTCOMES = ['Rovers to win', 'Draw', 'United to win']
const PRICES = [2.1, 3.4, 3.6]
/** Another bookmaker's higher price for Rovers, for the value example. */
const BETTER = 2.3
/** The chance and the margin on each leg in the accumulator example. */
const LEG_CHANCE = 0.6, LEG_MARGIN = 0.05

const book = demargin(PRICES)
const fair = book.probs[0] ?? NaN
const value = (/** @type {number} */ odds) => /** @type {import('../../shared/value.mjs').Value} */ (valueAt({ p: fair, odds }))

export const EXAMPLES = {
  prices: OUTCOMES.map((outcome, i) => ({ outcome, price: PRICES[i] ?? NaN, implied: 1 / (PRICES[i] ?? NaN), fair: book.probs[i] ?? NaN })),
  booksum: book.booksum,
  usual: value(PRICES[0] ?? NaN),
  better: value(BETTER),
  legs: [1, 2, 4, 8].map((n) => ({ n, chance: LEG_CHANCE ** n, kept: compoundedMargin(LEG_MARGIN, n) })),
  samples: [[12, 20], [600, 1000]].map(([won = 0, of = 0]) => ({ won, of, range: /** @type {[number, number]} */ (wilson(won, of)) })),
}

const one = (/** @type {number} */ p) => `${(p * 100).toFixed(1)}%`
const range = (/** @type {[number, number]} */ r) => pctRange(r[0] * 100, r[1] * 100)

/** @param {{ go?: (path: string) => void }} props */
export default function Numbers({ go }) {
  const fmtOdds = useFmtOdds()
  // The sum below uses the decimal price, so it stays on screen beside another format (review U16).
  const decimal = useOddsFormat() === 'decimal'
  const link = (/** @type {string} */ path, /** @type {string} */ text) => (
    <a href={path} onClick={go && ((e) => { e.preventDefault(); go(path) })}>{text}</a>
  )
  const { prices, booksum, usual, better, legs, samples } = EXAMPLES
  return (
    <div className="page">
      <Panel title="Chance">
        <ul className="prose-list">
          <li>A 60% chance means that, of many picks like it, about 6 in 10 win and 4 in 10 lose. A losing 60% pick does not show the chance was wrong, and a winning one does not show it was right.</li>
          <li>Every chance on this site is an estimate. No pick is certain.</li>
          <li><strong>Market-implied</strong> chances come from bookmakers&apos; prices with their margin taken out. <strong>Model estimates</strong> come from a prediction model.</li>
          <li>When we have neither, we show no chance.</li>
          <li>&ldquo;3 of 3 sources agree&rdquo; is a count, not a chance. Sources often read the same news and make the same mistakes.</li>
        </ul>
      </Panel>

      <Panel title="Prices and the bookmaker's margin" meta="Example: one made-up bookmaker's prices for Rovers against United">
        <TableScroll className="table-scroll">
          <table className="data-table">
            <caption className="sr-only">Prices, the chance each implies, and the chance without the margin</caption>
            <thead><tr><th scope="col">Outcome</th><th scope="col" className="ta-r">Price</th><th scope="col" className="ta-r">Implied</th><th scope="col" className="ta-r">Margin removed</th></tr></thead>
            <tbody>
              {prices.map((r) => (
                <tr key={r.outcome}>
                  <th scope="row">{r.outcome}</th>
                  <td className="num ta-r">{fmtOdds(r.price)}{!decimal && <span className="value-range">{formatOdds(r.price)} decimal</span>}</td>
                  <td className="num ta-r">{one(r.implied)}</td>
                  <td className="num ta-r">{one(r.fair)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
        <p className="panel-pad">
          The implied chance is 1 divided by the decimal price: for Rovers, 1 ÷ {formatOdds(PRICES[0] ?? NaN)} = {one(1 / (PRICES[0] ?? NaN))}. Together these come to {one(booksum)}, not 100%: the extra {one(booksum - 1)} is the bookmaker&apos;s margin.
          It is why most bets lose money over time. The last column takes it out.
        </p>
      </Panel>

      <Panel title="Fair odds and value (EV)">
        <ul className="prose-list">
          <li><strong>Fair odds</strong> are the price at which a bet would break even over many tries if the chance is right. For Rovers, at {one(fair)}, that is {fmtOdds(usual.fairOdds)}.</li>
          <li><strong>EV</strong> (expected value) is the average return for each unit staked if the chance is right. At {fmtOdds(PRICES[0])} Rovers has an EV of {evText(usual.ev)}. If another bookmaker offered {fmtOdds(BETTER)}, it would be {evText(better.ev)}.</li>
          <li>The chance is an estimate, so where we have enough bookmakers or data we give a range for EV too. A price is marked <strong>+EV</strong> only when the whole range is above zero, and <strong>Unclear</strong> when the range includes zero. Without a range we do not rate it.</li>
          <li>Even at {fmtOdds(BETTER)}, Rovers would fail to win more often than not. A +EV price is not a prediction that the pick wins, and the estimate itself can be wrong.</li>
          <li>Odds marked as estimates are our own fair odds, not a price a bookmaker offers.</li>
        </ul>
      </Panel>

      <Panel title="Accumulators" meta={`Example: every selection has a ${fmtProb(LEG_CHANCE)} chance and the bookmaker keeps ${fmtProb(LEG_MARGIN)} of each`}>
        <TableScroll className="table-scroll">
          <table className="data-table">
            <caption className="sr-only">How the chance falls and the bookmaker&apos;s share grows with each selection</caption>
            <thead><tr><th scope="col">Selections</th><th scope="col" className="ta-r">Chance all win</th><th scope="col" className="ta-r">Bookmaker keeps</th></tr></thead>
            <tbody>
              {legs.map((l) => (
                <tr key={l.n}>
                  <th scope="row">{l.n}</th>
                  <td className="num ta-r">{one(l.chance)}{/* Rounded to a whole number, 60% would read "about 1 in 2". */}{l.chance <= 0.4 && <span className="value-range">{oneIn(l.chance)}</span>}</td>
                  <td className="num ta-r">{fmtProb(l.kept)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
        <p className="panel-pad">
          Every selection must win, so each one added makes the accumulator less likely to win and the bookmaker&apos;s share larger. We multiply the chances as if the matches had nothing to do with each other.
        </p>
      </Panel>

      <Panel title="Hit rates, ranges and small samples">
        <ul className="prose-list">
          {samples.map((s) => (
            <li key={s.of}>{fmtInt(s.won)} wins from {fmtInt(s.of)} picks is a hit rate of {fmtProb(s.won / s.of)}, and the true rate is plausibly {range(s.range)}.</li>
          ))}
          <li>That is the <strong>95% range</strong> (95% CI) beside our rates. The more picks, the narrower it gets.</li>
          <li><strong>n</strong> is the number of picks counted. Fewer than {SMALL_SAMPLE} is marked &ldquo;small sample&rdquo;: too few to tell skill from luck.</li>
          <li>A high hit rate can still lose money. Favourites win often but pay little, so compare it with what the prices implied, or look at the yield.</li>
          <li><strong>Yield</strong> is the profit or loss for each unit staked, using only real prices.</li>
        </ul>
      </Panel>

      <Panel title="Closing price">
        <ul className="prose-list">
          <li>The closing price is the last one we saw before kick-off. By then the market knows the most, such as the line-ups.</li>
          <li><strong>Closing line</strong> is the EV a pick&apos;s earlier price would have at the closing chance. Above zero, the pick was taken at a better price than the market settled on.</li>
          <li>Over many picks that is a sign of skill. For one pick it says little, and it does not say what happens next.</li>
        </ul>
        <p className="panel-pad">
          See these numbers on {link('/analytics', 'Performance')}, and how picks are marked on {link('/how-we-grade', 'How we grade')}.
          If betting stops being fun, there is {link('/responsible-gambling', 'free, confidential help')}.
        </p>
      </Panel>
    </div>
  )
}
