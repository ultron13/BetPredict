// scripts/ci/install-chromium.sh: CI's browser install retries a transient failure (live
// 2026-12-14: an apt mirror's 403 failed PR #177's e2e job) and still fails a persistent one.
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SCRIPT = join(process.cwd(), 'scripts', 'ci', 'install-chromium.sh')

/** Runs the script with a fake npx that fails its first `failures` calls (`hangs`: hangs instead). */
function run(failures, attempts = 3, { hangs = false, busy = 0 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'npx-'))
  const count = join(dir, 'count')
  writeFileSync(count, '0')
  writeFileSync(join(dir, 'npx'), `#!/usr/bin/env bash\nn=$(( $(cat "${count}") + 1 )); echo $n > "${count}"; echo "npx $*"; if [ $n -le ${failures} ]; then ${hangs ? 'sleep 30; ' : ''}exit 1; fi\n`)
  chmodSync(join(dir, 'npx'), 0o755)
  // A stand-in for "is apt-get still running": busy for its first `busy` checks.
  const checks = join(dir, 'checks')
  writeFileSync(checks, '0')
  const aptBusy = `n=$(( $(cat "${checks}") + 1 )); echo $n > "${checks}"; [ $n -le ${busy} ]`
  const r = spawnSync('bash', [SCRIPT], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, ATTEMPTS: String(attempts), WAIT_SECONDS: '0', ATTEMPT_SECONDS: '1', LOCK_WAIT_SECONDS: '60', APT_BUSY: aptBusy }, encoding: 'utf8' })
  return { status: r.status, calls: Number(readFileSync(count, 'utf8')), checks: Number(readFileSync(checks, 'utf8')), out: r.stdout }
}

describe('CI browser install', () => {
  it('installs Chromium with its system packages', () => {
    const r = run(0)
    expect(r).toMatchObject({ status: 0, calls: 1 })
    expect(r.out).toContain('npx playwright install --with-deps chromium')
  })
  it('retries a transient failure', () => {
    expect(run(2)).toMatchObject({ status: 0, calls: 3 })
  })
  it('fails after the last attempt', () => {
    const r = run(5)
    expect(r).toMatchObject({ status: 1, calls: 3 })
    expect(r.out).toContain('Browser install failed after 3 attempts')
  })
  it('cuts off an attempt that hangs and retries it', () => {
    const t = Date.now()
    expect(run(1, 3, { hangs: true })).toMatchObject({ status: 0, calls: 2 })
    expect(Date.now() - t).toBeLessThan(15_000)
  })
  it('waits for a cut-off attempt\'s package install to finish before retrying (PR #225: "Could not get lock")', () => {
    const r = run(1, 3, { busy: 2 })
    expect(r).toMatchObject({ status: 0, calls: 2, checks: 3 })
    expect(r.out).toContain("Waiting for the previous attempt's package install to finish")
  })
  it('every CI job has a time limit', () => {
    const y = readFileSync(join(process.cwd(), '.github', 'workflows', 'ci.yml'), 'utf8')
    const jobs = y.slice(y.indexOf('\njobs:\n')).split(/\n(?= {2}[a-z0-9-]+:\n)/).slice(1)
    expect(jobs.length).toBeGreaterThanOrEqual(4)
    for (const j of jobs) expect(j, j.split('\n')[0]).toMatch(/\n {4}timeout-minutes: \d+\n/)
  })
  it('is what both browser jobs run', () => {
    for (const wf of ['ci.yml', 'smoke-prod.yml']) {
      const y = readFileSync(join(process.cwd(), '.github', 'workflows', wf), 'utf8')
      expect(y).toContain('run: bash scripts/ci/install-chromium.sh')
      expect(y).not.toMatch(/run: npx playwright install/)
    }
  })
})
