// The container's backup script, run for real against a stand-in `docker` (iteration 216): an emptied database must not
// push out the good copies.
import { describe, it, expect } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readdirSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT = fileURLToPath(new URL('../../scripts/redis-backup.sh', import.meta.url))
const DOCKER = `#!/usr/bin/env bash
if [ "$1" = cp ]; then echo dump > "$3"; exit; fi
shift 3
case "$*" in
  ping) echo PONG ;;
  LASTSAVE) cat "$FAKE/save" ;;
  BGSAVE) echo $(( $(cat "$FAKE/save") + 1 )) > "$FAKE/save" ;;
  "INFO persistence") echo rdb_last_bgsave_status:ok ;;
  "ZCARD users:index") echo "$ACCOUNTS" ;;
  *) echo x ;;
esac
`

describe('scripts/redis-backup.sh', () => {
  it('keeps every good copy while most accounts are missing, until the fall is accepted', () => {
    const fake = mkdtempSync(join(tmpdir(), 'backup-sh-'))
    const dir = join(fake, 'backups')
    writeFileSync(join(fake, 'docker'), DOCKER)
    chmodSync(join(fake, 'docker'), 0o755)
    writeFileSync(join(fake, 'save'), '1')
    const run = (/** @type {number} */ accounts, extra = {}) => spawnSync('bash', [SCRIPT, 'c', dir, '2'], { encoding: 'utf8', env: { ...process.env, PATH: `${fake}:${process.env.PATH}`, FAKE: fake, ACCOUNTS: String(accounts), ...extra } })
    const copies = () => readdirSync(dir).filter((f) => f.endsWith('.rdb'))
    expect(run(10).status).toBe(0)
    for (const n of [1, 2]) {
      execFileSync('touch', [join(dir, `redis-2026010${n}T000000Z.rdb`)])
      utimesSync(join(dir, `redis-2026010${n}T000000Z.rdb`), n, n)
    }
    const bad = run(4)
    expect([bad.status, bad.stderr]).toEqual([3, expect.stringContaining('4 now, 10 in the last good backup')])
    expect(copies()).toHaveLength(4)
    expect(copies().filter((f) => f.endsWith('.suspect.rdb'))).toHaveLength(1)
    expect(run(0).status).toBe(3) // still compared with the last good one
    expect(run(4, { ACCEPT_FEWER_ACCOUNTS: '1' }).status).toBe(0)
    expect(copies().filter((f) => !f.includes('suspect')).length).toBeLessThanOrEqual(2)
    expect(run(3).status).toBe(0)
  })
})
