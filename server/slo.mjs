// Pipeline service-level objectives (M-34; Google SRE book ch. 4 and 6, docs/research/
// BOOKS_RESEARCH.md): a few symptoms a user would notice, each with an explicit target.
//
//   slate       how long ago the latest slate was built. Fetches run hourly (Vercel schedule
//               `1 * * * *`); a run that finds the slate fresh is skipped, so the slate's own
//               build time is the measure, not the job log.
//   settlement  how long ago a settle run last succeeded (job `cron:settle`, hourly at :31).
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
  settlement: { okMinutes: 90, warnMinutes: 240 },
  model: { okDays: 10, warnDays: 14 },
}

const RANK = { ok: 0, off: 0, unknown: 1, warn: 2, breach: 3 }
const grade = (v, ok, warn) => (v <= ok ? 'ok' : v <= warn ? 'warn' : 'breach')
const minutesSince = (iso, now) => {
  const t = Date.parse(iso ?? '')
  return Number.isFinite(t) ? Math.max(0, Math.round((now - t) / 60_000)) : null
}

/**
 * The objectives from what the server can read cheaply: the latest slate's build time, the
 * recent job records (newest first), and the loaded model file (or null).
 */
export function pipelineSlo({ slateGeneratedAt = null, jobs = null, model = null, now = Date.now() } = {}) {
  const t = SLO_TARGETS
  const slateAge = minutesSince(slateGeneratedAt, now)
  const slate = slateAge == null
    ? { status: 'unknown', note: 'no slate stored' }
    : { status: grade(slateAge, t.slate.okMinutes, t.slate.warnMinutes), minutes: slateAge, target: `built within ${t.slate.okMinutes} min` }

  let settlement
  if (!Array.isArray(jobs)) settlement = { status: 'unknown', note: 'job records unavailable' }
  else {
    const last = jobs.find((j) => j.type === 'cron:settle' && j.status === 'ok')
    const age = minutesSince(last?.finishedAt, now)
    settlement = age == null
      ? { status: 'unknown', note: 'no successful settle run in the recent job records' }
      : { status: grade(age, t.settlement.okMinutes, t.settlement.warnMinutes), minutes: age, target: `a successful settle run within ${t.settlement.okMinutes} min` }
  }

  let modelObj
  if (!model) modelObj = { status: 'off', note: 'no published football model' }
  else {
    const fits = Object.values(model.divisions ?? {}).map((d) => Date.parse(d.fitDate)).filter(Number.isFinite)
    if (!fits.length) modelObj = { status: 'unknown', note: 'the model file has no fit dates' }
    else {
      const days = Math.floor((now - Math.max(...fits)) / 86_400_000)
      modelObj = { status: grade(days, t.model.okDays, t.model.warnDays), days, target: `refitted within ${t.model.okDays} days (the gate stops at ${t.model.warnDays})` }
    }
  }

  const objectives = { slate, settlement, model: modelObj }
  const status = Object.values(objectives).reduce((w, o) => (RANK[o.status] > RANK[w] ? o.status : w), 'ok')
  return { status: status === 'off' ? 'ok' : status, objectives }
}
