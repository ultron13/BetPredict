// Expected value in the match details (ENTERPRISE_PROGRESS.md, Phase 3): the EV of each priced
// tip with its verdict, and the best-price table of the market panel. Part of MatchDetails.jsx.
import { pctRange } from '../lib/analytics.js'
import { pickOutcome } from '../../shared/predictions.mjs'
import { tipValue, valueAt, evText } from '../../shared/value.mjs'
import { FDUK_DIVISIONS } from '../../shared/models/fduk-names.mjs'
import { marketMove } from '../../shared/closing.mjs'
import { fmtDateShort, fmtDateTime } from '../lib/format.js'
import { TableScroll } from './ui.jsx'
import { useFmtOdds } from '../hooks/useOddsFormat.js'

/** @param {string} o @param {string | null | undefined} home @param {string | null | undefined} away */
const outcomeName = (o, home, away) => (o === 'home' ? home : o === 'away' ? away : o === 'draw' ? 'Draw' : '—')

/** @type {Record<import('../../shared/value.mjs').Verdict, { label: string, cls: string, note: string }>} */
const VERDICT = {
  positive: { label: '+EV', cls: 'is-pos', note: 'positive across the whole 95% interval' },
  negative: { label: '−EV', cls: 'is-neg', note: 'negative across the whole 95% interval' },
  uncertain: { label: 'Unclear', cls: 'is-unc', note: 'the 95% interval spans zero' },
  unrated: { label: 'No interval', cls: 'is-unr', note: 'no interval: too few bookmakers, or a model fit without bootstrap refits' },
}
/** @param {number} p */
const pctText = (p) => `${(p * 100).toFixed(1)}%`
/** @param {[number, number] | null | undefined} iv @param {(x: number) => string} fmt */
const rangeText = (iv, fmt) => (iv ? `${fmt(iv[0])} to ${fmt(iv[1])}` : null)

/** EV of one price with its interval and verdict badge; a dash without a value. */
/** @param {{ value: import('../../shared/value.mjs').Value | null | undefined }} props */
export function EvCell({ value }) {
  if (!value) return <span className="muted">—</span>
  const v = VERDICT[value.verdict]
  const iv = rangeText(value.evInterval, evText)
  const title = `Expected value ${evText(value.ev)} per unit staked${iv ? ` (95% interval ${iv})` : ''}; ${v.note}. Win probability ${pctText(value.p)} against ${pctText(value.implied)} implied by the price.`
  return (
    <span className="ev-cell" title={title}>
      <span className="num">{evText(value.ev)}</span>
      <span className={`ev-badge ${v.cls}`}>{v.label}</span>
      <span className="sr-only">{title}</span>
    </span>
  )
}

/**
 * Each outcome's name has a row of its own above its figures: the column is about 290 px wide on phones
 * and on desktop alike, and six columns pushed EV off its side (iteration 189).
 * The best price on offer for each outcome against the market's margin-free probability:
 * implied vs estimated probability (with the 95 % interval across bookmakers), fair odds and EV.
 */
/**
 * @typedef {{ price: number, book: string }} BestPrice
 * @typedef {{ home?: string | null, away?: string | null, draws?: boolean, probs?: Record<string, number | undefined> | null,
 *   market?: { best?: Record<string, BestPrice | undefined> | null, intervals?: Record<string, [number, number] | null | undefined> | null, intervalBooks?: number | null } | null }} ValueViewMatch
 */
/** @param {{ match: ValueViewMatch }} props */
export function MarketValue({ match }) {
  const fmtOdds = useFmtOdds()
  const { market, probs, home, away } = match
  const outcomes = match.draws ? ['home', 'draw', 'away'] : ['home', 'away']
  const rows = outcomes.map((k) => {
    const best = market?.best?.[k]
    const p = probs?.[k]
    const v = best && p != null ? valueAt({ p, odds: best.price, interval: market?.intervals?.[k] ?? null }) : null
    return best && v ? { k, best, v } : null
  }).filter((r) => r != null)
  if (!rows.length) return null
  return (
    <TableScroll className="market-value">
      <table className="mini-table value-table value-best">
        <caption className="sr-only">Best price value for {home} vs {away}</caption>
        <thead>
          <tr>
            <th scope="col" className="ta-r">Best price</th>
            <th scope="col" className="ta-r">Estimate (95%)</th>
            <th scope="col" className="ta-r">Fair odds</th>
            <th scope="col" className="ta-r">EV</th>
          </tr>
        </thead>
        {rows.map(({ k, best, v }) => (
          <tbody key={k}>
            <tr><th scope="rowgroup" colSpan={4}>{outcomeName(k, home, away)}</th></tr>
            <tr>
              <td className="num ta-r">{fmtOdds(best.price)}<span className="value-book">{best.book}</span><span className="value-book">{pctText(v.implied)} implied</span></td>
              <td className="num ta-r">{pctText(v.p)}{v.probInterval && <span className="value-range">{pctRange(v.probInterval[0] * 100, v.probInterval[1] * 100, 1)}</span>}</td>
              <td className="num ta-r">{fmtOdds(v.fairOdds)}</td>
              <td className="ta-r"><EvCell value={v} /></td>
            </tr>
          </tbody>
        ))}
      </table>
      <p className="note">
        EV is the average return per unit staked at the best price if the margin-free consensus is right.
        The range is a 95% interval across {market?.intervalBooks ? `${market.intervalBooks} bookmakers` : 'the bookmakers'}; +EV only when the whole range is above zero.
        An estimate, not a guarantee.
      </p>
    </TableScroll>
  )
}

