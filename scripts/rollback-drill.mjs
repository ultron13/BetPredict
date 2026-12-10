// Rollback drill for the Vercel production deployment (V-12 / Recovery; owner's request
// 2026-12-10). Proves that production can go back to the previous good deployment and
// forward again, checking the live site after each step:
//
//   npm run vercel:rollback-drill            # uses the linked project and team
//
// 1. Note the deployment production serves now (A) and the previous Ready one (B).
// 2. `vercel rollback B`, wait until the domain serves B, and check /api/health is 200.
// 3. `vercel promote A`, wait until the domain serves A again, and check health.
// If any step fails, it promotes A again before reporting the failure.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { pathToFileURL } from 'node:url'

export const SCOPE = 'belo-s-projects'
export const DOMAIN = 'betpredict-xi.vercel.app'
export const PROJECT_ID = 'prj_SfIePtXJr2VbYkf3Q7jRsN2QKLXN'

const defaultVercel = async (args) => (await promisify(execFile)('vercel', [...args, '--scope', SCOPE], { maxBuffer: 16 * 1024 * 1024 })).stdout

/**
 * @param {{ vercel?: (args: string[]) => Promise<string>, fetch?: typeof globalThis.fetch,
 *   sleep?: (ms: number) => Promise<void>, log?: (msg: string) => void, tries?: number }} deps
 */
export async function rollbackDrill({ vercel = defaultVercel, fetch = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = console.log, tries = 30 } = {}) {
  const api = async (path) => JSON.parse(await vercel(['api', path]))
  const serving = async () => (await api(`/v13/deployments/${DOMAIN}`)).id
  const healthy = async () => {
    const res = await fetch(`https://${DOMAIN}/api/health`, { headers: { 'cache-control': 'no-cache' } })
    return res.status === 200 && (await res.json()).redis === true
  }
  const waitFor = async (id) => {
    for (let i = 0; i < tries; i++) {
      if ((await serving()) === id && (await healthy())) return
      await sleep(5000)
    }
    throw new Error(`${DOMAIN} did not serve ${id} healthily in time`)
  }

  const a = await serving()
  const list = (await api(`/v6/deployments?projectId=${PROJECT_ID}&target=production&state=READY&limit=10`)).deployments
  const b = list.find((d) => d.uid !== a)
  if (!b) throw new Error('no earlier Ready production deployment to roll back to')
  const urlOf = (id) => list.find((d) => d.uid === id)?.url ?? id
  const steps = []
  const t0 = Date.now()
  log(`production serves ${a}; rolling back to ${b.uid} (${b.url})`)
  let rollbackError = null
  try {
    await vercel(['rollback', b.url, '--yes', '--timeout', '3m'])
    await waitFor(b.uid)
    steps.push({ step: 'rollback', serving: b.uid, healthy: true, ms: Date.now() - t0 })
    log(`rolled back: ${DOMAIN} serves ${b.uid} and is healthy`)
  } catch (e) {
    rollbackError = e
  }
  // Always go forward again, even when the rollback step failed; report both failures.
  try {
    await vercel(['promote', urlOf(a), '--yes', '--timeout', '3m'])
    await waitFor(a)
  } catch (e) {
    throw new Error(rollbackError ? `rollback failed (${rollbackError.message}); promoting back also failed (${e.message})` : `promoting back failed: ${e.message}`)
  }
  steps.push({ step: 'promote', serving: a, healthy: true, ms: Date.now() - t0 })
  log(`promoted back: ${DOMAIN} serves ${a} and is healthy`)
  if (rollbackError) throw rollbackError
  return { from: a, to: b.uid, steps }
}

/* v8 ignore start -- CLI entry */
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  rollbackDrill()
    .then((out) => console.log(JSON.stringify(out)))
    .catch((e) => { console.error(e.message); process.exit(1) })
}
/* v8 ignore stop */
