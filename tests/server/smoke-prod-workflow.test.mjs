// Daily production smoke test (2026-12-12): the scheduled workflow runs `npm run smoke:prod`
// once a day, can be started by hand, and stays read-only (no secrets, read-only token).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const wf = readFileSync(join(ROOT, '.github', 'workflows', 'smoke-prod.yml'), 'utf8')
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))

describe('daily production smoke workflow', () => {
  it('runs once a day and can be started by hand', () => {
    const crons = [...wf.matchAll(/^\s*-\s*cron:\s*'([^']+)'/gm)].map((m) => m[1])
    expect(crons).toEqual(['23 4 * * *'])
    expect(wf).toMatch(/^\s*workflow_dispatch:/m)
  })

  it('runs the smoke:prod script that exists in package.json', () => {
    expect(pkg.scripts['smoke:prod']).toContain('playwright.smoke.config.mjs')
    expect(wf).toMatch(/^\s*- run: npm run smoke:prod$/m)
  })

  it('is read-only: no secrets and a read-only token', () => {
    expect(wf).not.toMatch(/secrets\./)
    expect(wf).toMatch(/permissions:\s*\n\s*contents: read/)
    expect(wf).not.toMatch(/:\s*write\b/)
  })
})
