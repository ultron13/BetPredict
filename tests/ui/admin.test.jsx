// B11 UI: the admin console (TEST.md ADM-08). fetch is stubbed per "METHOD path".
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import Admin, { autoLine, PipelineObjectives } from '../../src/pages/Admin.jsx'
import App from '../../src/App.jsx'
import { AuthContext } from '../../src/hooks/useAuth.js'
import { authState } from './contexts.js'

const json = (body, status = 200) => new Response(body == null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const ME = { id: 'me', email: 'admin@example.com', role: 'admin', createdAt: '2026-12-01T10:00:00.000Z' }

const SOURCES = [
  { id: 'sm', name: 'SportsMole', kind: 'scrape', envVar: null, configured: true, enabled: true, lastRun: { status: 'ok', count: 12, jobId: 'j1' } },
  { id: 'oddsapi', name: 'The Odds API', kind: 'api', envVar: 'THE_ODDS_API_KEY', configured: false, enabled: false, lastRun: null },
]
const JOBS = [
  { id: 'j1', type: 'fetch', status: 'ok', startedAt: '2026-12-05T06:00:00.000Z', durationMs: 41200, error: null },
  { id: 'j2', type: 'fetch', status: 'error', startedAt: '2026-12-04T06:00:00.000Z', durationMs: 9000, error: 'sk: HTTP 503' },
]
const SLO = { status: 'warn', objectives: { slate: { status: 'ok', minutes: 35, target: 'built within 90 min' }, settlement: { status: 'warn', minutes: 150, target: 'a successful settle run within 90 min' }, model: { status: 'off', note: 'no published football model' } } }
const QUALITY = { slo: SLO, slateDate: '2026-12-05', generatedAt: '2026-12-05T06:01:00.000Z', slateAgeMinutes: 95, matches: 266, unpriced: 264, withoutProbabilities: 264, withoutPredictions: 224, unlisted: 42, unsettledPast: 3, pastMatches: 270, retainedDays: 2, noResultSource: 7, coverageGaps: [{ sport: 'football', competition: 'Scottish Premiership', tipped: 6, settled: 0, listed: 0, noSource: 6, noSourceFinal: 6, unchecked: 0 }], sourcesWithProblems: [{ id: 'sk', status: 'degraded', error: 'page may have changed' }] }
const USERS = [
  { id: 'me', email: 'admin@example.com', role: 'admin', disabled: false, mfaEnabled: true, createdAt: '2026-12-01T10:00:00.000Z' },
  { id: 'u2', email: 'ann@example.com', role: 'user', disabled: false, createdAt: '2026-12-02T10:00:00.000Z' },
  { id: 'u3', email: 'bo@example.com', role: 'user', disabled: false, excludedUntil: '2027-01-17T09:00:00.000Z', createdAt: '2026-12-03T10:00:00.000Z' },
]
const SETTINGS = { 'assistant.enabled': true, 'assistant.model': '', 'assistant.ratePerMin': null, 'assistant.maxToolRounds': null }
const USAGE = [{ tool: 'build_accumulator', calls: 7, errors: 1 }]
const AUDIT = [
  { id: 'a3', at: '2026-12-05T09:00:00.000Z', by: 'me', byEmail: 'admin@example.com', action: 'refresh.start', target: null, targetEmail: null, before: null, after: null },
  { id: 'a2', at: '2026-12-05T08:30:00.000Z', by: 'me', byEmail: 'admin@example.com', action: 'settings.update', target: null, targetEmail: null, before: { 'assistant.ratePerMin': null }, after: { 'assistant.ratePerMin': 7 } },
  { id: 'a1', at: '2026-12-05T08:00:00.000Z', by: 'gone', byEmail: null, action: 'user.update', target: 'u2', targetEmail: 'ann@example.com', before: { role: 'user', disabled: false }, after: { role: 'admin', disabled: true } },
  { id: 'a0', at: '2026-12-05T07:00:00.000Z', by: 'me', byEmail: 'admin@example.com', action: 'source.update', target: 'sm', targetEmail: null, before: { enabled: true }, after: { enabled: false } },
]

/** A stateful fake of /api/admin. Returns the fetch mock; `over` replaces handlers. */
function server(over = {}) {
  const state = { sources: structuredClone(SOURCES), users: structuredClone(USERS), settings: { ...SETTINGS }, running: null, last: null }
  const routes = {
    'GET /api/admin/sources': () => json(state.sources),
    'PUT /api/admin/sources/sm': (b) => { state.sources[0].enabled = b.enabled; return json({ id: 'sm', enabled: b.enabled }) },
    'GET /api/admin/jobs?limit=20': () => json(JOBS),
    'GET /api/admin/jobs?limit=20&failures=1': () => json(JOBS.filter((j) => j.status === 'error')),
    'GET /api/admin/jobs/j1': () => json({ ...JOBS[0], meta: { sources: { sm: { status: 'ok', count: 12, retries: 1, ms: 3100 }, sk: { status: 'degraded', count: 0, error: 'page may have changed' } } } }),
    'GET /api/admin/refresh': () => json({ available: true, running: state.running, last: state.last }),
    'POST /api/admin/refresh': () => { state.running = { startedAt: '2026-12-05T08:00:00.000Z', by: 'me' }; return json({ running: state.running }, 202) },
    'GET /api/admin/quality': () => json(QUALITY),
    'GET /api/admin/users': () => json(state.users),
    'PATCH /api/admin/users/u2': (b) => { Object.assign(state.users[1], b); return json(state.users[1]) },
    'GET /api/admin/settings': () => json(state.settings),
    'PUT /api/admin/settings': (b) => {
      if (/\s/.test(b['assistant.model'])) return json({ error: 'invalid_request', message: 'assistant.model: a model id (letters, digits and . / : @ - _ only)' }, 400)
      Object.assign(state.settings, b)
      return json(state.settings)
    },
    'GET /api/admin/usage': () => json(USAGE),
    'GET /api/admin/audit?limit=20': () => json(AUDIT),
    ...over,
  }
  const fn = vi.fn(async (url, opts = {}) => {
    const h = routes[`${opts.method || 'GET'} ${url}`]
    return h ? h(opts.body ? JSON.parse(opts.body) : undefined, opts) : json({ error: 'not_found' }, 404)
  })
  vi.stubGlobal('fetch', fn)
  return { fn, state }
}
const calls = (fn, method, path) => fn.mock.calls.filter(([u, o]) => (o?.method || 'GET') === method && u === path)
const renderAdmin = () => render(<AuthContext.Provider value={authState({ status: 'ready', user: ME })}><Admin /></AuthContext.Provider>)
const panel = (name) => screen.getByRole('region', { name })

beforeEach(() => { window.scrollTo = vi.fn() })
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('ADM-08 admin console', () => {
  it('renders every panel from its endpoint', async () => {
    server()
    renderAdmin()
    expect(await within(panel('Sources')).findByRole('rowheader', { name: /SportsMole/ })).toBeInTheDocument()
    expect(within(panel('Sources')).getByText(/needs THE_ODDS_API_KEY/)).toBeInTheDocument()
    expect(within(panel('Sources')).getByText('No run recorded')).toBeInTheDocument()
    const quality = panel('Data quality')
    expect(await within(quality).findByText('95 min')).toBeInTheDocument()
    expect(within(quality).getByText('224')).toBeInTheDocument()
    // M34-3: the pipeline objectives, status in words with the measure and the target
    expect(within(quality).getByLabelText('Pipeline objectives: Missed (look soon)')).toBeInTheDocument()
    expect(within(quality).getByText('Met · 35 min')).toBeInTheDocument()
    expect(within(quality).getByText('Missed (look soon) · 3 h')).toBeInTheDocument()
    // AD-1: "Off" stands out from the healthy figures
    expect(within(quality).getByText('Off').closest('.figure')).toHaveClass('figure--warn')
    expect(within(quality).getByText('Met · 35 min').closest('.figure')).toHaveClass('figure--won')
    expect(within(quality).getByText('no published football model')).toBeInTheDocument()
    expect(within(quality).getByText(/of 270 over 2 retained days/)).toBeInTheDocument()
    expect(within(quality).getByText(/sk: page may have changed/)).toBeInTheDocument()
    // IMP-03-10: tipped matches no result source lists, and where
    expect(within(quality).getByText('Tipped, no result source')).toBeInTheDocument()
    expect(within(quality).getByText(/Scottish Premiership \(football\): 6 of 6 tipped/)).toBeInTheDocument()
    expect(await within(panel('Fetch runs')).findByText('sk: HTTP 503')).toBeInTheDocument()
    expect(await within(panel('Users')).findByText('ann@example.com')).toBeInTheDocument()
    // B-31-b-2: who has two-step sign-in on
    const rows = within(panel('Users')).getAllByRole('row')
    expect(within(rows.find((r) => r.textContent.includes('admin@example.com'))).getByText('On')).toBeInTheDocument()
    expect(within(rows.find((r) => r.textContent.includes('ann@example.com'))).getByText('Off')).toBeInTheDocument()
    // Phase 4: an account on a self-exclusion break shows its end; nothing offers to lift it.
    const bo = rows.find((r) => r.textContent.includes('bo@example.com'))
    expect(within(bo).getByText(/^On a break until /)).toBeInTheDocument()
    expect(within(bo).queryByRole('button', { name: /lift|end break/i })).toBeNull()
    expect(within(panel('Users')).getByText(/One account is on a self-exclusion break, which cannot be lifted early/)).toBeInTheDocument()
    expect(await within(panel('Assistant tool usage')).findByText('build_accumulator')).toBeInTheDocument()
    expect(await within(panel('Refresh')).findByText('No manual refresh since the server started.')).toBeInTheDocument()
    expect(await within(panel('Assistant settings')).findByRole('checkbox', { name: 'Assistant on' })).toBeChecked()
  })

  it('names the coming days a source could not be read for, in Sources, Data quality and the run (iteration 142)', async () => {
    const run = { status: 'ok', count: 40, aheadFailed: ['2026-12-06', '2026-12-07'] }
    server({
      'GET /api/admin/sources': () => json([{ ...SOURCES[0], lastRun: run }]),
      'GET /api/admin/quality': () => json({ ...QUALITY, sourcesWithProblems: [{ id: 'sa', status: 'ok', error: null, aheadFailed: ['2026-12-06'] }] }),
      'GET /api/admin/jobs/j1': () => json({ ...JOBS[0], meta: { sources: { sa: { ...run, error: 'HTTP 503' }, sm: { status: 'ok', count: 12 } } } }),
    })
    renderAdmin()
    const both = 'Coming days not read: Sun 6 Dec, Mon 7 Dec'
    expect(await within(panel('Sources')).findByText(both)).toBeInTheDocument()
    expect(within(panel('Sources')).getByText('Partial')).toBeInTheDocument()
    expect(panel('Data quality')).toHaveTextContent('Partial sa: Coming days not read: Sun 6 Dec')
    await userEvent.click((await screen.findAllByRole('button', { name: /^Details of the run/ }))[0])
    const jobs = panel('Fetch runs')
    expect(await within(jobs).findByText(/40 items/)).toHaveTextContent(`(HTTP 503. ${both})`)
    expect(within(jobs).getByText(/12 items/)).not.toHaveTextContent('Coming days')
  })

  it('shows each panel\'s empty state', async () => {
    server({
      'GET /api/admin/sources': () => json([]),
      'GET /api/admin/jobs?limit=20': () => json([]),
      'GET /api/admin/jobs?limit=20&failures=1': () => json([]),
      'GET /api/admin/quality': () => json({ ...QUALITY, slateDate: null }),
      'GET /api/admin/users': () => json([]),
      'GET /api/admin/usage': () => json([]),
      'GET /api/admin/refresh': () => json({ available: false, running: null, last: null }),
    })
    renderAdmin()
    expect(await screen.findByText('No sources are registered')).toBeInTheDocument()
    expect(await screen.findByText('No runs recorded yet')).toBeInTheDocument()
    expect(await screen.findByText('No slate stored yet')).toBeInTheDocument()
    expect(await screen.findByText('No users yet')).toBeInTheDocument()
    expect(await screen.findByText('The assistant has not run any actions yet')).toBeInTheDocument()
    // On Vercel (no refresher) it says the schedules do it and where to see how recent they are.
    expect(await within(panel('Refresh')).findByText(/run on their hourly schedule, not from here\. How recent they are is under Data quality\./)).toBeInTheDocument()
    expect(within(panel('Refresh')).getByRole('button', { name: 'Refresh now' })).toBeDisabled()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Failures only' }))
    expect(await screen.findByText('No failed runs')).toBeInTheDocument()
  })

  it('a failing panel shows its error and retries; the others still load', async () => {
    let fail = true
    const { fn } = server({ 'GET /api/admin/usage': () => (fail ? json({ error: 'x', message: 'Usage is unavailable.' }, 500) : json(USAGE)) })
    renderAdmin()
    const usage = panel('Assistant tool usage')
    expect(await within(usage).findByRole('alert')).toHaveTextContent('Usage is unavailable.')
    expect(await within(panel('Users')).findByText('ann@example.com')).toBeInTheDocument()
    fail = false
    await userEvent.click(within(usage).getByRole('button', { name: 'Try again' }))
    expect(await within(usage).findByText('build_accumulator')).toBeInTheDocument()
    expect(calls(fn, 'GET', '/api/admin/usage')).toHaveLength(2)
  })

  it('the source switch calls its endpoint and reloads', async () => {
    const { fn } = server()
    renderAdmin()
    const sw = await screen.findByRole('button', { name: 'Turn off SportsMole' })
    expect(sw).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(sw)
    expect(await screen.findByRole('button', { name: 'Turn on SportsMole' })).toHaveAttribute('aria-pressed', 'false')
    expect(calls(fn, 'PUT', '/api/admin/sources/sm')[0][1].body).toBe('{"enabled":false}')
    expect(calls(fn, 'PUT', '/api/admin/sources/sm')[0][1].headers['X-Requested-With']).toBe('BetPredict')
    expect(screen.getByText('SportsMole turned off. It applies from the next run.')).toBeInTheDocument()
  })

  it('jobs: failures filter and per-run detail from GET /jobs/:id', async () => {
    const { fn } = server()
    renderAdmin()
    const jobs = panel('Fetch runs')
    await within(jobs).findByText('sk: HTTP 503')
    await userEvent.click(within(jobs).getAllByRole('button', { name: /Details of the run/ })[0])
    expect(await within(jobs).findByText(/sm: 12 items, 1 retries, 3.1 s/)).toBeInTheDocument()
    expect(within(jobs).getByText(/sk: 0 items \(page may have changed\)/)).toBeInTheDocument()
    expect(calls(fn, 'GET', '/api/admin/jobs/j1')).toHaveLength(1)
    await userEvent.click(within(jobs).getAllByRole('button', { name: /Details of the run/ })[0])
    expect(within(jobs).queryByText(/sm: 12 items/)).toBeNull()
    await userEvent.click(within(jobs).getByRole('checkbox', { name: 'Failures only' }))
    await waitFor(() => expect(within(jobs).getAllByRole('row')).toHaveLength(2))
    expect(calls(fn, 'GET', '/api/admin/jobs?limit=20&failures=1')).toHaveLength(1)
    // A run whose detail cannot load says so.
    await userEvent.click(within(jobs).getByRole('button', { name: /Details of the run/ }))
    expect(await within(jobs).findByRole('alert')).toBeInTheDocument()
  })

  // Iteration 72: a settle run's detail shows its totals and what results validation refused.
  it('jobs: a settle run shows what it graded, the scores by source and the validation totals', async () => {
    const settle = { id: 's1', type: 'settle', status: 'partial', startedAt: '2026-12-05T07:00:00.000Z', durationMs: 12000, error: 'thesportsdb 2026-12-05: HTTP 429' }
    server({
      'GET /api/admin/jobs?limit=20': () => json([settle]),
      'GET /api/admin/jobs/s1': () => json({ ...settle, meta: {
        settled: 1, backfilled: 3, days: 2, finals: 14,
        sources: { oddsapi: 9, overrides: 0, footballdata: 5, thesportsdb: 0, openligadb: 0, soccervital: 0, statarea: 0 },
        validation: { rejected: 2, conflicts: 1, reasons: ['Arsenal v Chelsea: score 99-0 is not a football score'] },
        sourceErrors: 1, archivedDays: 2,
      } }),
    })
    renderAdmin()
    const jobs = panel('Fetch runs')
    await userEvent.click(await within(jobs).findByRole('button', { name: /Details of the run/ }))
    expect(await within(jobs).findByText(/Settled 1 match and backfilled per-tip grades on 3 matches, over 2 retained days, from 14 final scores/)).toBeInTheDocument()
    expect(within(jobs).getByText('Final scores by source: The Odds API 9, football-data.org 5.')).toBeInTheDocument()
    expect(within(jobs).getByText(/Results validation: 2 scores refused, 1 disagreement between sources/)).toBeInTheDocument()
    expect(within(jobs).getByText('Arsenal v Chelsea: score 99-0 is not a football score')).toBeInTheDocument()
    expect(within(jobs).getByText(/1 result source failed/)).toBeInTheDocument()
    expect(within(jobs).getByText('Archived the graded predictions of 2 days.')).toBeInTheDocument()
    expect(within(jobs).queryByText('No per-source report on this run.')).toBeNull()
  })

  it('refresh: starts a run, shows it running, and reports 409 and 429 messages', async () => {
    const { fn, state } = server()
    renderAdmin()
    const p = panel('Refresh')
    await within(p).findByText('No manual refresh since the server started.')
    await userEvent.click(within(p).getByRole('button', { name: 'Refresh now' }))
    expect(await within(p).findByText(/Running since/)).toBeInTheDocument()
    expect(within(p).getByText('Refresh started.')).toBeInTheDocument()
    expect(within(p).getByRole('button', { name: 'Refresh now' })).toBeDisabled()
    expect(calls(fn, 'POST', '/api/admin/refresh')).toHaveLength(1)
    // The run ends: the panel reports it, and the job list and quality reload.
    state.running = null
    state.last = { startedAt: '2026-12-05T08:00:00.000Z', endedAt: '2026-12-05T08:01:00.000Z', exitCode: 1 }
    await waitFor(() => expect(within(p).getByText(/Last manual run failed .* \(exit code 1\)/)).toBeInTheDocument(), { timeout: 7000 })
    await waitFor(() => expect(calls(fn, 'GET', '/api/admin/jobs?limit=20').length).toBeGreaterThan(1))
    expect(calls(fn, 'GET', '/api/admin/quality').length).toBeGreaterThan(1)
  }, 10000)

  it('refresh errors from the server are shown', async () => {
    server({ 'POST /api/admin/refresh': () => json({ error: 'rate_limited', message: 'Too many refreshes. Wait a few minutes.' }, 429) })
    renderAdmin()
    const p = panel('Refresh')
    await within(p).findByText('No manual refresh since the server started.')
    await userEvent.click(within(p).getByRole('button', { name: 'Refresh now' }))
    expect(await within(p).findByRole('alert')).toHaveTextContent('Too many refreshes. Wait a few minutes.')
  })

  it('users: change a role and disable; the admin\'s own row has no controls', async () => {
    const { fn } = server()
    renderAdmin()
    const p = panel('Users')
    await within(p).findByText('ann@example.com')
    expect(within(p).getByRole('combobox', { name: 'Role of admin@example.com' })).toBeDisabled()
    expect(within(p).getAllByRole('button')).toHaveLength(2) // Ann's and Bo's Disable, none on the admin's own row
    const annRow = () => within(p).getAllByRole('row').find((r) => r.textContent.includes('ann@example.com'))
    await userEvent.selectOptions(within(p).getByRole('combobox', { name: 'Role of ann@example.com' }), 'admin')
    expect(await within(p).findByText('ann@example.com is now an administrator.')).toBeInTheDocument()
    expect(JSON.parse(calls(fn, 'PATCH', '/api/admin/users/u2')[0][1].body)).toEqual({ role: 'admin' })
    await userEvent.click(within(annRow()).getByRole('button', { name: 'Disable' }))
    expect(await within(p).findByRole('button', { name: 'Enable' })).toBeInTheDocument()
    expect(within(annRow()).getByText('Disabled')).toBeInTheDocument()
    expect(JSON.parse(calls(fn, 'PATCH', '/api/admin/users/u2')[1][1].body)).toEqual({ disabled: true })
  })

  it('settings: saves the form, blank fields as the default, and shows a validation error', async () => {
    const { fn } = server()
    renderAdmin()
    const p = panel('Assistant settings')
    const model = await within(p).findByRole('textbox', { name: 'Model' })
    await userEvent.type(model, 'other model')
    await userEvent.click(within(p).getByRole('button', { name: 'Save settings' }))
    expect(await within(p).findByRole('alert')).toHaveTextContent(/a model id/)
    await userEvent.clear(model)
    await userEvent.type(model, 'other/model')
    // The browser enforces the ranges too.
    expect(within(p).getByRole('spinbutton', { name: 'Action rounds per answer' })).toHaveAttribute('max', '8')
    await userEvent.type(within(p).getByRole('spinbutton', { name: 'Action rounds per answer' }), '3')
    await userEvent.click(within(p).getByRole('checkbox', { name: 'Assistant on' }))
    await userEvent.click(within(p).getByRole('button', { name: 'Save settings' }))
    expect(await within(p).findByText('Settings saved.')).toBeInTheDocument()
    expect(JSON.parse(calls(fn, 'PUT', '/api/admin/settings').at(-1)[1].body)).toEqual({ 'assistant.enabled': false, 'assistant.model': 'other/model', 'assistant.ratePerMin': null, 'assistant.maxToolRounds': 3 })
    await waitFor(() => expect(within(p).getByRole('checkbox', { name: 'Assistant on' })).not.toBeChecked())
    expect(within(p).getByRole('spinbutton', { name: 'Action rounds per answer' })).toHaveValue(3)
  })

  it('AS-1: with no model set, the settings name the server\'s default (the panel no longer shows it)', async () => {
    const { fn } = server()
    const routed = /** @type {(...a: unknown[]) => Promise<unknown>} */ (fn.getMockImplementation())
    fn.mockImplementation(async (...a) => (a[0] === '/api/assistant' ? json({ configured: true, model: 'some/default' }) : routed(...a)))
    renderAdmin()
    expect(await within(panel('Assistant settings')).findByPlaceholderText('Server default (some/default)')).toBeInTheDocument()
  })

  it('usage reloads on demand', async () => {
    const { fn } = server()
    renderAdmin()
    const p = panel('Assistant tool usage')
    await within(p).findByText('build_accumulator')
    await userEvent.click(within(p).getByRole('button', { name: 'Reload' }))
    await waitFor(() => expect(calls(fn, 'GET', '/api/admin/usage')).toHaveLength(2))
  })
})

describe('B-31-a admin changes panel', () => {
  it('lists who changed what, with the values before and after', async () => {
    server()
    renderAdmin()
    const p = panel('Admin changes')
    const rows = await within(p).findAllByRole('row')
    const text = rows.slice(1).map((r) => r.textContent)
    expect(text).toHaveLength(4)
    expect(text[0]).toMatch(/admin@example\.com.*Started a data refresh/)
    expect(text[1]).toMatch(/assistant\.ratePerMin: default → 7/)
    expect(text[2]).toMatch(/gone.*ann@example\.com: role user → admin, disabled no → yes/) // a deleted admin shows as an id
    expect(text[3]).toMatch(/Source sm: on → off/)
  })

  it('has an empty state and a reload', async () => {
    let rows = []
    const { fn } = server({ 'GET /api/admin/audit?limit=20': () => json(rows) })
    renderAdmin()
    expect(await within(panel('Admin changes')).findByText('No admin changes recorded yet')).toBeInTheDocument()
    rows = AUDIT
    await userEvent.click(within(panel('Admin changes')).getByRole('button', { name: 'Reload' }))
    expect(await within(panel('Admin changes')).findByText(/Started a data refresh/)).toBeInTheDocument()
    expect(calls(fn, 'GET', '/api/admin/audit?limit=20')).toHaveLength(2)
  })

  it('shows a load failure with the server message, and tries again', async () => {
    let fail = true
    server({ 'GET /api/admin/audit?limit=20': () => (fail ? json({ error: 'x', message: 'Audit is unavailable.' }, 500) : json(AUDIT)) })
    renderAdmin()
    const p = panel('Admin changes')
    expect(await within(p).findByRole('alert')).toHaveTextContent('Audit is unavailable.')
    fail = false
    await userEvent.click(within(p).getByRole('button', { name: 'Try again' }))
    expect(await within(p).findByText(/Started a data refresh/)).toBeInTheDocument()
  })
})

describe('ADM-08 the /admin route', () => {
  /** The admin fake plus the app's own endpoints; the slate API is down on purpose. */
  function appServer(user) {
    const { fn } = server({ 'GET /api/auth/session': () => (user ? json({ user }) : json({ error: 'unauthenticated' }, 401)) })
    const admin = fn.getMockImplementation()
    fn.mockImplementation(async (url, opts) => (String(url).startsWith('/api/admin') || String(url) === '/api/auth/session' ? admin(url, opts) : json({ error: 'down' }, 503)))
    return fn
  }
  const nav = () => screen.getByRole('complementary', { name: 'Main navigation' })

  it('an admin sees the link and the console, even when the slate cannot load', async () => {
    appServer(ME)
    window.history.replaceState(null, '', '/admin')
    render(<App />)
    expect(await within(nav()).findByRole('link', { name: 'Admin' })).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'Sources' })).toBeInTheDocument()
  })

  it('ADMIN_REQUIRE_MFA on: an admin without two-step sign-in is told to turn it on, and no admin call is made', async () => {
    const fn = appServer({ ...ME, adminMfaRequired: true })
    window.history.replaceState(null, '', '/admin')
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Turn on two-step sign-in' })).toBeInTheDocument()
    expect(screen.getByText(/Administrators must use two-step sign-in/)).toBeInTheDocument()
    expect(within(nav()).getByRole('link', { name: 'Admin' })).toBeInTheDocument() // still listed: the page explains what to do
    expect(fn.mock.calls.some(([u]) => String(u).startsWith('/api/admin'))).toBe(false)
  })

  it('a member and a visitor get no link and an "Administrators only" page', async () => {
    const fn = appServer({ ...ME, role: 'user' })
    window.history.replaceState(null, '', '/admin')
    const { unmount } = render(<App />)
    expect(await screen.findByText('Your account does not have access to this page.')).toBeInTheDocument()
    expect(within(nav()).queryByRole('link', { name: 'Admin' })).toBeNull()
    expect(fn.mock.calls.some(([u]) => String(u).startsWith('/api/admin'))).toBe(false)
    unmount()
    appServer(null)
    window.history.replaceState(null, '', '/admin')
    render(<App />)
    expect(await screen.findByText('Sign in with an administrator account to open this page.')).toBeInTheDocument()
  })
})

