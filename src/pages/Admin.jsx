// Admin console (backlog B11, ADM-08): one panel per area of /api/admin. Each panel loads
// on its own, so one failing endpoint never blanks the page, and every control calls its
// endpoint and then reloads what it changed.
import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, Power, ChevronDown, ChevronRight } from 'lucide-react'
import { Panel, EmptyState, LoadingSkeleton, Figure, ICON, TableScroll } from '../components/ui.jsx'
import { ProviderStatus } from '../components/ProviderStatus.jsx'
import { admin } from '../lib/admin.js'
import { assistantStatus } from '../lib/assistantStatus.js'
import { useAuth } from '../hooks/useAuth.js'
import { fmtDateShort, fmtDateTime, fmtInt } from '../lib/format.js'
import { LEGAL_PUBLISHED } from '../../shared/pages.mjs'
import { missingDetails } from '../../shared/legal.mjs'

/**
 * A panel's load: its state, the last data (kept through a failed reload) and the error.
 * @template T
 * @typedef {{ status: 'loading' | 'ready' | 'error', data: T | null, error: { message?: string } | null, reload: () => void }} Load
 */
/**
 * Load fn() now and on reload(); { status: loading | ready | error, data, error, reload }.
 * @template T
 * @param {() => Promise<T>} fn
 * @returns {Load<T>}
 */
export function useLoad(fn) {
  const [state, setState] = useState(/** @type {Omit<Load<T>, 'reload'>} */ ({ status: 'loading', data: null, error: null }))
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let live = true
    fn().then(
      (data) => live && setState({ status: 'ready', data, error: null }),
      (/** @type {unknown} */ error) => live && setState((s) => ({
        status: 'error', data: s.data,
        error: error && typeof error === 'object' ? /** @type {{ message?: string }} */ (error) : { message: String(error) },
      })),
    )
    return () => { live = false }
  }, [fn, tick])
  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { ...state, reload }
}

/**
 * @param {{ load: Load<unknown>,
 *   empty?: { when: unknown, title: string, body?: import('react').ReactNode }, children?: import('react').ReactNode }} props
 */
function PanelBody({ load, empty, children }) {
  if (load.status === 'loading' && !load.data) return <LoadingSkeleton rows={3} />
  if (load.status === 'error' && !load.data) {
    return (
      <div className="state state--error" role="alert">
        <p className="state-title">Could not load this panel</p>
        <p className="state-body">{load.error?.message}</p>
        <button type="button" className="btn" onClick={load.reload}><RefreshCw {...ICON} size={14} /> Try again</button>
      </div>
    )
  }
  if (empty?.when) return <EmptyState title={empty.title}>{empty.body}</EmptyState>
  return children
}

/** @typedef {{ text: string, error?: boolean }} NoticeText */

/** A message from the last action in a panel (role=status, or alert for errors). */
/** @param {{ notice: NoticeText | null }} props */
function Notice({ notice }) {
  if (!notice) return null
  return <p className={`admin-notice ${notice.error ? 'admin-notice--error' : ''}`} role={notice.error ? 'alert' : 'status'}>{notice.text}</p>
}

