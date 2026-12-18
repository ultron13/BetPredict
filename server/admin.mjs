// Admin API (backlog B11), mounted at /api/admin behind requireAdmin (401 signed out,
// 403 for other users). Every change is a non-GET request, so the CSRF guard applies.
//
//   GET   /sources            registry + enabled flag + the last fetch's report per source
//   PUT   /sources/:id        { enabled } → stored in the sources.disabled setting (next run)
//   GET   /jobs               ?failures=1&limit=N  fetch-job records, newest first
//   GET   /jobs/:id
//   GET   /refresh            { available, running, last, auto } (auto: the automatic updater's status)
//   POST  /refresh            202 { running } | 409 refresh_running | 429 (rate limited)
//   GET   /quality            data-quality counts for the latest slate and retained days
//   GET   /users              users with role and disabled flag
//   PATCH /users/:id          { role?, disabled? }; disabling revokes the user's sessions
//   GET   /settings           the assistant settings
//   PUT   /settings           { 'assistant.model'?, 'assistant.enabled'?, 'assistant.ratePerMin'?, 'assistant.maxToolRounds'? }
//   GET   /usage              assistant tool-usage counters
import express from 'express'
import { noIdempotency } from './idempotency.mjs'
import { settlementCoverage } from '../shared/coverage.mjs'
import { rateLimit } from 'express-rate-limit'
import { SOURCES, SOURCE_IDS } from '../shared/sources.mjs'
import { DbError, SETTINGS } from '../scripts/lib/db.mjs'

export const ADMIN_SETTINGS = ['assistant.enabled', 'assistant.model', 'assistant.ratePerMin', 'assistant.maxToolRounds']

const adminUser = (u) => ({ id: u.id, email: u.email, role: u.role, disabled: Boolean(u.disabled), mfaEnabled: Boolean(u.mfa?.enabledAt), createdAt: u.createdAt, updatedAt: u.updatedAt })

/** Data quality of the retained slates (ADM-05). Counts only; nothing is estimated. */
export function dataQuality({ dates = [], slates = [] }, now = new Date()) {
  const coverage = settlementCoverage(slates.filter(Boolean), now)
  const latest = slates.find((s) => s?.slateDate === dates[0]) ?? null
  const today = now.toISOString().slice(0, 10)
  const matchesOf = (s) => (s?.sports ?? []).flatMap((sp) => sp.matches ?? [])
  const ms = matchesOf(latest)
  const priced = (m) => (m.tips ?? []).some((t) => Number.isFinite(t.odds))
  // Earlier days' matches still without a result: no final score was matched to them.
  const past = slates.filter((s) => s && s.slateDate < today)
  const unsettledPast = past.reduce((n, s) => n + matchesOf(s).filter((m) => !m.result).length, 0)
  const pastTotal = past.reduce((n, s) => n + matchesOf(s).length, 0)
  const providers = latest?.ingest?.providers ?? {}
  return {
    slateDate: latest?.slateDate ?? null,
    generatedAt: latest?.generatedAt ?? null,
    slateAgeMinutes: latest?.generatedAt ? Math.max(0, Math.round((now.getTime() - Date.parse(latest.generatedAt)) / 60_000)) : null,
    matches: ms.length,
    unpriced: ms.filter((m) => !priced(m)).length,
    withoutProbabilities: ms.filter((m) => !m.probs).length,
    // Retired placeholder model tips are not predictions (the board shows "No prediction").
    withoutPredictions: ms.filter((m) => !(m.tips ?? []).some((t) => !t.retired)).length,
    unlisted: ms.filter((m) => m.link && !String(m.link).includes('bettingexpert')).length,
    unsettledPast,
    pastMatches: pastTotal,
    retainedDays: dates.length,
    // I-03: tipped matches no result source lists (48 h past kick-off), and where.
    noResultSource: coverage.totals.noSourceFinal,
    coverageGaps: coverage.rows.filter((r) => r.noSource > 0),
    sourcesWithProblems: Object.entries(providers).filter(([, r]) => ['error', 'degraded', 'partial'].includes(r?.status)).map(([id, r]) => ({ id, status: r.status, error: r.error ?? null })),
  }
}