describe('FRESH-04 the automatic updater in the Refresh panel', () => {
  it('describes off, never run, failed, skipped and successful states', () => {
    expect(autoLine({ enabled: false })).toBe('Automatic update is off (AUTO_UPDATE_MINUTES=0).')
    expect(autoLine({ enabled: true, minutes: 60, lastTick: null, nextAt: null })).toBe('Automatic update every 60 min; no check yet.')
    expect(autoLine({ enabled: true, minutes: 60, lastTick: { at: '2026-12-07T10:00:00Z', ran: false, error: 'redis down' } })).toMatch(/last check failed at .*: redis down\.$/)
    expect(autoLine({ enabled: true, minutes: 60, lastTick: { at: '2026-12-07T10:00:00Z', ran: false, reason: 'locked' } })).toMatch(/skipped \(locked\)/)
    expect(autoLine({ enabled: true, minutes: 30, lastTick: { at: '2026-12-07T10:00:00Z', ran: true, steps: ['fetch', 'settle'] }, nextAt: '2026-12-07T10:30:00Z' })).toMatch(/every 30 min; last run \(fetch \+ settle\) at .*; next at .*\.$/)
  })
})

describe('IMP-11 the Refresh panel names the next daily ticket build', () => {
  it('IMP-11-8 adds "daily tickets built at <time>" when the API reports it', () => {
    const at = '2026-12-07T22:01:00Z'
    const when = new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    expect(autoLine({ enabled: true, minutes: 60, lastTick: null, nextAt: null, dailyBuildAt: at })).toBe(`Automatic update every 60 min; no check yet. Next daily tickets built ${when}.`)
  })
})