/** @param {(() => void) | undefined} after what to reload once an action succeeds */
function useAction(after) {
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(/** @type {NoticeText | null} */ (null))
  const run = useCallback(async (/** @type {() => Promise<unknown>} */ fn, /** @type {string | ((out: unknown) => string) | undefined} */ done) => {
    setBusy(true)
    try {
      const out = await fn()
      setNotice(done ? { text: typeof done === 'function' ? done(out) : done } : null)
      after?.()
    } catch (e) {
      setNotice({ error: true, text: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
    }
  }, [after])
  return { busy, notice, run }
}

/**
 * How a source's run went: its status, "Partial" when its own day was read but not every coming one
 * (iteration 142: only the log said so), and what went wrong in words.
 * @param {import('../lib/admin.js').SourceRun} run
 */
function runView(run) {
  const days = run.aheadFailed ?? []
  return {
    status: run.status === 'ok' && days.length ? 'partial' : run.status ?? 'unreported',
    problem: [run.error, days.length ? `Coming days not read: ${days.map((d) => fmtDateShort(d)).join(', ')}` : null].filter(Boolean).join('. '),
  }
}

/** @param {{ run?: import('../lib/admin.js').SourceRun | null }} props */
function LastRun({ run }) {
  if (!run) return <span className="muted">No run recorded</span>
  const { status, problem } = runView(run)
  return <><ProviderStatus status={status} />{problem && <> <span className="muted">{problem}</span></>}</>
}

function SourcesPanel() {
  const load = useLoad(admin.sources)
  const act = useAction(load.reload)
  return (
    <Panel title="Sources" id="admin-sources" meta="Switches apply from the next fetch run. Last run: the most recent finished fetch.">
      <Notice notice={act.notice} />
      <PanelBody load={load} empty={{ when: load.data?.length === 0, title: 'No sources are registered' }}>
        <TableScroll className="table-scroll">
          <table className="data-table">
            <thead><tr><th scope="col">Source</th><th scope="col">Kind</th><th scope="col">Last run</th><th scope="col">Items</th><th scope="col">Switch</th></tr></thead>
            <tbody>
              {(load.data ?? []).map((s) => (
                <tr key={s.id}>
                  <th scope="row">{s.name}{!s.configured && <span className="muted"> · needs {s.envVar}</span>}</th>
                  <td>{s.kind}</td>
                  <td><LastRun run={s.lastRun} /></td>
                  <td className="num">{s.lastRun ? fmtInt(s.lastRun.count) : '—'}</td>
                  <td>
                    <button
                      type="button" className="btn" aria-pressed={s.enabled} disabled={act.busy}
                      aria-label={`${s.enabled ? 'Turn off' : 'Turn on'} ${s.name}`}
                      onClick={() => act.run(() => admin.setSource(s.id, !s.enabled), `${s.name} turned ${s.enabled ? 'off' : 'on'}. It applies from the next run.`)}
                    >
                      <Power {...ICON} size={14} /> {s.enabled ? 'On' : 'Off'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </PanelBody>
    </Panel>
  )
}

/** One sentence on the API's automatic updater (server/auto-update.mjs). @param {import('../lib/admin.js').AutoState} auto */
export function autoLine(auto) {
  if (!auto.enabled) return 'Automatic update is off (AUTO_UPDATE_MINUTES=0).'
  const t = auto.lastTick
  const last = !t ? 'no check yet'
    : t.error ? `last check failed at ${fmtDateTime(t.at)}: ${t.error}`
      : t.ran ? `last run (${(t.steps ?? []).join(' + ')}) at ${fmtDateTime(t.at)}`
        : `last check at ${fmtDateTime(t.at)} skipped (${t.reason})`
  const daily = auto.dailyBuildAt ? ` Next daily tickets built ${fmtDateTime(auto.dailyBuildAt)}.` : ''
  return `Automatic update every ${auto.minutes} min; ${last}${auto.nextAt ? `; next at ${fmtDateTime(auto.nextAt)}` : ''}.${daily}`
}

/** @param {{ onFinished?: () => void }} props */
function RefreshPanel({ onFinished }) {
  const load = useLoad(admin.refreshState)
  const act = useAction(load.reload)
  const running = load.data?.running
  // While a run is going, check every 5 s; when it ends, the job list and quality reload.
  useEffect(() => {
    if (!running) return undefined
    const t = setInterval(load.reload, 5000)
    return () => clearInterval(t)
  }, [running, load.reload])
  const lastEnd = load.data?.last?.endedAt
  useEffect(() => { if (lastEnd) onFinished?.() }, [lastEnd, onFinished])
  return (
    <Panel
      title="Refresh" id="admin-refresh"
      meta="Fetches today's slate, then settles finished matches: one run at a time, at most 3 per 10 minutes."
      actions={(
        <button type="button" className="btn" disabled={act.busy || Boolean(running) || load.data?.available === false}
          onClick={() => act.run(admin.refresh, 'Refresh started.')}>
          <RefreshCw {...ICON} size={14} /> Refresh now
        </button>
      )}
    >
      <Notice notice={act.notice} />
      <PanelBody load={load}>
        <p className="admin-line">
          {/* Only the Vercel deployment has no refresher: its schedules run the fetch and the
              settlement every hour (live 2026-12-14 this said only "cannot run the fetch"). */}
          {load.data?.available === false ? 'On this deployment the fetch and the settlement run on their hourly schedule, not from here. How recent they are is under Data quality.'
            : running ? `Running since ${fmtDateTime(running.startedAt)}.`
              : load.data?.last ? `Last ${load.data.last.by === 'auto' ? 'automatic' : 'manual'} run ${load.data.last.exitCode === 0 ? 'finished' : 'failed'} at ${fmtDateTime(load.data.last.endedAt)}${load.data.last.exitCode === 0 ? '' : ` (exit code ${load.data.last.exitCode})`}.`
                : 'No manual refresh since the server started.'}
        </p>
        {load.data?.auto && <p className="admin-line muted">{autoLine(load.data.auto)}</p>}
      </PanelBody>
    </Panel>
  )
}

/** @type {Record<string, string>} */
const SLO_WORD = { ok: 'Met', warn: 'Missed (look soon)', breach: 'Missed', unknown: 'Unknown', off: 'Off' }
/** @type {Record<string, 'won' | 'lost' | 'warn'>} */
const SLO_TONE = { ok: 'won', breach: 'lost', warn: 'warn', off: 'warn' }
const ageText = (/** @type {import('../lib/admin.js').SloObjective} */ o) => (o.count != null ? String(o.count) : o.days != null ? `${o.days} d` : o.minutes == null ? null : o.minutes < 120 ? `${o.minutes} min` : `${Math.round(o.minutes / 60)} h`)

/** The pipeline's objectives (M-34): each one's status in words, its measure and its target. */
/** @param {{ slo?: import('../lib/admin.js').SloReport | null }} props */
export function PipelineObjectives({ slo }) {
  if (!slo) return <p className="muted">Pipeline objectives are unavailable from this server.</p>
  /** @type {Array<[string, import('../lib/admin.js').SloObjective | null | undefined]>} */
  const all = [['Slate freshness', slo.objectives.slate], ['Matches listed', slo.objectives.matches], ['Settlement', slo.objectives.settlement], ['Backup', slo.objectives.backup], ['Model refit', slo.objectives.model]]
  const rows = all.flatMap(([label, o]) => (o ? [/** @type {[string, import('../lib/admin.js').SloObjective]} */ ([label, o])] : []))
  return (
    <dl className="figures" aria-label={`Pipeline objectives: ${SLO_WORD[slo.status] ?? slo.status}`}>
      {rows.map(([label, o]) => (
        <Figure key={label} label={label} tone={SLO_TONE[o.status]} value={`${SLO_WORD[o.status] ?? o.status}${ageText(o) ? ` · ${ageText(o)}` : ''}`} note={o.target ?? o.note} />
      ))}
    </dl>
  )
}

/** @param {{ load: Load<import('../lib/admin.js').Quality> }} props */
function QualityPanel({ load }) {
  const q = load.data
  return (
    <Panel title="Data quality" id="admin-quality" meta={q?.slateDate ? `Latest slate ${q.slateDate}, built ${fmtDateTime(q.generatedAt)}.` : null}>
      <PanelBody load={load} empty={{ when: q && !q.slateDate, title: 'No slate stored yet', body: 'Run the fetch to build one.' }}>
        {q && (
          <>
            <PipelineObjectives slo={q.slo} />
            <dl className="figures">
              <Figure label="Slate age" value={q.slateAgeMinutes == null ? '—' : q.slateAgeMinutes < 120 ? `${q.slateAgeMinutes} min` : `${Math.round(q.slateAgeMinutes / 60)} h`} />
              <Figure label="Matches" value={fmtInt(q.matches)} note={`${fmtInt(q.unlisted)} only from expert sources`} />
              <Figure label="Without a price" value={fmtInt(q.unpriced)} tone={q.unpriced ? 'warn' : undefined} />
              <Figure label="Without probabilities" value={fmtInt(q.withoutProbabilities)} />
              <Figure label="Without a prediction" value={fmtInt(q.withoutPredictions)} />
              <Figure label="Past matches without a result" value={fmtInt(q.unsettledPast)} note={`of ${fmtInt(q.pastMatches)} over ${q.retainedDays} retained ${q.retainedDays === 1 ? 'day' : 'days'}`} />
            </dl>
            {q.noResultSource != null && (
              <dl className="figures">
                <Figure label="Tipped, no result source" value={fmtInt(q.noResultSource)} tone={q.noResultSource ? 'warn' : undefined} note="48 h past kick-off; no source lists them, so they never settle" />
              </dl>
            )}
            {(q.coverageGaps?.length ?? 0) > 0 && (
              <ul className="admin-list" aria-label="Competitions without a result source">
                {(q.coverageGaps ?? []).map((g) => <li key={`${g.sport}|${g.competition}`}>{g.competition} ({g.sport}): {g.noSource} of {g.tipped} tipped</li>)}
              </ul>
            )}
            {q.sourcesWithProblems.length > 0 && (
              <ul className="admin-list">
                {q.sourcesWithProblems.map((s) => {
                  const { status, problem } = runView(s)
                  return <li key={s.id}><ProviderStatus status={status} /> {s.id}{problem ? `: ${problem}` : ''}</li>
                })}
              </ul>
            )}
          </>
        )}
      </PanelBody>
    </Panel>
  )
}

/** What each result source is called in a settle run's detail. */
const RESULT_SOURCE_NAMES = /** @type {Record<string, string>} */ ({
  oddsapi: 'The Odds API', overrides: 'manual overrides', footballdata: 'football-data.org', thesportsdb: 'TheSportsDB',
  openligadb: 'OpenLigaDB', soccervital: 'SoccerVital', statarea: 'Statarea',
})

/**
 * A settle run's totals (iteration 72): what it graded, where the final scores came from, and
 * what results validation refused or found in conflict.
 * @param {{ meta: import('../lib/admin.js').SettleJobMeta & { validation: import('../lib/admin.js').JobValidation } }} props
 */
function SettleDetail({ meta }) {
  const v = meta.validation
  const bySource = Object.entries(meta.sources ?? {}).filter(([, n]) => n > 0)
  const plural = (/** @type {number} */ n, /** @type {string} */ one, /** @type {string} */ many) => `${fmtInt(n)} ${n === 1 ? one : many}`
  return (
    <ul className="admin-list">
      <li>
        Settled {plural(meta.settled ?? 0, 'match', 'matches')} and backfilled per-tip grades on {plural(meta.backfilled ?? 0, 'match', 'matches')},
        {' '}over {plural(meta.days ?? 0, 'retained day', 'retained days')}, from {plural(meta.finals ?? 0, 'final score', 'final scores')}.
      </li>
      <li>Final scores by source: {bySource.length ? bySource.map(([id, n]) => `${RESULT_SOURCE_NAMES[id] ?? id} ${fmtInt(n)}`).join(', ') : 'none'}.</li>
      <li>
        <ProviderStatus status={v.rejected || v.conflicts ? 'degraded' : 'ok'} /> Results validation: {plural(v.rejected, 'score', 'scores')} refused,
        {' '}{plural(v.conflicts, 'disagreement', 'disagreements')} between sources.
        {v.reasons?.length ? <ul>{v.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul> : null}
      </li>
      {meta.sourceErrors ? <li><ProviderStatus status="error" /> {plural(meta.sourceErrors, 'result source', 'result sources')} failed (see the error column).</li> : null}
      {meta.archivedDays != null ? <li>Archived the graded predictions of {plural(meta.archivedDays, 'day', 'days')}.</li> : null}
    </ul>
  )
}

/** @param {{ job: import('../lib/admin.js').AdminJob }} props */
function JobRow({ job }) {
  const [open, setOpen] = useState(false)
  const [detail, setDetail] = useState(/** @type {(import('../lib/admin.js').AdminJobDetail & { loadError?: undefined }) | { loadError: string, meta?: undefined } | null} */ (null))
  const toggle = async () => {
    if (!open && !detail) {
      try { setDetail(await admin.job(job.id)) } catch (e) { setDetail({ loadError: e instanceof Error ? e.message : String(e) }) }
    }
    setOpen(!open)
  }
  const meta = detail?.meta ?? null
  const settle = meta?.validation ? { ...meta, validation: meta.validation, sources: /** @type {Record<string, number>} */ (meta.sources ?? {}) } : null
  const sources = settle ? [] : /** @type {Array<[string, import('../lib/admin.js').JobSourceReport]>} */ (Object.entries(meta?.sources ?? {}))
  return (
    <>
      <tr>
        <td>
          <button type="button" className="btn btn--ghost" aria-expanded={open} onClick={toggle} aria-label={`Details of the run at ${fmtDateTime(job.startedAt)}`}>
            {open ? <ChevronDown {...ICON} size={14} /> : <ChevronRight {...ICON} size={14} />} {fmtDateTime(job.startedAt)}
          </button>
        </td>
        <td>{job.type}</td>
        <td><span className={`job-status job-status--${job.status}`}>{job.status}</span></td>
        <td className="num">{job.durationMs == null ? '—' : `${(job.durationMs / 1000).toFixed(1)} s`}</td>
        <td>{job.error ?? ''}</td>
      </tr>
      {open && (
        <tr className="job-detail">
          <td colSpan={5}>
            {detail?.loadError ? <span role="alert">{detail.loadError}</span>
              : settle ? <SettleDetail meta={settle} />
              : sources.length ? (
                <ul className="admin-list">
                  {sources.map(([id, r]) => ({ id, r, ...runView(r) })).map(({ id, r, status, problem }) => (
                    <li key={id}><ProviderStatus status={status} /> {id}: {fmtInt(r.count)} items{r.retries ? `, ${r.retries} retries` : ''}{r.ms != null ? `, ${(r.ms / 1000).toFixed(1)} s` : ''}{problem ? ` (${problem})` : ''}</li>
                  ))}
                </ul>
              ) : <span className="muted">No per-source report on this run.</span>}
          </td>
        </tr>
      )}
    </>
  )
}

/** @param {{ reloadKey: number }} props */
function JobsPanel({ reloadKey }) {
  const [failures, setFailures] = useState(false)
  const fetchJobs = useCallback(() => admin.jobs({ failures }), [failures, reloadKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const load = useLoad(fetchJobs)
  return (
    <Panel
      title="Fetch runs" id="admin-jobs"
      actions={(
        <label className="admin-check">
          <input type="checkbox" checked={failures} onChange={(e) => setFailures(e.target.checked)} /> Failures only
        </label>
      )}
    >
      <PanelBody load={load} empty={{ when: load.data?.length === 0, title: failures ? 'No failed runs' : 'No runs recorded yet', body: failures ? null : 'Runs are recorded when the fetch can reach the database.' }}>
        <TableScroll className="table-scroll">
          <table className="data-table">
            <thead><tr><th scope="col">Started</th><th scope="col">Type</th><th scope="col">Status</th><th scope="col">Took</th><th scope="col">Error</th></tr></thead>
            <tbody>{(load.data ?? []).map((j) => <JobRow key={j.id} job={j} />)}</tbody>
          </table>
        </TableScroll>
      </PanelBody>
    </Panel>
  )
}

function UsersPanel() {
  const { user: me } = useAuth() ?? {}
  const load = useLoad(admin.users)
  const act = useAction(load.reload)
  const onBreak = (load.data ?? []).filter((u) => u.excludedUntil).length
  return (
    <Panel title="Users" id="admin-users" meta={`Disabling an account signs it out everywhere and blocks sign-in. You cannot change your own account.${onBreak ? ` ${onBreak === 1 ? 'One account is' : `${onBreak} accounts are`} on a self-exclusion break, which cannot be lifted early.` : ''}`}>
      <Notice notice={act.notice} />
      <PanelBody load={load} empty={{ when: load.data?.length === 0, title: 'No users yet' }}>
        <TableScroll className="table-scroll">
          <table className="data-table">
            <thead><tr><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Status</th><th scope="col">Two-step sign-in</th><th scope="col">Joined</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {(load.data ?? []).map((u) => {
                const self = u.id === me?.id
                return (
                  <tr key={u.id}>
                    <th scope="row">{u.email}{self && <span className="muted"> (you)</span>}</th>
                    <td>
                      <select aria-label={`Role of ${u.email}`} value={u.role} disabled={self || act.busy}
                        onChange={(e) => act.run(() => admin.updateUser(u.id, { role: e.target.value }), `${u.email} is now ${e.target.value === 'admin' ? 'an administrator' : 'a member'}.`)}>
                        <option value="user">Member</option>
                        <option value="admin">Administrator</option>
                      </select>
                    </td>
                    <td>{u.disabled ? 'Disabled' : u.excludedUntil ? `On a break until ${fmtDateTime(u.excludedUntil)}` : 'Active'}</td>
                    <td>{u.mfaEnabled ? 'On' : 'Off'}</td>
                    <td>{fmtDateTime(u.createdAt)}</td>
                    <td>
                      {!self && (
                        <button type="button" className="btn" disabled={act.busy}
                          onClick={() => act.run(() => admin.updateUser(u.id, { disabled: !u.disabled }), `${u.email} ${u.disabled ? 'enabled' : 'disabled and signed out'}.`)}>
                          {u.disabled ? 'Enable' : 'Disable'}
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </TableScroll>
      </PanelBody>
    </Panel>
  )
}

/** @typedef {{ enabled: boolean, model: string, rate: string, rounds: string }} SettingsForm */
/** @param {import('../lib/admin.js').AssistantSettings} s @returns {SettingsForm} */
const toForm = (s) => ({
  enabled: Boolean(s['assistant.enabled']), model: s['assistant.model'] ?? '',
  rate: s['assistant.ratePerMin'] == null ? '' : String(s['assistant.ratePerMin']),
  rounds: s['assistant.maxToolRounds'] == null ? '' : String(s['assistant.maxToolRounds']),
})
/** @param {SettingsForm} f */
const fromForm = (f) => ({
  'assistant.enabled': f.enabled, 'assistant.model': f.model.trim(),
  'assistant.ratePerMin': f.rate.trim() === '' ? null : Number(f.rate),
  'assistant.maxToolRounds': f.rounds.trim() === '' ? null : Number(f.rounds),
})

function SettingsPanel() {
  const load = useLoad(admin.settings)
  const [form, setForm] = useState(/** @type {SettingsForm | null} */ (null))
  const [seen, setSeen] = useState(/** @type {import('../lib/admin.js').AssistantSettings | null} */ (null))
  // A fresh load replaces the form (render-time switch, not an effect).
  if (load.data && load.data !== seen) {
    setSeen(load.data)
    setForm(toForm(load.data))
  }
  // The panel no longer names the model to visitors (AS-1), so this page says which one is in use.
  const [inUse, setInUse] = useState(/** @type {string | null} */ (null))
  useEffect(() => {
    const ctrl = new AbortController()
    assistantStatus({ signal: ctrl.signal }).then((ai) => { if (!ctrl.signal.aborted) setInUse(ai.configured ? ai.model ?? null : null) })
    return () => ctrl.abort()
  }, [load.data])
  const act = useAction(load.reload)
  const set = (/** @type {keyof SettingsForm} */ k) => (/** @type {import('react').ChangeEvent<HTMLInputElement>} */ e) => setForm((f) => (f && { ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  return (
    <Panel title="Assistant settings" id="admin-settings" meta="Used from the assistant's next question. Leave a field blank for the server's default.">
      <Notice notice={act.notice} />
      <PanelBody load={load}>
        {form && (
          <form className="admin-form" onSubmit={(e) => { e.preventDefault(); act.run(() => admin.saveSettings(fromForm(form)), 'Settings saved.') }}>
            <label className="admin-check"><input type="checkbox" checked={form.enabled} onChange={set('enabled')} /> Assistant on</label>
            <label>Model <input type="text" value={form.model} onChange={set('model')} placeholder={inUse && !load.data?.['assistant.model'] ? `Server default (${inUse})` : 'Server default'} maxLength={100} /></label>
            <label>Questions per minute, per visitor <input type="number" min={1} max={120} step={1} value={form.rate} onChange={set('rate')} placeholder="Default" /></label>
            <label>Action rounds per answer <input type="number" min={1} max={8} step={1} value={form.rounds} onChange={set('rounds')} placeholder="Default" /></label>
            <button type="submit" className="btn" disabled={act.busy}>Save settings</button>
          </form>
        )}
      </PanelBody>
    </Panel>
  )
}

function UsagePanel() {
  const load = useLoad(admin.usage)
  return (
    <Panel title="Assistant tool usage" id="admin-usage" meta="Every action the assistant has run, since counting began." actions={<button type="button" className="btn btn--ghost" onClick={load.reload}><RefreshCw {...ICON} size={14} /> Reload</button>}>
      <PanelBody load={load} empty={{ when: load.data?.length === 0, title: 'The assistant has not run any actions yet' }}>
        <TableScroll className="table-scroll">
          <table className="data-table">
            <thead><tr><th scope="col">Action</th><th scope="col">Calls</th><th scope="col">Failed</th></tr></thead>
            <tbody>
              {(load.data ?? []).map((u) => (
                <tr key={u.tool}><th scope="row"><code>{u.tool}</code></th><td className="num">{fmtInt(u.calls)}</td><td className="num">{fmtInt(u.errors)}</td></tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </PanelBody>
    </Panel>
  )
}

const yesNo = (/** @type {unknown} */ v) => (v ? 'yes' : 'no')
const settingValue = (/** @type {unknown} */ v) => (v === null || v === undefined || v === '' ? 'default' : String(v))

/** One audit entry as a sentence: what changed, from what to what (B-31-a). */
/** @param {import('../lib/admin.js').AuditEntry} e */
export function describeAudit(e) {
  const after = e.after ?? {}
  const changes = (/** @type {(key: string, value: unknown) => string} */ fmt) => Object.keys(after).map((k) => `${k} ${fmt(k, e.before?.[k])} → ${fmt(k, after[k])}`).join(', ')
  switch (e.action) {
    case 'refresh.start': return 'Started a data refresh'
    case 'source.update': return `Source ${e.target}: ${e.before?.enabled ? 'on' : 'off'} → ${e.after?.enabled ? 'on' : 'off'}`
    case 'user.update': return `${e.targetEmail ?? e.target}: ${changes((k, v) => (k === 'disabled' ? yesNo(v) : String(v)))}`
    case 'settings.update': return Object.keys(after).map((k) => `${k}: ${settingValue(e.before?.[k])} → ${settingValue(after[k])}`).join('; ')
    default: return e.action
  }
}

function AuditPanel() {
  const fetchAudit = useCallback(() => admin.audit(), [])
  const load = useLoad(fetchAudit)
  return (
    <Panel title="Admin changes" id="admin-audit" meta="The latest changes made in this console, newest first." actions={<button type="button" className="btn btn--ghost" onClick={load.reload}><RefreshCw {...ICON} size={14} /> Reload</button>}>
      <PanelBody load={load} empty={{ when: load.data?.length === 0, title: 'No admin changes recorded yet' }}>
        <TableScroll className="table-scroll">
          <table className="data-table">
            <thead><tr><th scope="col">When</th><th scope="col">Admin</th><th scope="col">Change</th></tr></thead>
            <tbody>
              {(load.data ?? []).map((e) => (
                <tr key={e.id}><td className="num">{fmtDateTime(e.at)}</td><td>{e.byEmail ?? e.by}</td><td>{describeAudit(e)}</td></tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </PanelBody>
    </Panel>
  )
}

/** @type {Array<[string, string]>} */
const LEGAL_PAGES = [['/privacy', 'Privacy'], ['/terms', 'Terms of use'], ['/cookies', 'Cookies and browser storage'], ['/paia', 'Access to information (PAIA manual)']]

/** The legal pages and what they still need (iteration 134). @param {{ go?: (path: string) => void }} props */
function LegalPanel({ go }) {
  const missing = missingDetails()
  return (
    <Panel title="Legal pages" id="admin-legal" meta={LEGAL_PUBLISHED ? 'Published: linked from the foot of every page.' : 'Drafts: only administrators can see them.'}>
      <ul className="prose-list">
        {LEGAL_PAGES.map(([path, label]) => (
          <li key={path}><a className="ext-link" href={path} onClick={go && ((e) => { e.preventDefault(); go(path) })}>{label}</a></li>
        ))}
      </ul>
      {/** @type {const} */ ([['owner', 'You still need to supply'], ['lawyer', 'Your lawyer still needs to supply']]).map(([who, title]) => {
        const items = missing.filter((d) => d.who === who)
        return items.length > 0 && (
          <div key={who}>
            <h3>{title}</h3>
            <ul className="prose-list">{items.map((d) => <li key={d.id}>{d.ask.charAt(0).toUpperCase() + d.ask.slice(1)}</li>)}</ul>
          </div>
        )
      })}
    </Panel>
  )
}

/** @param {{ go?: (path: string) => void }} props */
export default function Admin({ go }) {
  const quality = useLoad(admin.quality)
  const [runs, setRuns] = useState(0)
  const { reload: reloadQuality } = quality
  const onFinished = useCallback(() => { setRuns((n) => n + 1); reloadQuality() }, [reloadQuality])
  return (
    <div className="page page--admin">
      <RefreshPanel onFinished={onFinished} />
      <QualityPanel load={quality} />
      <SourcesPanel />
      <JobsPanel reloadKey={runs} />
      <UsersPanel />
      <div className="admin-grid">
        <SettingsPanel />
        <UsagePanel />
      </div>
      <AuditPanel />
      <LegalPanel go={go} />
    </div>
  )
}