/**
 * The market's chance and fair price of each result at our first reading and at the last one before
 * kick-off (iteration 188). A plain record: no arrows or colours, and it suggests nothing.
 * @param {{ match: Parameters<typeof marketMove>[0] & { home?: string | null, away?: string | null }, started: boolean }} props
 */
export function MarketMove({ match, started }) {
  const fmtOdds = useFmtOdds()
  const move = marketMove(match)
  if (!move) return null
  const { first, last, sides } = move
  if (!last) return <p className="note">Prices first seen {fmtDateTime(first.at)}. {started ? 'We saw no later price before kick-off.' : 'No later price seen yet.'}</p>
  const lastName = started ? 'Closing' : 'Latest'
  /** @param {number | undefined} p */
  const cell = (p = 0) => <td className="num ta-r">{pctText(p)}<span className="value-range">{fmtOdds(1 / p)}</span></td>
  return (
    <TableScroll className="market-value">
      <table className="mini-table value-table">
        <caption className="sr-only">First and {lastName.toLowerCase()} market chance for {match.home} vs {match.away}</caption>
        <thead>
          <tr>
            <th scope="col">Outcome</th>
            <th scope="col" className="ta-r">First seen<span className="value-range">{fmtDateTime(first.at)}</span></th>
            <th scope="col" className="ta-r">{lastName}<span className="value-range">{fmtDateTime(last.at)}</span></th>
          </tr>
        </thead>
        <tbody>
          {sides.map((k, i) => (
            <tr key={k}><th scope="row">{outcomeName(k, match.home, match.away)}</th>{cell(first.probs[i])}{cell(last.probs[i])}</tr>
          ))}
        </tbody>
      </table>
      <p className="note">
        The chance the bookmakers&apos; prices gave each result, with the fair price under it (margin removed).{' '}
        {started ? 'Closing is the last price we saw before kick-off.' : 'Latest is the last price we have seen so far.'}{' '}
        We do not watch prices all day, so we can miss changes in between. A change does not tell you who will win.
      </p>
    </TableScroll>
  )
}

/** EV for one tip: only for a real price (a bookmaker's or a quoted one), never the model's own fair price. */
/**
 * @param {{ tip: import('../../shared/predictions.mjs').Tip,
 *   match: import('../../shared/value.mjs').ValueMatch }} props
 */
export function TipEv({ tip, match }) {
  const real = tip.oddsKind === 'bookmaker' || tip.oddsKind === 'quoted'
  const value = real ? tipValue(tip, match, pickOutcome(tip, match.home, match.away)) : null
  return <EvCell value={value} />
}

/** @param {number | null | undefined} y */
const seasonLabel = (y) => (typeof y === 'number' && Number.isInteger(y) ? `${y}/${String((y + 1) % 100).padStart(2, '0')}` : null)

/**
 * Where a model forecast comes from (M-13): the fit, the backtest that let it on the site, and
 * the data credit.
 */
/** @param {{ info: import('./MatchDetails.jsx').ModelInfo }} props */
export function ModelProvenance({ info }) {
  const league = /** @type {Record<string, string>} */ (FDUK_DIVISIONS)[info.div] ?? info.div
  const season = seasonLabel(info.testSeason)
  return (
    <p className="note model-provenance">
      {info.blend
        ? <>A {Math.round(info.blend * 100)}/{Math.round((1 - info.blend) * 100)} blend of the market and a Dixon–Coles model fitted to {league} results up to {fmtDateShort(info.fitDate)}.</>
        : <>Dixon–Coles model fitted to {league} results up to {fmtDateShort(info.fitDate)}.</>}
      {typeof info.skill === 'number' && Number.isFinite(info.skill) && season && <> {info.blend ? 'The blend' : 'It'} beat the closing market in a {season} backtest ({info.n} matches): the error of its chances, measured by log-loss, was {(info.skill * 100).toFixed(1)}% smaller.</>}
      {info.intervals && typeof info.draws === 'number' && <> Its 95% ranges come from {info.draws} refits on resampled matches: how far the fit could move with other matches like these, not with changes to the teams since.</>}
      {' '}Data: <a href="https://www.football-data.co.uk" target="_blank" rel="noreferrer">football-data.co.uk</a>.
    </p>
  )
}