describe('PipelineObjectives (M34-3)', () => {
  it('says so when the server reports no objectives, and shows days for the model', () => {
    const { rerender } = render(<PipelineObjectives slo={null} />)
    expect(screen.getByText(/Pipeline objectives are unavailable/)).toBeInTheDocument()
    rerender(<PipelineObjectives slo={{ status: 'breach', objectives: { slate: { status: 'breach', minutes: 300 }, matches: { status: 'breach', count: 0, target: 'at least 10 matches on the latest slate' }, settlement: { status: 'unknown', note: 'job records unavailable' }, backup: { status: 'ok', minutes: 1200, target: 'a successful backup within 26 h' }, model: { status: 'warn', days: 12, target: 'refitted within 10 days' } } }} />)
    expect(screen.getByText('Missed · 5 h')).toBeInTheDocument()
    expect(screen.getByText('Missed · 0')).toBeInTheDocument()
    expect(screen.getByText('Unknown')).toBeInTheDocument()
    expect(screen.getByText('Missed (look soon) · 12 d')).toBeInTheDocument()
    // S10-3: the backup objective, in hours
    expect(screen.getByText('Met · 20 h')).toBeInTheDocument()
    expect(screen.getByText('a successful backup within 26 h')).toBeInTheDocument()
  })
})
