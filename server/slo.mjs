// Pipeline service-level objectives (M-34; Google SRE book ch. 4 and 6, docs/research/
// BOOKS_RESEARCH.md): a few symptoms a user would notice, each with an explicit target.
//
//   slate       how long ago the latest slate was built. Fetches run hourly (Vercel schedule
//               `1 * * * *`); a run that finds the slate fresh is skipped, so the slate's own
//               build time is the measure, not the job log.
//   matches     how many matches the latest slate lists. A build can be on time and empty (live
//               2026-12-25: "ok" all day with none). None is a breach; under ten, look soon.
//   settlement  how long ago a settle run last succeeded (job `cron:settle`, hourly at :31; where the server updates itself, `settle`).
//   backup      how long ago the daily backup (job `cron:backup`, 04:15 local) last succeeded
//               (S-10). Only where a backup is scheduled (the Blob store is connected); elsewhere
//               "off", like the model. Missed too while the newest copy lacks most accounts of the last
//               good one: the database was probably emptied (iteration 216).
//   model       how old the published football model's fit is. The gate (M-12) turns a league
//               off after 14 days; a weekly refit keeps it well inside that. No file is "off",
//               not a breach: the model is optional.
//
// Each objective is ok, warn (the target is missed: look soon) or breach (users see stale or
// missing data), or unknown when it cannot be measured. The overall status is the worst one.
// /api/health reports them without changing its own status code, which stays about Redis, so
// a stale pipeline never fails a deploy's health check.

export const SLO_TARGETS = {
  slate: { okMinutes: 90, warnMinutes: 240 },
  matches: { okCount: 10, warnCount: 1 },
  settlement: { okMinutes: 90, warnMinutes: 240 },
  model: { okDays: 10, warnDays: 14 },
  backup: { okHours: 26, warnHours: 50 },
}

/** @type {Record<string, number>} */
const RANK = { ok: 0, off: 0, unknown: 1, warn: 2, breach: 3 }
/** @param {number} v @param {number} ok @param {number} warn */
const grade = (v, ok, warn) => (v <= ok ? 'ok' : v <= warn ? 'warn' : 'breach')
/** @param {string | null | undefined} iso @param {number} now */
const minutesSince = (iso, now) => {
  const t = Date.parse(iso ?? '')
  return Number.isFinite(t) ? Math.max(0, Math.round((now - t) / 60_000)) : null
}

/** @typedef {{ type?: string, status?: string, finishedAt?: string | null, meta?: Record<string, unknown> } | null | undefined} JobRecord */

/**
 * The newest successful job of `type` among the records, in any order.
 * @param {JobRecord[]} jobs @param {string} type @param {string[]} [done] the statuses that count as success
 */
const lastOk = (jobs, type, done = ['ok']) => {
  /** @type {{ finishedAt: string, meta?: Record<string, unknown> } | null} */
  let best = null
  for (const j of jobs) {
    if (j?.type !== type || !done.includes(String(j.status)) || !j.finishedAt || !Number.isFinite(Date.parse(j.finishedAt))) continue
    if (!best || Date.parse(j.finishedAt) > Date.parse(best.finishedAt)) best = { ...j, finishedAt: j.finishedAt }
  }
  return best
}

/**
 * The objectives from what the server can read cheaply: the latest slate's build time and match count, job
 * records (the last success of each type plus recent jobs, any order), the loaded model file
 * (or null), and whether a backup is scheduled here.
 * @param {{ slateGeneratedAt?: string | null, slateMatches?: number | null, jobs?: JobRecord[] | null, model?: { divisions?: Record<string, { fitDate?: string }> } | null, backups?: boolean, now?: number }} [input]
 */
export function pipelineSlo({ slateGeneratedAt = null, slateMatches = null, jobs = null, model = null, backups = false, now = Date.now() } = {}) {
  const t = SLO_TARGETS
  const slateAge = minutesSince(slateGeneratedAt, now)
  const slate = slateAge == null
    ? { status: 'unknown', note: 'no slate stored' }
    : { status: grade(slateAge, t.slate.okMinutes, t.slate.warnMinutes), minutes: slateAge, target: `built within ${t.slate.okMinutes} min` }

  const matches = slateMatches == null
    ? { status: 'unknown', note: 'no slate stored' }
    : { status: slateMatches >= t.matches.okCount ? 'ok' : slateMatches >= t.matches.warnCount ? 'warn' : 'breach', count: slateMatches, target: `at least ${t.matches.okCount} matches on the latest slate` }

  let settlement
  if (!Array.isArray(jobs)) settlement = { status: 'unknown', note: 'job records unavailable' }
  else {
    // A server that updates itself has no scheduled job, only the run's own record (iteration 186).
    // That is 'partial' when one result source failed: it still ran and graded, as `cron:settle` counts it.
    const ages = [lastOk(jobs, 'cron:settle'), lastOk(jobs, 'settle', ['ok', 'partial'])].flatMap((j) => minutesSince(j?.finishedAt, now) ?? [])
    const age = ages.length ? Math.min(...ages) : null
    settlement = age == null
      ? { status: 'unknown', note: 'no successful settle run in the recent job records' }
      : { status: grade(age, t.settlement.okMinutes, t.settlement.warnMinutes), minutes: age, target: `a successful settle run within ${t.settlement.okMinutes} min` }
  }

  let modelObj
  if (!model) modelObj = { status: 'off', note: 'no published football model' }
  else {
    const fits = Object.values(model.divisions ?? {}).map((d) => Date.parse(d.fitDate ?? '')).filter(Number.isFinite)
    if (!fits.length) modelObj = { status: 'unknown', note: 'the model file has no fit dates' }
    else {
      const days = Math.floor((now - Math.max(...fits)) / 86_400_000)
      modelObj = { status: grade(days, t.model.okDays, t.model.warnDays), days, target: `refitted within ${t.model.okDays} days (the gate stops at ${t.model.warnDays})` }
    }
  }

  let backup
  if (!backups) backup = { status: 'off', note: 'no scheduled backup on this deployment (BACKUP_AND_RECOVERY.md)' }
  else if (!Array.isArray(jobs)) backup = { status: 'unknown', note: 'job records unavailable' }
  else {
    const last = lastOk(jobs, 'cron:backup')
    const age = minutesSince(last?.finishedAt, now)
    // No numbers here: /api/health is public. They are in the log line `backup_accounts_missing`.
    if (last?.meta?.suspect) backup = { status: 'breach', note: 'the newest backup lacks data the last good one has; old backups are being kept (docs/OPERATIONS.md, "Accounts are missing")' }
    // No success at all, but tries that failed: it would have read "unknown" for good, which alerts nobody (iteration 217).
    else if (age == null && jobs.some((j) => j?.type === 'cron:backup' && j.status === 'error')) backup = { status: 'breach', note: 'no successful backup on record, and the last tries failed' }
    else backup = age == null
      ? { status: 'unknown', note: 'no successful backup on record yet' }
      : { status: grade(age, t.backup.okHours * 60, t.backup.warnHours * 60), minutes: age, target: `a successful backup within ${t.backup.okHours} h` }
  }

  const objectives = { slate, matches, settlement, backup, model: modelObj }
  const status = Object.values(objectives).reduce((w, o) => ((RANK[o.status] ?? 0) > (RANK[w] ?? 0) ? o.status : w), 'ok')
  return { status: status === 'off' ? 'ok' : status, objectives }
}
