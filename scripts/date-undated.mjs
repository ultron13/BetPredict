#!/usr/bin/env node
/**
 * Date the undated games on a stored slate from a later slate that dates them (B-14).
 *
 * Before I-22 (2026-12-09) bettingexpert's fixtures carried no date, so 8 Dec's slate lists
 * 9 Dec's games with no kick-off. Statistics already count each fixture once (I-01); the day's
 * history still shows them undated. For every game on --date with no full UTC kick-off, this
 * finds the same sport and teams (shared/identity.mjs teamKey) on --from's slate with a dated
 * kick-off no earlier than --date, copies it, and notes `datedFrom` on the game. Nothing else
 * changes: results, tips, tickets and legs stay as stored.
 *
 * A dry run unless --apply. The slate is rewritten keeping its expiry (store.replaceSlate), so
 * a repair never extends retention. Against production it needs a fresh backup and the owner's
 * written approval first (VERCEL.md).
 *
 * Run:  npm run date-undated -- --date 2026-12-08 --from 2026-12-09 [--apply]
 */
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import { getClient, getSlate, replaceSlate, close as closeStore } from './lib/store.mjs'
import { teamKey, kickoffDate } from '../shared/identity.mjs'

const ENV_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '.env')
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Date `slate`'s undated games from `later`, in place. Returns the changes made. */
export function dateUndatedFrom(slate, later, { now = new Date() } = {}) {
  const changes = []
  for (const sp of slate?.sports ?? []) {
    const there = (later?.sports ?? []).find((x) => x.key === sp.key)
    if (!there) continue
    for (const m of sp.matches ?? []) {
      if (kickoffDate(m)) continue
      const twin = (there.matches ?? []).find((n) => teamKey(n.home) === teamKey(m.home) && teamKey(n.away) === teamKey(m.away) && kickoffDate(n) && kickoffDate(n) >= slate.slateDate)
      if (!twin) continue
      m.kickoffUtc = twin.kickoffUtc
      m.datedFrom = { slate: later.slateDate, id: twin.id, at: now.toISOString(), reason: 'B-14' }
      changes.push({ sport: sp.key, id: m.id, home: m.home, away: m.away, kickoffUtc: twin.kickoffUtc })
    }
  }
  return changes
}

/** CLI arguments → { date, from, apply }. */
export function parseArgs(argv) {
  const get = (name) => {
    const i = argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`))
    if (i < 0) return undefined
    return argv[i].includes('=') ? argv[i].slice(argv[i].indexOf('=') + 1) : argv[i + 1]
  }
  const out = { date: get('date'), from: get('from'), apply: argv.includes('--apply') }
  for (const k of ['date', 'from']) {
    if (!out[k]) throw new Error(`--${k} is required`)
    if (!DATE.test(out[k])) throw new Error(`--${k} must be YYYY-MM-DD`)
  }
  if (out.from <= out.date) throw new Error('--from must be after --date')
  return out
}

export async function run({ date, from, apply }, { store = { getClient, getSlate, replaceSlate, closeStore }, now = () => new Date(), log = console } = {}) {
  await store.getClient()
  try {
    const slate = await store.getSlate(date)
    if (!slate) throw new Error(`no slate for ${date}`)
    const later = await store.getSlate(from)
    if (!later) throw new Error(`no slate for ${from}`)
    const changes = dateUndatedFrom(slate, later, { now: now() })
    for (const c of changes) log.log(`[date-undated] ${date} ${c.sport} ${c.home} v ${c.away} → ${c.kickoffUtc}`)
    if (apply && changes.length) {
      if (!(await store.replaceSlate(date, slate))) throw new Error(`the slate for ${date} expired before it was saved; nothing was written`)
    }
    log.log(apply
      ? `[date-undated] dated ${changes.length} game(s) on ${date} from ${from}; expiry kept`
      : `[date-undated] dry run: ${changes.length} game(s) on ${date} would be dated from ${from}; add --apply to save`)
    return { changed: changes.length, saved: Boolean(apply && changes.length) }
  } finally {
    await store.closeStore()
  }
}

/* v8 ignore start -- CLI entry */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)
  run(parseArgs(process.argv.slice(2))).catch((e) => { console.error('[date-undated] fatal:', e.message); process.exit(1) })
}
/* v8 ignore stop */
