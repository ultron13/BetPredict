// Bet tracker: the user's placed accumulators (saved slips marked as placed), graded
// from the settlement ledger, with profit/loss and ROI; and the history of BetPredict's
// own accumulators, daily, mixed and combos, wins and losses.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Ticket, ListChecks, Calculator, ChevronDown, ChevronUp, Download, Info, Upload, Save, Printer, Banknote, ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { RgLink } from '../components/rg.jsx'
import { Panel, EmptyState, Figure, ICON, IconButton, LoadingSkeleton, TableScroll } from '../components/ui.jsx'
import { ResultBadge } from '../components/predictions.jsx'
import { useSlipContext, useSlates, MAX_SAVED } from '../hooks/useSlip.js'
import { backupJson, parseBackup } from '../lib/backup.js'
import { CURRENCIES, MAX_STAKE, MAX_TOTAL_ODDS, MIN_ODDS, fmtMoney as money, parseDecimal, gradeWithStored, settleTracked, trackerSummary } from '../../shared/slip.mjs'
import { BET_PERIODS, betsInPeriod, betHighlights, expectedWins, profitSeries, summaryBySize, accaCategories, outcomeHistory } from '../../shared/bet-history.mjs'
import { openMatches } from '../../shared/compare.mjs'
import { addDays } from '../../shared/dates.mjs'
import { ProfitLine } from '../components/charts.jsx'
import { useAccountAway } from '../hooks/useAuth.js'
import SyncNotice from '../components/SyncNotice.jsx'
import SpendLimit from '../components/SpendLimit.jsx'
import { oneIn } from '../../shared/accumulators.mjs'
import { fetchJson } from '../lib/api.js'
import { fmtDateTime, fmtDateShort, fmtInt, fmtPct, fmtProb, slateToday } from '../lib/format.js'
import { useFocusAfter } from '../hooks/useFocusAfter.js'
import { useFmtOdds } from '../hooks/useOddsFormat.js'
import { nText, ratePct } from '../lib/analytics.js'
import { toCsv, downloadText } from '../lib/csv.js'
import './tracker.css'

/**
 * "0 won · 0 lost · 4 pending": how a bet's selections stand; won and lost always, the rest when there are any.
 * @param {Record<string, number>} n
 */
export const legCounts = (n) => ['won', 'lost', 'half-won', 'half-lost', 'void', 'pending'].filter((g, i) => i < 2 || n[g]).map((g) => `${n[g] ?? 0} ${g.replace('-', ' ')}`).join(' · ')
/** The same for a tracked bet: a postponed selection, or one no results source covers, is still pending. @param {string[]} grades */
const gradeCounts = (grades) => {
  /** @type {Record<string, number>} */
  const n = {}
  for (const g of grades) { const k = g === 'postponed' || g === 'no_source' ? 'pending' : g; n[k] = (n[k] ?? 0) + 1 }
  return legCounts(n)
}

/**
 * A placed bet as the tracker shows it: the saved slip, graded and settled (useTrackedBets).
 * @typedef {ReturnType<typeof useTrackedBets>[number]} Bet
 */
/**
 * A leg of a BetPredict accumulator in /api/accumulators/history; `date`: a mixed ticket's leg's day.
 * @typedef {{ date?: string, home?: string | null, away?: string | null, market?: string | null, pick?: unknown, result: string, prob?: number | null }} HistoryLeg
 */
/**
 * A BetPredict accumulator in /api/accumulators/history, graded leg by leg. A mixed one has its
 * `batch`, and its legs only when that batch is asked for.
 * @typedef {{ date: string, batch?: number, size: number, ticket?: number | null, status: string, fairOdds?: number | null, combinedProb?: number | null,
 *   won: number, lost: number, void: number, pending: number, legs?: HistoryLeg[] }} HistoryAcca
 */
/** Filter counts: every row, then per status. @typedef {{ all: number } & Record<string, number>} Counts */

const round2 = (/** @type {number | null | undefined} */ n) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 100) / 100 : null)

/** @param {Bet[]} bets */
export function betsCsv(bets) {
  return toCsv(bets, [
    ['Accumulator', (b) => b.name],
    ['Placed', (b) => b.placedAt],
    ['Number of selections', (b) => b.legs.length],
    ['Selections won', (b) => b.grades.filter((g) => g === 'won').length],
    ['Combined odds', (b) => round2(b.summary.combinedOdds)],
    ['Currency', (b) => b.currency],
    ['Stake', (b) => b.stake],
    ['Status', (b) => b.status],
    ['Return', (b) => b.returns],
    ['Profit / loss', (b) => b.profit],
    // Each leg's day and grade, as in the history export: a mixed ticket's legs span days.
    ['Selections', (b) => b.legs.map((l, i) => `${l.date ? `${l.date} ` : ''}${l.home} v ${l.away}: ${l.market} ${l.pick}${b.grades?.[i] ? ` (${b.grades[i]})` : ''}`).join(' | ')],
  ])
}

/** @param {HistoryAcca[]} rows */
export function historyCsv(rows) {
  return toCsv(rows, [
    ['Date', (a) => a.date],
    ...(rows.some((a) => a.batch) ? [/** @type {[string, (a: HistoryAcca) => unknown]} */ (['Mixed batch', (a) => a.batch])] : []),
    ['Size', (a) => a.size],
    ['Number', (a) => a.ticket ?? 1],
    ['Status', (a) => a.status],
    ['Fair odds', (a) => a.fairOdds],
    ['Estimated chance', (a) => (a.combinedProb == null ? '' : round2(a.combinedProb * 100))],
    ['Won', (a) => a.won], ['Lost', (a) => a.lost], ['Void', (a) => a.void], ['Pending', (a) => a.pending],
    // The mixed list comes without its selections.
    ...(rows.some((a) => a.legs) ? [/** @type {[string, (a: HistoryAcca) => unknown]} */ (['Selections', (a) => (a.legs ?? []).map((l) => `${l.home} v ${l.away}: ${l.market} ${l.pick} (${l.result})`).join(' | ')])] : []),
  ])
}

