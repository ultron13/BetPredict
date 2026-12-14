// scripts/ci/install-chromium.sh: CI's browser install retries a transient failure (live
// 2026-12-14: an apt mirror's 403 failed PR #177's e2e job) and still fails a persistent one.
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SCRIPT = join(process.cwd(), 'scripts', 'ci', 'install-chromium.sh')

/** Runs the script with a fake npx that fails its first `failures` calls. */
function run(failures, attempts = 3) {
  const dir = mkdtempSync(join(tmpdir(), 'npx-'))
  const count = join(dir, 'count')
  writeFileSync(count, '0')
  writeFileSync(join(dir, 'npx'), `#!/usr/bin/env bash\nn=$(( $(cat "${count}") + 1 )); echo $n > "${count}"; echo "npx $*"; [ $n -gt ${failures} ]\n`)
  chmodSync(join(dir, 'npx'), 0o755)
  const r = spawnSync('bash', [SCRIPT], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, ATTEMPTS: String(attempts), WAIT_SECONDS: '0' }, encoding: 'utf8' })
  return { status: r.status, calls: Number(readFileSync(count, 'utf8')), out: r.stdout }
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
  it('is what both browser jobs run', () => {
    for (const wf of ['ci.yml', 'smoke-prod.yml']) {
      const y = readFileSync(join(process.cwd(), '.github', 'workflows', wf), 'utf8')
      expect(y).toContain('run: bash scripts/ci/install-chromium.sh')
      expect(y).not.toMatch(/run: npx playwright install/)
    }
  })
})