export function adminRouter({ getDb, requireAdmin, loadRetained, readSlo = async () => null, refresher, autoUpdater = null, refreshLimitPerWindow = 3, refreshWindowMs = 10 * 60_000, log = (..._args) => {}, sharedStore = (/** @type {string} */ _name) => ({}), onSettingsChanged = () => {}, idempotent = noIdempotency }) {
  const r = express.Router()
  const route = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next)
  r.use(requireAdmin, express.json({ limit: '4kb' }), idempotent)

  // B-31-a: every change an admin makes is kept in the database's audit trail. If the trail
  // cannot be written the change still stands, and the whole entry goes to the error log.
  const audit = async (req, entry) => {
    const e = { by: req.user.id, ...entry }
    try {
      await (await getDb()).recordAdminAction(e)
    } catch (err) {
      log('error', 'admin_audit_failed', { entry: e, error: err instanceof Error ? err.message : String(err) })
    }
  }
  const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, k === 'disabled' ? Boolean(o?.[k]) : o?.[k] ?? null]))
  r.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
  const bad = (res, message) => res.status(400).json({ error: 'invalid_request', message })

  r.get('/sources', route(async (_req, res) => {
    const db = await getDb()
    const disabled = new Set((await db.getSettings())['sources.disabled'])
    const last = (await db.listJobs(20)).find((j) => j.type === 'fetch' && j.status !== 'running') ?? null
    res.json(SOURCES.map((s) => ({
      id: s.id, name: s.name, role: s.role, kind: s.kind, sports: s.sports, url: s.url, robots: s.robots, terms: s.terms,
      envVar: s.envVar, configured: !s.envVar || Boolean(process.env[s.envVar]), enabled: !disabled.has(s.id),
      lastRun: last?.meta?.sources?.[s.id] ? { ...last.meta.sources[s.id], jobId: last.id, at: last.startedAt } : null,
    })))
  }))
  r.put('/sources/:id', route(async (req, res) => {
    if (!SOURCE_IDS.includes(req.params.id)) return res.status(404).json({ error: 'not_found' })
    if (typeof req.body?.enabled !== 'boolean') return bad(res, 'enabled must be true or false')
    const db = await getDb()
    const off = new Set((await db.getSettings())['sources.disabled'])
    const wasEnabled = !off.has(req.params.id)
    if (req.body.enabled) off.delete(req.params.id)
    else off.add(req.params.id)
    await db.setSetting('sources.disabled', [...off].sort())
    log('info', 'admin_source_toggled', { by: req.user.id, source: req.params.id, enabled: req.body.enabled })
    await audit(req, { action: 'source.update', target: req.params.id, before: { enabled: wasEnabled }, after: { enabled: req.body.enabled } })
    res.json({ id: req.params.id, enabled: req.body.enabled })
  }))

  r.get('/jobs', route(async (req, res) => {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 200)
    res.json(await (await getDb()).listJobs(limit, { failures: req.query.failures === '1' }))
  }))
  r.get('/jobs/:id', route(async (req, res) => {
    const job = await (await getDb()).getJob(req.params.id)
    if (!job) return res.status(404).json({ error: 'not_found' })
    res.json(job)
  }))

  const refreshLimit = rateLimit({
    windowMs: refreshWindowMs, limit: refreshLimitPerWindow, standardHeaders: 'draft-7', legacyHeaders: false, ...sharedStore('refresh'),
    keyGenerator: (req) => `admin:${req.user.id}`,
    handler: (_req, res) => res.status(429).json({ error: 'rate_limited', message: 'Too many refreshes. Wait a few minutes.' }),
  })
  r.get('/refresh', (_req, res) => res.json({ available: Boolean(refresher), running: refresher?.running() ?? null, last: refresher?.last() ?? null, auto: autoUpdater?.status() ?? null }))
  r.post('/refresh', refreshLimit, route(async (req, res) => {
    if (!refresher) return res.status(503).json({ error: 'refresh_unavailable', message: 'This server cannot run the fetch.' })
    const run = refresher.start(req.user.id)
    if (!run) return res.status(409).json({ error: 'refresh_running', running: refresher.running() })
    log('info', 'admin_refresh', { by: req.user.id })
    await audit(req, { action: 'refresh.start' })
    res.status(202).json({ running: run })
  }))

  r.get('/quality', route(async (_req, res) => {
    let slo = null
    try { slo = await readSlo() } catch { /* shown as unavailable */ }
    res.json({ ...dataQuality(await loadRetained()), slo })
  }))

  r.get('/users', route(async (_req, res) => {
    res.json((await (await getDb()).listUsers()).map(adminUser))
  }))
  r.patch('/users/:id', route(async (req, res) => {
    const { role, disabled } = req.body ?? {}
    if (role === undefined && disabled === undefined) return bad(res, 'nothing to change: give role and/or disabled')
    // An admin cannot lock themselves out (demote or disable their own account).
    if (req.params.id === req.user.id) return res.status(400).json({ error: 'self_change', message: 'You cannot change your own role or disable your own account.' })
    const db = await getDb()
    const fields = [...(role !== undefined ? ['role'] : []), ...(disabled !== undefined ? ['disabled'] : [])]
    const before = await db.getUser(req.params.id)
    let user
    try {
      user = await db.updateUser(req.params.id, { ...(role !== undefined ? { role } : {}), ...(disabled !== undefined ? { disabled } : {}) })
    } catch (e) {
      if (e instanceof DbError && e.code === 'invalid') return bad(res, e.message)
      throw e
    }
    if (!user) return res.status(404).json({ error: 'not_found' })
    log('info', 'admin_user_changed', { by: req.user.id, user: user.id, role, disabled })
    await audit(req, { action: 'user.update', target: user.id, before: pick(before, fields), after: pick(user, fields) })
    res.json(adminUser(user))
  }))

  r.get('/settings', route(async (_req, res) => {
    const all = await (await getDb()).getSettings()
    res.json(Object.fromEntries(ADMIN_SETTINGS.map((k) => [k, all[k]])))
  }))
  r.put('/settings', route(async (req, res) => {
    const body = req.body ?? {}
    const keys = Object.keys(body)
    if (!keys.length) return bad(res, 'no settings given')
    const unknown = keys.filter((k) => !ADMIN_SETTINGS.includes(k))
    if (unknown.length) return bad(res, `unknown setting ${unknown[0]}`)
    const db = await getDb()
    // Validate everything first, so a bad value changes nothing.
    for (const k of keys) {
      const def = SETTINGS[k]
      const v = body[k]
      const ok = (v === null && def.nullable) || (def.type === 'boolean' ? typeof v === 'boolean'
        : def.type === 'string' ? typeof v === 'string' && v.length <= def.max && /^[\w./:@-]*$/.test(v)
          : Number.isInteger(v) && v >= def.min && v <= def.max)
      if (!ok) return bad(res, `${k}: ${def.type === 'number' ? `a whole number from ${def.min} to ${def.max}${def.nullable ? ', or null for the default' : ''}` : def.type === 'string' ? 'a model id (letters, digits and . / : @ - _ only)' : 'true or false'}`)
    }
    const prev = await db.getSettings()
    let next
    for (const k of keys) next = await db.setSetting(k, body[k])
    onSettingsChanged() // the assistant reads the new values on its next request
    log('info', 'admin_settings_changed', { by: req.user.id, keys })
    await audit(req, { action: 'settings.update', target: null, before: pick(prev, keys), after: pick(next, keys) })
    res.json(Object.fromEntries(ADMIN_SETTINGS.map((k) => [k, next[k]])))
  }))

  r.get('/audit', route(async (req, res) => {
    const n = Number.parseInt(String(req.query.limit ?? ''), 10)
    const limit = Number.isNaN(n) ? 50 : Math.min(Math.max(n, 1), 200)
    const db = await getDb()
    // Names are resolved now, from the current users: the trail stores ids only, so a deleted
    // user's email is not kept in it.
    const [entries, users] = await Promise.all([db.listAdminActions(limit), db.listUsers()])
    const email = new Map(users.map((u) => [u.id, u.email]))
    res.set('Cache-Control', 'no-store').json(entries.map((e) => ({
      ...e,
      byEmail: email.get(e.by) ?? null,
      targetEmail: e.action === 'user.update' ? email.get(e.target) ?? null : null,
    })))
  }))

  r.get('/usage', route(async (_req, res) => {
    res.json(await (await getDb()).toolUsage())
  }))
  return r
}