/** Back up saved accumulators (with tracked bets) to a file, and restore them. */
export function BackupControls() {
  const { saved, importSaved, sync } = useSlipContext()
  const fileRef = useRef(/** @type {HTMLInputElement | null} */ (null))
  const [msg, setMsg] = useState(/** @type {{ ok: boolean, text: string } | null} */ (null))
  const backup = () => {
    downloadText(`betpredict-backup-${new Date().toISOString().slice(0, 10)}.json`, backupJson(saved), 'application/json')
    setMsg({ ok: true, text: `Backed up ${saved.length} saved accumulator${saved.length === 1 ? '' : 's'}.` })
  }
  const restore = async (/** @type {import('react').ChangeEvent<HTMLInputElement>} */ e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const { entries, skipped, beyond = 0 } = parseBackup(await file.text())
      // Signed out, this browser keeps MAX_SAVED and the merge drops the rest (oldest drafts
      // first, open bets last): say how many, instead of "Restored N" over a shorter list.
      const ids = new Set(entries.map((x) => x.id))
      const merged = entries.length + saved.filter((x) => !ids.has(x.id)).length
      const removed = sync && sync.status !== 'local' ? 0 : Math.max(0, merged - MAX_SAVED)
      importSaved(entries)
      setMsg({ ok: true, text: `Restored ${entries.length} saved accumulator${entries.length === 1 ? '' : 's'}`
        + (skipped ? `; ${skipped} unreadable entr${skipped === 1 ? 'y' : 'ies'} skipped` : '')
        + (beyond ? `; the file's ${beyond === 1 ? 'entry' : `${beyond} entries`} after the first ${MAX_SAVED} ${beyond === 1 ? 'was' : 'were'} not read` : '')
        + (removed ? `; this browser keeps ${MAX_SAVED}, so ${removed === 1 ? 'the oldest was' : `the ${removed} oldest were`} removed (unplaced ones first, open bets last)` : '')
        + '.' })
    } catch (err) {
      setMsg({ ok: false, text: `Nothing restored: ${err instanceof Error ? err.message : String(err)}` })
    }
  }
  return (
    <div className="backup">
      <button type="button" className="btn btn--ghost" onClick={backup} disabled={!saved.length}><Save {...ICON} size={14} /> Back up</button>
      <button type="button" className="btn btn--ghost" onClick={() => fileRef.current?.click()}><Upload {...ICON} size={14} /> Restore</button>
      <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-label="Backup file to restore" onChange={restore} />
      {msg && <p className={`backup-msg ${msg.ok ? '' : 'is-error'}`} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>}
    </div>
  )
}

/** @param {{ label: string, onClick: () => void }} props */
function ExportButton({ label, onClick }) {
  return <button type="button" className="btn btn--ghost" onClick={onClick}><Download {...ICON} size={14} /> {label}</button>
}

/** A sortable column: its header, its value and the first direction. @typedef {{ label: string, get: (b: Bet) => string | number | null, first: 'asc' | 'desc' }} BetSort */
/** Sortable columns of the My bets table: value getter and the first direction. @type {Record<string, BetSort>} */
export const BET_SORTS = {
  name: { label: 'Accumulator', get: (b) => b.name?.toLowerCase() ?? null, first: 'asc' },
  placed: { label: 'Placed', get: (b) => b.placedAt ?? null, first: 'desc' },
  legs: { label: 'Selections', get: (b) => b.legs.length, first: 'desc' },
  odds: { label: 'Odds', get: (b) => b.summary?.combinedOdds ?? null, first: 'desc' },
  stake: { label: 'Stake', get: (b) => b.stake ?? null, first: 'desc' },
  returns: { label: 'Return', get: (b) => b.returns ?? null, first: 'desc' },
  profit: { label: 'Profit / loss', get: (b) => b.profit ?? null, first: 'desc' },
}

/**
 * Sort bets by a column; missing values always go last; ties keep the newest first.
 * @param {Bet[]} bets @param {string} key @param {string} dir
 */
export function sortBets(bets, key, dir) {
  const get = BET_SORTS[key]?.get ?? BET_SORTS.placed.get
  const sign = dir === 'asc' ? 1 : -1
  return [...bets].sort((a, b) => {
    const x = get(a)
    const y = get(b)
    if (x == null || y == null) return x == null && y == null ? 0 : x == null ? 1 : -1
    if (x < y) return -sign
    if (x > y) return sign
    return String(b.placedAt).localeCompare(String(a.placedAt))
  })
}

