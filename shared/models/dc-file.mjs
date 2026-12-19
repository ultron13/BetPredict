// The published football model (M-11; docs/research/MODEL_WIRING.md §1):
// config/models/football-dc.json, written by `npm run model:fit` on the owner's machine and
// read by the slate builder in production (M-12). It holds derived statistics only (fitted
// Dixon–Coles parameters and backtest numbers), credited to football-data.co.uk, never the raw
// files. A file that fails validation is not used at all.

export const MODEL_FILE_VERSION = 1
export const VERDICT_KINDS = ['model', 'market', 'none', 'too_few']
const DIV = /^[A-Z]{1,3}\d?$/
const DAY = /^\d{4}-\d{2}-\d{2}$/
/** @typedef {Record<string, unknown>} Obj */
/** @type {(x: unknown) => x is number} */
const fin = (x) => typeof x === 'number' && Number.isFinite(x)
/** @type {(x: unknown) => x is Obj} */
const isObj = (x) => x != null && typeof x === 'object' && !Array.isArray(x)

/** { ok, errors }: every problem found, so a bad file explains itself in the log. */
/** @param {unknown} file @returns {{ ok: boolean, errors: string[] }} */
export function validateModelFile(file) {
  /** @type {string[]} */
  const errors = []
  if (!isObj(file)) return { ok: false, errors: ['the model file is not a JSON object'] }
  if (file.version !== MODEL_FILE_VERSION) errors.push(`version must be ${MODEL_FILE_VERSION}, not ${JSON.stringify(file.version)}`)
  if (file.model !== 'dixon-coles') errors.push(`model must be "dixon-coles", not ${JSON.stringify(file.model)}`)
  if (typeof file.createdAt !== 'string' || Number.isNaN(Date.parse(file.createdAt))) errors.push('createdAt must be an ISO time')
  if (!isObj(file.divisions)) {
    errors.push('divisions must be an object')
    return { ok: false, errors }
  }
  for (const [div, d] of Object.entries(file.divisions)) {
    const at = (/** @type {string} */ m) => errors.push(`${div}: ${m}`)
    if (!DIV.test(div)) { errors.push(`bad division code ${JSON.stringify(div)}`); continue }
    if (!isObj(d)) { at('not an object'); continue }
    if (!DAY.test(String(d.fitDate)) || Number.isNaN(Date.parse(String(d.fitDate)))) at('fitDate must be YYYY-MM-DD')
    if (!fin(d.xi) || d.xi < 0 || d.xi > 0.05) at('xi must be between 0 and 0.05')
    if (!Number.isInteger(d.matches) || Number(d.matches) < 1) at('matches must be a positive whole number')
    for (const k of ['intercept', 'home']) if (!fin(d[k])) at(`${k} must be a finite number`)
    if (!fin(d.rho) || d.rho < -0.2 || d.rho > 0.2) at('rho must be between -0.2 and 0.2')
    const teams = /** @type {unknown[]} */ (Array.isArray(d.teams) ? d.teams : [])
    if (!teams.length || teams.some((t) => typeof t !== 'string' || !t)) { at('teams must be a list of names'); continue }
    const names = /** @type {string[]} */ (teams)
    for (const k of ['attack', 'defence']) {
      const r = d[k]
      if (!isObj(r)) { at(`${k} must be an object`); continue }
      for (const t of names) if (!fin(r[t])) at(`${k} has no finite value for ${t}`)
      for (const t of Object.keys(r)) if (!names.includes(t)) at(`${k} rates ${t}, which is not in teams`)
    }
    // Phase 3: bootstrap refits for the model's probability ranges, optional. Each refit gives
    // intercept (i), home advantage (h), ρ (r), and attack (a) and defence (d) in `teams` order.
    const boot = d.bootstrap
    if (boot !== undefined) {
      const params = isObj(boot) && Array.isArray(boot.params) && Number.isInteger(boot.draws) && Number.isInteger(boot.seed)
        ? /** @type {unknown[]} */ (boot.params) : null
      if (!params) at('bootstrap must give draws, seed and a list of params')
      else {
        const bad = params.findIndex((p) => !isObj(p) || !fin(p.i) || !fin(p.h) || !fin(p.r)
          || !Array.isArray(p.a) || !Array.isArray(p.d) || p.a.length !== names.length || p.d.length !== names.length
          || !p.a.every(fin) || !p.d.every(fin))
        if (bad >= 0) at(`bootstrap params[${bad}] needs finite i, h, r and one attack and defence value per team`)
      }
    }
    // M-32: the dynamic-strength challenger's result, optional.
    const dyn = d.dynamic
    if (dyn !== undefined && (!isObj(dyn) || typeof dyn.adopted !== 'boolean' || !fin(dyn.kappa) || dyn.kappa <= 0)) at('dynamic must say whether it was adopted, with a positive kappa')
    const v = d.verdict
    if (!v || typeof v !== 'object') at('verdict is missing')
    else {
      const verdict = /** @type {Obj} */ (v)
      if (!VERDICT_KINDS.includes(/** @type {string} */ (verdict.kind))) at(`unknown verdict kind ${JSON.stringify(verdict.kind)}`)
      // M-31: the model–market pool's own verdict, optional.
      const pool = verdict.pool
      const poolKind = isObj(pool) ? pool.kind : undefined
      if (pool !== undefined && !VERDICT_KINDS.includes(/** @type {string} */ (poolKind))) at(`unknown pool verdict kind ${JSON.stringify(poolKind)}`)
    }
  }
  return { ok: errors.length === 0, errors }
}

/** A division's parameters in the shape `dcRates` takes. */
export const fitOf = (/** @type {{ intercept: number, home: number, rho: number, attack: Record<string, number>, defence: Record<string, number> }} */ d) => ({ intercept: d.intercept, home: d.home, rho: d.rho, attack: d.attack, defence: d.defence })