/** A column header that sorts the table (announced through aria-sort). */
/** @param {{ col: string, sort: { key: string, dir: string }, onSort: (key: string) => void, right?: boolean }} props */
function SortHeader({ col, sort, onSort, right }) {
  const on = sort.key === col
  const Icon = on ? (sort.dir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown
  return (
    <th scope="col" className={right ? 'ta-r' : undefined} aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className={`sort-btn ${on ? 'is-on' : ''}`} onClick={() => onSort(col)}>
        {BET_SORTS[col].label}<Icon {...ICON} size={13} aria-hidden="true" />
      </button>
    </th>
  )
}

const FILTERS = [['all', 'All'], ['won', 'Won'], ['lost', 'Lost'], ['pending', 'Pending'], ['void', 'Void']]

/**
 * @param {{ label: string, value: string, onChange: (value: string) => void, counts?: Counts | null,
 *   extra?: Array<[string, string]> }} props
 */
function Filter({ label, value, onChange, counts, extra = [] }) {
  /** @type {Array<[string, string]>} */
  const options = [...FILTERS.map(([v, l]) => /** @type {[string, string]} */ ([v, l])), ...extra]
  const current = options.find(([v]) => v === value)?.[1] ?? 'All'
  const shown = counts ? (value === 'all' ? counts.all : counts[value] ?? 0) : null
  return (
    <>
      <div className="segmented" role="group" aria-label={label}>
        {options.map(([v, l]) => (
          <button key={v} type="button" aria-pressed={value === v} className={value === v ? 'is-on' : ''} onClick={() => onChange(v)}>
            {l}{counts && <span className="seg-count num">{v === 'all' ? counts.all : counts[v] ?? 0}</span>}
          </button>
        ))}
      </div>
      {/* The buttons are not printed: the report says which filter it shows (live 2026-12-15: a
          printed history of 20 winners under "Every daily BetPredict accumulator"). */}
      <p className="print-only print-head">
        Filter: {current}{counts ? ` (${shown} of ${counts.all})` : ''}
      </p>
    </>
  )
}

const signed = (/** @type {number | null | undefined} */ n, /** @type {string | null | undefined} */ c) => (typeof n === 'number' && Number.isFinite(n) ? `${n > 0 ? '+' : n < 0 ? '−' : ''}${money(Math.abs(n), c ?? '')}` : '—')

export { useTrackedBets } from '../hooks/useTrackedBets.js'
import { useTrackedBets } from '../hooks/useTrackedBets.js'

/** @param {{ slate: import('../../scripts/lib/slate.mjs').SlSlate | null, go: (path: string) => void }} props */
function MyBets({ slate, go }) {
  const fmtOdds = useFmtOdds()
  const allBets = useTrackedBets(slate)
  const slipApi = useSlipContext()
  const away = useAccountAway(slipApi)
  const where = slipApi?.sync && slipApi.sync.status !== 'local' ? 'in your account' : 'in this browser'
  const [period, setPeriod] = useState('all')
  const days = BET_PERIODS.find((p) => p.key === period)?.days ?? null
  const bets = useMemo(() => betsInPeriod(allBets, days), [allBets, days])
  const [filter, setFilter] = useState('all')
  const sum = trackerSummary(bets)
  const currency = bets.find((b) => b.currency)?.currency ?? ''
  const mixed = new Set(bets.filter((b) => b.stake).map((b) => b.currency)).size > 1
  // A sum over several currencies is not an amount in any one of them: no symbol on it
  // (it read "R200" for R100 and £100).
  const totalCurrency = mixed ? '' : currency
  const [sort, setSort] = useState({ key: 'placed', dir: 'desc' })
  const onSort = (/** @type {string} */ key) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: BET_SORTS[key].first }))
  const rows = sortBets(filter === 'all' ? bets : bets.filter((b) => b.status === filter), sort.key, sort.dir)
  const counts = { all: bets.length, won: sum.won, lost: sum.lost, pending: sum.pending, void: sum.void, cashed: sum.cashed }
  const [editing, setEditing] = useState(/** @type {string | null} */ (null))
  const opener = useRef(/** @type {HTMLElement | null} */ (null))
  const filterRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const focusAfter = useFocusAfter()
  /** Open a bet's form or legs under its row, or close what this button opened. */
  const toggle = (/** @type {string} */ key) => (/** @type {import('react').MouseEvent<HTMLElement>} */ e) => {
    opener.current = e.currentTarget
    setEditing(editing === key ? null : key)
  }
  // A closed form's focus goes back to the button that opened it; else to its row; else, when
  // the bet has left the list shown, to the list's filter.
  const closeForm = () => {
    const from = opener.current
    const row = from?.closest('tr')
    focusAfter(() => (from?.isConnected ? from : (row?.isConnected ? row : filterRef.current)?.querySelector('[data-row-legs], [aria-pressed="true"]')))
    setEditing(null)
  }

  const periodPicker = (
    <div className="segmented" role="group" aria-label="Reporting period">
      {BET_PERIODS.map((p) => (
        <button key={p.key} type="button" aria-pressed={period === p.key} className={period === p.key ? 'is-on' : ''} onClick={() => setPeriod(p.key)}>{p.label}</button>
      ))}
    </div>
  )
  if (!allBets.length && away) return <EmptyState title="No tracked bets to show">Bets kept in an account are not listed until it can be reached.</EmptyState>
  if (!allBets.length) {
    return (
      <EmptyState
        title="No tracked bets yet"
        action={<button type="button" className="btn" onClick={() => go('/builder')}><Calculator {...ICON} /> Open the builder</button>}
      >
        Press “Save &amp; track as placed” in the builder, or “Track as placed” on a BetPredict accumulator.
        For a bet placed elsewhere, press “Paste a placed bet” in the builder. The bet is graded automatically as its matches finish.
      </EmptyState>
    )
  }
  const periodLabel = days == null ? `All bets tracked ${where}.` : `Bets placed in the last ${days} days.`
  if (!bets.length) {
    return (
      <>
        <div className="toolbar">{periodPicker}<span className="muted">{periodLabel}</span></div>
        <EmptyState title={`No bets placed in the last ${days} days`} action={<button type="button" className="btn" onClick={() => setPeriod('all')}>Show all time</button>}>
          You have {allBets.length} tracked {allBets.length === 1 ? 'bet' : 'bets'} placed earlier.
        </EmptyState>
      </>
    )
  }
  return (
    <>
      <div className="toolbar">{periodPicker}<span className="muted">{periodLabel}</span></div>
      <dl className="figures">
        <Figure label="Bets tracked" value={sum.bets} note={`${sum.pending} pending · ${sum.void} void${sum.cashed ? ` · ${sum.cashed} cashed out` : ''}`} />
        <Figure label="Won" value={sum.won} note={`of ${sum.won + sum.lost} settled`} tone={sum.won ? 'won' : undefined} />
        <Figure label="Hit rate" value={sum.hitRate != null ? fmtPct(sum.hitRate) : '—'} note={nText(sum.won + sum.lost)} />
        <Figure label="Staked (settled)" value={money(sum.staked, totalCurrency)} note={`${sum.settledWithStake} bets with a stake`} />
        <Figure label="Profit / loss" value={signed(sum.profit, totalCurrency)} tone={sum.profit > 0 ? 'won' : sum.profit < 0 ? 'lost' : undefined} note={`Returned ${money(sum.returned, totalCurrency)}`} />
        <Figure label="ROI" value={sum.roi != null ? fmtPct(sum.roi) : '—'} note={`Profit ÷ settled stake · ${nText(sum.settledWithStake)}`} />
      </dl>
      {mixed && <p className="acca-note">Your bets use more than one currency; the totals add the amounts as entered, so they carry no currency symbol.</p>}
      <OpenMatches bets={allBets} all={days == null} />
      <ExpectedActual bets={bets} sum={sum} currency={mixed ? null : currency} />
      <Highlights bets={bets} mixed={mixed} />
      <SizeBreakdown bets={bets} currency={mixed ? null : currency} />
      {!mixed && (
        <section aria-labelledby="pl-title" className="tracker-chart">
          <h3 id="pl-title" className="subhead">Running profit / loss</h3>
          <ProfitLine points={profitSeries(bets)} format={(n) => signed(n, currency)} />
        </section>
      )}
      <div className="toolbar" ref={filterRef}>
        <Filter label="Filter tracked bets" value={filter} onChange={setFilter} counts={counts} extra={sum.cashed || filter === 'cashed' ? [['cashed', 'Cashed out']] : []} />
        <ExportButton label="Export CSV" onClick={() => downloadText(`betpredict-bets-${new Date().toISOString().slice(0, 10)}.csv`, betsCsv(rows))} />
      </div>
      {rows.length === 0 ? (
        <p className="muted">No {filter === 'cashed' ? 'cashed-out' : filter} bets.</p>
      ) : (
        <TableScroll className="table-wrap">
          <table className="data-table">
            <caption className="sr-only">Tracked bets</caption>
            <thead>
              <tr>
                <SortHeader col="name" sort={sort} onSort={onSort} /><SortHeader col="placed" sort={sort} onSort={onSort} />
                <SortHeader col="legs" sort={sort} onSort={onSort} right /><SortHeader col="odds" sort={sort} onSort={onSort} right />
                <SortHeader col="stake" sort={sort} onSort={onSort} right /><th scope="col">Status</th>
                <SortHeader col="returns" sort={sort} onSort={onSort} right /><SortHeader col="profit" sort={sort} onSort={onSort} right />
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <Fragment key={b.id}>
                <tr className={b.status === 'won' ? 'is-won' : ''}>
                  <td className="strong">{b.name}</td>
                  <td className="num">{fmtDateTime(b.placedAt)}</td>
                  <td className="ta-r num">{gradeCounts(b.grades)}</td>
                  <td className="ta-r num">
                    {b.summary.combinedOdds != null && b.totalOdds == null ? fmtOdds(b.summary.combinedOdds) : (
                      <button
                        type="button" className="btn btn--ghost" aria-expanded={editing === `odds:${b.id}`}
                        onClick={toggle(`odds:${b.id}`)}
                      >{b.totalOdds != null ? <>{fmtOdds(b.totalOdds)}<span className="sr-only">, edit the odds of {b.name}</span></> : <>Add odds<span className="sr-only"> to {b.name}</span></>}</button>
                    )}
                    {b.summary.combinedOdds == null && <span className="print-only">No odds</span>}
                  </td>
                  <td className="ta-r num">
                    {b.stake != null ? money(b.stake, b.currency) : (
                      <button
                        type="button" className="btn btn--ghost" aria-expanded={editing === `stake:${b.id}`}
                        onClick={toggle(`stake:${b.id}`)}
                      >Add stake<span className="sr-only"> to {b.name}</span></button>
                    )}
                    {b.stake == null && <span className="print-only">No stake</span>}
                  </td>
                  <td><ResultBadge status={b.status} /></td>
                  <td className="ta-r num">{b.returns != null ? money(b.returns, b.currency) : '—'}</td>
                  <td className={`ta-r num ${(b.profit ?? 0) > 0 ? 'pos' : (b.profit ?? 0) < 0 ? 'neg' : ''}`}>{signed(b.profit, b.currency)}</td>
                  <td className="ta-r nowrap">
                    <IconButton
                      icon={editing === `legs:${b.id}` ? ChevronUp : ChevronDown}
                      label={`${editing === `legs:${b.id}` ? 'Hide' : 'Show'} selections of ${b.name}`}
                      aria-expanded={editing === `legs:${b.id}`}
                      data-row-legs onClick={toggle(`legs:${b.id}`)}
                    />
                    {b.stake != null && (
                      <IconButton
                        icon={Banknote}
                        label={`${b.cashOut != null ? 'Edit cash-out of' : 'Record a cash-out for'} ${b.name}`}
                        aria-expanded={editing === `cash:${b.id}`}
                        onClick={toggle(`cash:${b.id}`)}
                      />
                    )}
                  </td>
                </tr>
                {editing === `odds:${b.id}` && (
                  <tr className="cashout-row">
                    <td colSpan={9}><OddsForm bet={b} onDone={closeForm} /></td>
                  </tr>
                )}
                {editing === `cash:${b.id}` && (
                  <tr className="cashout-row">
                    <td colSpan={9}><CashOutForm bet={b} onDone={closeForm} /></td>
                  </tr>
                )}
                {editing === `legs:${b.id}` && (
                  // Which leg won or lost, and its day: a mixed ticket's legs span three days.
                  <tr className="history-legs">
                    <td colSpan={9}>
                      <ol aria-label={`Selections of ${b.name}`}>
                        {b.legs.map((l, i) => (
                          <li key={`${l.key ?? i}`}>
                            <span>{l.date ? <span className="muted num">{fmtDateShort(l.date)} · </span> : null}{l.home} v {l.away}: <span className="muted">{l.market}</span> {l.pick}</span>
                            <ResultBadge status={b.grades[i]} />
                          </li>
                        ))}
                      </ol>
                    </td>
                  </tr>
                )}
                {editing === `stake:${b.id}` && (
                  <tr className="cashout-row">
                    <td colSpan={9}><StakeForm bet={b} fallbackCurrency={currency} onDone={closeForm} /></td>
                  </tr>
                )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      <p className="acca-note">
        A bet with one price for all of it pays that price when every selection wins; if one of its selections is void, bookmakers set a new price, so record what you received as a cash-out.
        Otherwise returns use your own price for a selection when you entered one, or else the listed price, which may be a model or estimated fair price.
        There, a void selection counts at 1.00. A cashed-out bet uses the amount you received and counts in profit / loss and ROI, not in the hit rate.
        Tracked bets are kept {where}.
      </p>
    </>
  )
}

/**
 * The wins the prices implied beside the wins, what luck alone would give, and what the bets have cost
 * (iteration 192). Neutral in colour and wording: no target, and nothing to bet on.
 * @param {{ bets: Bet[], sum: ReturnType<typeof trackerSummary>, currency: string | null }} props `currency`: null when the bets use several
 */
function ExpectedActual({ bets, sum, currency }) {
  const x = useMemo(() => expectedWins(bets), [bets])
  const cost = currency != null && sum.settledWithStake > 0
  if (!x.bets && !cost) return null
  const ofBets = `of ${x.bets} ${x.bets === 1 ? 'bet' : 'bets'}`
  return (
    <section aria-labelledby="ea-title" className="tracker-chart">
      <h3 id="ea-title" className="subhead">Expected and actual</h3>
      <dl className="mini-figures highlights">
        {x.range && (
          <>
            <div><dt>Wins the prices implied</dt><dd><span className="num">{x.expected.toFixed(1)}</span> <small className="muted">{ofBets}</small></dd></div>
            <div><dt>Actual wins</dt><dd><span className="num">{x.won}</span> <small className="muted">{ofBets}</small></dd></div>
            <div><dt>Usual range from luck alone</dt><dd><span className="num">{x.range.low === x.range.high ? x.range.low : `${x.range.low} to ${x.range.high}`}</span> <small className="muted">wins, 95 times in 100</small></dd></div>
          </>
        )}
        {cost && (
          <div>
            <dt>Total cost</dt>
            <dd><span className="num">{sum.profit < 0 ? money(-sum.profit, currency) : 'None'}</span> <small className="muted">{money(sum.staked, currency)} staked, {money(sum.returned, currency)} returned</small></dd>
          </div>
        )}
      </dl>
      {x.range && (
        <p className="muted stats-note">
          Odds of 2.00 imply a win 1 time in 2. Prices include the bookmaker’s margin, so expect somewhat fewer wins than they imply.
          Wins inside the usual range look no different from luck; bets that share a match make the real range wider. None of this predicts your next bet.
          {x.leftOut > 0 && ` Not counted here: ${x.leftOut} settled ${x.leftOut === 1 ? 'bet' : 'bets'} whose prices or results do not give one clear chance of winning.`}
        </p>
      )}
    </section>
  )
}

const OPEN_MATCHES = 3
const names = (/** @type {string[]} */ list) => (list.length > 3 ? `${list.slice(0, 3).join(', ')} and ${list.length - 3} more` : list.join(', '))
/** What was staked on a match's bets: amounts in different currencies side by side, never added. @param {ReturnType<typeof openMatches>['matches'][number]} m */
const stakedText = ({ stakes, noStake }) => {
  const sums = stakes.map((s) => money(s.amount, s.currency)).join(' and ')
  if (!sums) return 'No stake recorded.'
  return `${sums} staked on those bets${noStake ? `; ${noStake} ${noStake === 1 ? 'has' : 'have'} no stake recorded` : ''}.`
}

/**
 * Open bets that share a match read as separate chances, and are not (iteration 196). It states the fact: nothing
 * about cashing out, hedging or betting more. Every open bet counts, whatever period is shown.
 * @param {{ bets: Bet[], all: boolean }} props `all`: the page shows every period
 */
function OpenMatches({ bets, all }) {
  const { open, matches } = useMemo(() => openMatches(bets, { since: addDays(slateToday(), -3) }), [bets])
  const [every, setEvery] = useState(false)
  if (!matches.length) return null
  return (
    <section aria-labelledby="om-title" className="tracker-chart">
      <h3 id="om-title" className="subhead">Open bets that share a match</h3>
      <p className="muted stats-note">These bets are not separate chances: one result can decide all of them.{!all && ' Every open bet is counted here, whenever it was placed.'}</p>
      <ul className="open-matches">
        {(every ? matches : matches.slice(0, OPEN_MATCHES)).map((m) => (
          <li key={m.key}>
            <strong>{m.home} v {m.away}</strong> <span className="muted">{fmtDateShort(m.date)}</span>
            <p>In {m.bets} of your {open} open bets. {stakedText(m)}{m.clash && ' Some of them cannot win together.'}</p>
            <ul>{m.picks.map((p) => <li key={`${p.market}|${p.pick}`}>{p.market}: {p.pick} <span className="muted">({names(p.bets)})</span></li>)}</ul>
          </li>
        ))}
      </ul>
      {!every && matches.length > OPEN_MATCHES && <button type="button" className="btn" onClick={() => setEvery(true)}>Show all {matches.length} matches</button>}
    </section>
  )
}

/** Highs and lows, a loss beside each win: shown once a bet in the period has won or lost. */
/** @param {{ bets: Bet[], mixed: boolean }} props */
function Highlights({ bets, mixed }) {
  const fmtOdds = useFmtOdds()
  const h = betHighlights(bets)
  if (!h.current) return null
  const plural = (/** @type {number} */ n, /** @type {string} */ one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
  return (
    <section aria-labelledby="hl-title" className="tracker-chart">
      <h3 id="hl-title" className="subhead">Highs and lows</h3>
      <dl className="mini-figures highlights">
        <div>
          <dt>Biggest win</dt>
          {h.biggestWin
            ? <dd><span className="num pos">{mixed ? money(h.biggestWin.profit, h.biggestWin.currency) : signed(h.biggestWin.profit, h.biggestWin.currency)}</span> <small className="muted">{h.biggestWin.name}</small></dd>
            : <dd className="muted">None</dd>}
        </div>
        <div>
          <dt>Biggest loss</dt>
          {h.biggestLoss
            ? <dd><span className="num neg">{signed(h.biggestLoss.profit, h.biggestLoss.currency)}</span> <small className="muted">{h.biggestLoss.name}</small></dd>
            : <dd className="muted">None</dd>}
        </div>
        <div>
          <dt>Longest odds landed</dt>
          {h.longestOdds
            ? <dd><span className="num">{fmtOdds(h.longestOdds.summary.combinedOdds)}</span> <small className="muted">{h.longestOdds.name} · {plural(h.longestOdds.legs.length, 'selection')}</small></dd>
            : <dd className="muted">None</dd>}
        </div>
        <div><dt>Longest winning run</dt><dd className="num">{plural(h.bestStreak, 'win')}</dd></div>
        <div><dt>Longest losing run</dt><dd className="num">{plural(h.worstStreak, 'loss', 'losses')}</dd></div>
        <div>
          <dt>Current run</dt>
          <dd className={`num ${h.current.status === 'won' ? 'pos' : 'neg'}`}>{h.current.status === 'won' ? plural(h.current.length, 'win') : plural(h.current.length, 'loss', 'losses')}</dd>
        </div>
      </dl>
    </section>
  )
}

/** Add the stake to a bet tracked without one (e.g. from the Accumulators page). */
/** @param {{ bet: Bet, fallbackCurrency: string, onDone: () => void }} props */
function StakeForm({ bet, fallbackCurrency, onDone }) {
  const { setSavedStake } = useSlipContext()
  const [value, setValue] = useState('')
  const [cur, setCur] = useState(bet.currency || fallbackCurrency || '')
  const [error, setError] = useState('')
  const id = `stake-${bet.id}`
  const submit = (/** @type {import('react').FormEvent} */ e) => {
    e.preventDefault()
    const n = parseDecimal(value)
    if (n == null || !setSavedStake(bet.id, n, cur)) { setError(`Enter a stake above 0 and up to ${MAX_STAKE.toLocaleString('en-GB')}, without thousands separators (for example 1500 or 12,50).`); return }
    onDone()
  }
  return (
    <form className="cashout-form" onSubmit={submit} aria-label={`Stake for ${bet.name}`}>
      <label htmlFor={`${id}-cur`}>Currency</label>
      <select id={`${id}-cur`} value={cur} onChange={(e) => setCur(e.target.value)}>
        {CURRENCIES.map((c) => <option key={c} value={c}>{c || 'None'}</option>)}
      </select>
      <label htmlFor={id}>Stake</label>
      <input
        id={id} type="text" inputMode="decimal" autoComplete="off" value={value} autoFocus
        onChange={(e) => { setValue(e.target.value); setError('') }}
        aria-invalid={error ? 'true' : undefined} aria-describedby={`${id}-hint`}
      />
      <button type="submit" className="btn">Save stake</button>
      <button type="button" className="btn btn--ghost" onClick={onDone}>Cancel</button>
      <p id={`${id}-hint`} className={error ? 'form-error' : 'muted'} role={error ? 'alert' : undefined}>
        {error || 'What you staked at your bookmaker. Returns and profit / loss then count this bet.'}
      </p>
    </form>
  )
}

/** The bookmaker's one price for a whole bet, as given for linked selections (iteration 158). */
/** @param {{ bet: Bet, onDone: () => void }} props */
function OddsForm({ bet, onDone }) {
  const { setTotalOdds } = useSlipContext()
  const [value, setValue] = useState(bet.totalOdds != null ? String(bet.totalOdds) : '')
  const [error, setError] = useState('')
  const id = `odds-${bet.id}`
  const submit = (/** @type {import('react').FormEvent} */ e) => {
    e.preventDefault()
    const n = parseDecimal(value)
    if (n == null || !setTotalOdds(bet.id, n)) { setError(`Enter decimal odds from ${MIN_ODDS} to ${fmtInt(MAX_TOTAL_ODDS)}, without thousands separators (for example 4.50).`); return }
    onDone()
  }
  return (
    <form className="cashout-form" onSubmit={submit} aria-label={`Odds for ${bet.name}`}>
      <label htmlFor={id}>Total odds (decimal)</label>
      <input
        id={id} type="text" inputMode="decimal" autoComplete="off" value={value} autoFocus
        onChange={(e) => { setValue(e.target.value); setError('') }}
        aria-invalid={error ? 'true' : undefined} aria-describedby={`${id}-hint`}
      />
      <button type="submit" className="btn">Save odds</button>
      {bet.totalOdds != null && <button type="button" className="btn" onClick={() => { setTotalOdds(bet.id, null); onDone() }}>Remove odds</button>}
      <button type="button" className="btn btn--ghost" onClick={onDone}>Cancel</button>
      <p id={`${id}-hint`} className={error ? 'form-error' : 'muted'} role={error ? 'alert' : undefined}>
        {error || 'The price your bookmaker gave for the whole bet. Selections from one match are linked, so their prices are not multiplied.'}
      </p>
    </form>
  )
}

/** Record (or clear) what the bookmaker paid when the bet was cashed out early. */
/** @param {{ bet: Bet, onDone: () => void }} props */
function CashOutForm({ bet, onDone }) {
  const { setCashOut } = useSlipContext()
  const [value, setValue] = useState(bet.cashOut != null ? String(bet.cashOut) : '')
  const [error, setError] = useState('')
  const id = `cashout-${bet.id}`
  const submit = (/** @type {import('react').FormEvent} */ e) => {
    e.preventDefault()
    const n = parseDecimal(value)
    if (n == null) { setError('Enter the amount you received, 0 or more, without thousands separators (for example 1500 or 12,50).'); return }
    setCashOut(bet.id, n)
    onDone()
  }
  return (
    <form className="cashout-form" onSubmit={submit} aria-label={`Cash-out for ${bet.name}`}>
      <label htmlFor={id}>Amount received{bet.currency ? ` (${bet.currency})` : ''}</label>
      <input
        id={id} type="text" inputMode="decimal" autoComplete="off" value={value}
        onChange={(e) => { setValue(e.target.value); setError('') }}
        aria-invalid={error ? 'true' : undefined} aria-describedby={`${id}-hint`}
        autoFocus
      />
      <button type="submit" className="btn">Save cash-out</button>
      {bet.cashOut != null && <button type="button" className="btn" onClick={() => { setCashOut(bet.id, null); onDone() }}>Remove cash-out</button>}
      <button type="button" className="btn btn--ghost" onClick={onDone}>Cancel</button>
      <p id={`${id}-hint`} className={error ? 'form-error' : 'muted'} role={error ? 'alert' : undefined}>
        {error || `Stake ${money(bet.stake, bet.currency)}. The bet then counts as cashed out at this amount, whatever its selections do.`}
      </p>
    </form>
  )
}

/** How your bets do by size: singles vs short and long accumulators. Shown from two bands. */
/** @param {{ bets: Bet[], currency: string | null }} props */
function SizeBreakdown({ bets, currency }) {
  const rows = summaryBySize(bets)
  if (rows.length < 2) return null
  return (
    <section aria-labelledby="size-title" className="tracker-chart">
      <h3 id="size-title" className="subhead">By size</h3>
      <TableScroll className="table-wrap">
        <table className="data-table">
          <caption className="sr-only">Tracked bets by number of selections</caption>
          <thead>
            <tr>
              <th scope="col">Size</th><th scope="col" className="ta-r">Bets</th><th scope="col" className="ta-r">Won–lost</th>
              <th scope="col" className="ta-r">Hit rate</th><th scope="col" className="ta-r">Profit / loss</th><th scope="col" className="ta-r">ROI</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const n = r.won + r.lost
              return (
                <tr key={r.key}>
                  <th scope="row">{r.label}</th>
                  <td className="ta-r num">{r.bets}</td>
                  <td className="ta-r num">{r.won}–{r.lost}</td>
                  <td className="ta-r num">{r.hitRate != null ? fmtPct(r.hitRate) : '—'} <small className="muted">{nText(n)}</small></td>
                  <td className={`ta-r num ${currency != null && r.profit > 0 ? 'pos' : currency != null && r.profit < 0 ? 'neg' : ''}`}>{currency != null ? signed(r.profit, currency) : '—'}</td>
                  <td className="ta-r num">{currency != null && r.roi != null ? <>{fmtPct(r.roi)} <small className="muted">{nText(r.settledWithStake)}</small></> : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableScroll>
    </section>
  )
}

/** @param {{ legs: HistoryLeg[] }} props */
function HistoryLegs({ legs }) {
  return (
    <ol>
      {legs.map((l, i) => (
        <li key={i}>
          <span>{l.date && <span className="muted num">{fmtDateShort(l.date)}: </span>}{l.home} v {l.away}: <span className="muted">{l.market}</span> {String(l.pick ?? '')} <span className="muted num">({fmtProb(l.prob)})</span></span>
          <ResultBadge status={l.result} />
        </li>
      ))}
    </ol>
  )
}

/**
 * A mixed ticket's selections, fetched with its batch when the row is opened.
 * @param {{ a: HistoryAcca, loadLegs: (a: HistoryAcca) => Promise<HistoryLeg[]> }} props
 */
function LazyLegs({ a, loadLegs }) {
  const [legs, setLegs] = useState(/** @type {HistoryLeg[] | 'loading' | 'error'} */ ('loading'))
  useEffect(() => {
    let live = true
    loadLegs(a).then((l) => { if (live) setLegs(l) }, () => { if (live) setLegs('error') })
    return () => { live = false }
  }, [a, loadLegs])
  if (legs === 'loading') return <p className="muted" role="status">Loading the selections…</p>
  if (legs === 'error') return <p className="muted" role="alert">The selections could not be loaded. Close this accumulator and open it again.</p>
  return <HistoryLegs legs={legs} />
}

/** @param {{ a: HistoryAcca, combo: boolean, loadLegs: (a: HistoryAcca) => Promise<HistoryLeg[]> }} props */
function HistoryRow({ a, combo, loadLegs }) {
  const fmtOdds = useFmtOdds()
  const [open, setOpen] = useState(false)
  const which = `${a.ticket ? `number ${a.ticket} of ` : ''}${a.batch ? `mixed batch ${a.batch}, ` : ''}the ${a.size}-${combo ? 'match combo' : 'selection accumulator'} of ${fmtDateShort(a.date)}`
  return (
    <>
      <tr className={a.status === 'won' ? 'is-won' : ''}>
        <td className="num">{fmtDateShort(a.date)}</td>
        <td className="num">{a.size} {combo ? 'matches' : 'selections'}{a.batch ? ` · batch ${a.batch}` : ''}{a.ticket ? ` · no. ${a.ticket}` : ''}</td>
        <td><ResultBadge status={a.status} /></td>
        <td className="ta-r num" data-label="Fair odds">{fmtOdds(a.fairOdds)}</td>
        <td className="num" data-label="Chance">{oneIn(a.combinedProb)}</td>
        <td className="num">{legCounts({ won: a.won, lost: a.lost, void: a.void, pending: a.pending })}</td>
        <td>
          <IconButton icon={open ? ChevronUp : ChevronDown} label={`${open ? 'Hide' : 'Show'} selections of ${which}`} data-tip={open ? 'Hide selections' : 'Show selections'} aria-expanded={open} onClick={() => setOpen(!open)} />
        </td>
      </tr>
      {open && (
        <tr className="history-legs">
          <td colSpan={7}>{a.legs ? <HistoryLegs legs={a.legs} /> : <LazyLegs a={a} loadLegs={loadLegs} />}</td>
        </tr>
      )}
    </>
  )
}

/** Accumulators listed at a time: the 31-day window holds 700 or more (T-2, 2026-12-22). */
export const HISTORY_PAGE = 50

/** @typedef {'daily' | 'mixed' | 'combos'} HistoryKind */

/** @type {Record<HistoryKind, { label: string, name: string, note: string }>} */
const KINDS = {
  daily: { label: 'Daily', name: 'daily accumulators', note: 'Built from one day\u2019s matches.' },
  mixed: { label: 'Mixed', name: 'mixed accumulators', note: 'Built from up to three days\u2019 matches, listed under the day they were posted. Batches often share selections, so many win or lose together.' },
  combos: { label: 'Combos', name: 'combos', note: 'Three linked selections per match, from this season\u2019s results. The size is the number of matches.' },
}

/** The daily accumulators, the mixed ones and the combos, listed apart: mixed batches reuse selections, so one count would mislead. */
function AccaHistory() {
  const [kind, setKind] = useState(/** @type {HistoryKind} */ ('daily'))
  return (
    <>
      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Kind of accumulator">
          {/** @type {HistoryKind[]} */ (Object.keys(KINDS)).map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} className={kind === k ? 'is-on' : ''} onClick={() => setKind(k)}>{KINDS[k].label}</button>
          ))}
        </div>
        <p className="toolbar-note">
          {KINDS[kind].note}
        </p>
      </div>
      <HistoryList key={kind} kind={kind} />
    </>
  )
}

/** @param {{ kind: HistoryKind }} props */
function HistoryList({ kind }) {
  const [limit, setLimit] = useState(HISTORY_PAGE)
  const shownRef = useRef(/** @type {HTMLParagraphElement | null} */ (null))
  const [state, setState] = useState(/** @type {{ status: 'loading' | 'ready' | 'error', rows: HistoryAcca[] }} */ ({ status: 'loading', rows: [] }))
  // Every result, not winners first (iteration 89): a list of wins alone makes them look typical.
  const [filter, setFilter] = useState('all')
  useEffect(() => {
    const ctrl = new AbortController()
    fetchJson(kind === 'daily' ? '/api/accumulators/history' : `/api/accumulators/history?kind=${kind}`, { signal: ctrl.signal })
      .then((rows) => { if (!ctrl.signal.aborted) setState({ status: Array.isArray(rows) ? 'ready' : 'error', rows: Array.isArray(rows) ? /** @type {HistoryAcca[]} */ (rows) : [] }) })
      .catch((/** @type {unknown} */ e) => { if (!(e && typeof e === 'object' && 'name' in e && e.name === 'AbortError')) setState({ status: 'error', rows: [] }) })
    return () => ctrl.abort()
  }, [kind])
  // One request per mixed batch, however many of its tickets are opened; a failed one is asked again.
  const batches = useRef(/** @type {Map<string, Promise<HistoryAcca[]>>} */ (new Map()))
  const loadLegs = useCallback(async (/** @type {HistoryAcca} */ a) => {
    const url = `/api/accumulators/history?kind=mixed&date=${a.date}&batch=${a.batch}`
    const asked = batches.current.get(url) ?? /** @type {Promise<HistoryAcca[]>} */ (fetchJson(url))
    batches.current.set(url, asked)
    try {
      const legs = (await asked).find((x) => x.size === a.size && x.ticket === a.ticket)?.legs
      if (!legs) throw new Error('accumulator not found')
      return legs
    } catch (e) {
      batches.current.delete(url)
      throw e
    }
  }, [])

  if (state.status === 'loading') return <LoadingSkeleton rows={4} label="Loading accumulator history" />
  if (state.status === 'error') return <p className="muted panel-pad">Accumulator history needs a connection to BetPredict, which cannot be reached right now.</p>
  const all = state.rows
  /** @type {Counts} */
  const counts = { all: all.length, won: 0, lost: 0, pending: 0, void: 0 }
  for (const a of all) counts[a.status]++
  const settled = counts.won + counts.lost
  const rows = filter === 'all' ? all : all.filter((a) => a.status === filter)
  return (
    <>
      <div className="toolbar">
        <Filter label="Filter accumulator history" value={filter} onChange={(v) => { setFilter(v); setLimit(HISTORY_PAGE) }} counts={counts} />
        <ExportButton label="Export CSV" onClick={() => downloadText(`betpredict-${kind === 'daily' ? '' : `${kind}-`}accumulator-history.csv`, historyCsv(rows))} />
        <p className="toolbar-note">
          {counts.won} of {settled} settled {KINDS[kind].name} won{settled ? ` (${ratePct({ won: counts.won, lost: counts.lost })}, ${nText(settled)})` : ''}.
        </p>
      </div>
      {rows.length === 0 ? (
        <p className="muted">{filter === 'won' ? 'No BetPredict accumulator has won in the last 31 days.' : `No ${filter === 'all' ? '' : `${filter} `}accumulators in the last 31 days.`}</p>
      ) : (
        <>
          <TableScroll className="table-wrap">
            <table className="data-table acca-history">
              <caption className="sr-only">BetPredict accumulator history</caption>
              <thead>
                <tr>
                  <th scope="col">Date</th><th scope="col">Size</th><th scope="col">Status</th><th scope="col" className="ta-r">Fair odds</th>
                  <th scope="col">Estimated chance</th><th scope="col">Selections</th><th scope="col"><span className="sr-only">Details</span></th>
                </tr>
              </thead>
              <tbody>{rows.slice(0, limit).map((a) => <HistoryRow key={`${a.date}|${a.batch ?? ''}|${a.size}|${a.ticket ?? 1}`} a={a} combo={kind === 'combos'} loadLegs={loadLegs} />)}</tbody>
            </table>
          </TableScroll>
          {rows.length > HISTORY_PAGE && (
            <div className="history-more">
              <p role="status" tabIndex={-1} ref={shownRef}>Showing {fmtInt(Math.min(limit, rows.length))} of {fmtInt(rows.length)}, newest first</p>
              {rows.length > limit && <button type="button" className="btn no-print" onClick={() => {
                // The last page removes this button: keep keyboard focus beside where it was.
                if (rows.length <= limit + HISTORY_PAGE) shownRef.current?.focus()
                setLimit((n) => n + HISTORY_PAGE)
              }}>Show {fmtInt(Math.min(HISTORY_PAGE, rows.length - limit))} more</button>}
            </div>
          )}
        </>
      )}
    </>
  )
}

/**
 * Outcome history of every saved accumulator, placed or not (TRK-03): totals by status,
 * then a row per category. A placed bet that was cashed out counts as cashed.
 */
/** @param {{ slate: import('../../scripts/lib/slate.mjs').SlSlate | null }} props */
export function SavedOutcomes({ slate }) {
  const slipApi = useSlipContext()
  const { saved } = slipApi
  const away = useAccountAway(slipApi)
  const slates = useSlates(saved.flatMap((s) => (s.legs || []).map((l) => l.date)), slate)
  const h = useMemo(() => outcomeHistory(saved.map((s) => {
    const { grades } = gradeWithStored(s, slates)
    return { status: settleTracked(s, grades).status, categories: accaCategories(s) }
  })), [saved, slates])
  if (!saved.length && away) return <EmptyState title="No saved accumulators to show">Accumulators kept in an account are not counted until it can be reached.</EmptyState>
  if (!saved.length) {
    return <EmptyState title="No saved accumulators yet">Save an accumulator in the builder; its outcome is recorded here once its matches are settled.</EmptyState>
  }
  const o = h.overall
  return (
    <>
      <dl className="figures figures--inline">
        <Figure label="Saved" value={o.total} />
        <Figure label="Won" value={o.won} tone="won" />
        <Figure label="Lost" value={o.lost} tone="lost" />
        <Figure label="Void" value={o.void} note={o.cashed ? `${o.cashed} cashed out` : 'Not in the win rate'} />
        <Figure label="Pending" value={o.pending} />
        <Figure label="Win rate" value={o.winRate != null ? fmtPct(o.winRate) : '—'} note={nText(o.settled)} />
      </dl>
      <TableScroll className="table-scroll">
        <table className="data-table">
          <caption className="sr-only">Saved accumulator outcomes by category</caption>
          <thead><tr><th scope="col">Category</th><th scope="col" className="ta-r">Saved</th><th scope="col" className="ta-r">Won–lost</th><th scope="col" className="ta-r">Void</th><th scope="col" className="ta-r">Pending</th><th scope="col" className="ta-r">Win rate</th></tr></thead>
          <tbody>
            {h.byCategory.map((r) => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="ta-r num">{r.total}</td>
                <td className="ta-r num">{r.won}–{r.lost}</td>
                <td className="ta-r num">{r.void + r.cashed}</td>
                <td className="ta-r num">{r.pending}</td>
                <td className="ta-r num">{r.winRate != null ? fmtPct(r.winRate) : '—'} <small className="muted">{nText(r.settled)}</small></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
      <p className="muted panel-foot">An accumulator can be in several categories (a 3-selection Saturday accumulator is small, daily and weekend). Win rate = won ÷ (won + lost).</p>
    </>
  )
}

/** @param {{ slate: import('../../scripts/lib/slate.mjs').SlSlate | null, go: (path: string) => void }} props */
export default function Tracker({ slate, go }) {
  const slipApi = useSlipContext()
  const signedIn = slipApi?.sync && slipApi.sync.status !== 'local'
  const away = useAccountAway(slipApi)
  return (
    <div className="page page--tracker">
      <div className="toolbar no-print">
        <button type="button" className="btn btn--ghost" onClick={() => window.print()}><Printer {...ICON} size={14} /> Print report</button>
        <p className="toolbar-note">Prints My bets and the accumulator history as listed, with the filters shown; choose “Save as PDF” to keep a copy.</p>
      </div>
      <p className="print-only print-head">BetPredict bet tracker report · printed {fmtDateTime(new Date().toISOString())}</p>
      <Panel title={<><Ticket {...ICON} /> My bets</>} meta={away ? 'Saved accumulators you marked as placed, graded from final scores.' : signedIn ? 'Saved accumulators you marked as placed, graded from final scores. They are kept in your account.' : 'Saved accumulators you marked as placed, graded from final scores. They are stored in this browser: back them up, or sign in to keep them in your account.'} id="mybets-title" actions={<BackupControls />}>
        <SyncNotice slipApi={slipApi} />
        {slipApi && <SpendLimit saved={slipApi.saved} go={go} />}
        <MyBets slate={slate} go={go} />
      </Panel>
      <Panel title="Saved accumulator outcomes" meta="Every accumulator you saved, placed or not, by result and by category." id="outcomes-title">
        <SavedOutcomes slate={slate} />
      </Panel>
      <Panel title={<><ListChecks {...ICON} /> BetPredict accumulator history</>} meta="Every accumulator BetPredict posted in the last 31 days, daily, mixed and combos, won or lost, graded one selection at a time." id="history-title">
        <AccaHistory />
      </Panel>
      <p className="acca-notice">
        <Info {...ICON} />
        <span>
          Past results do not predict future ones. An accumulator loses if any selection loses. 18+. <RgLink go={go}>Free, confidential help</RgLink>.
        </span>
      </p>
    </div>
  )
}
