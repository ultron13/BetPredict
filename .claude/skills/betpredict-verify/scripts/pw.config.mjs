// Local wrapper for the repo's playwright.config.mjs: the same projects and web server, launched
// with the container's preinstalled Chromium (CI uses Playwright's own build). Run from the
// repository root: npx playwright test -c .claude/skills/betpredict-verify/scripts/pw.config.mjs ...
import { resolve } from 'node:path'
import base from '../../../../playwright.config.mjs'

const root = resolve(import.meta.dirname, '../../../..')
const chromium = { launchOptions: { executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' } }
const withCwd = (/** @type {Record<string, unknown>} */ w) => ({ ...w, cwd: root })

export default {
  ...base,
  testDir: resolve(root, 'e2e'),
  outputDir: resolve(root, 'e2e/.results'),
  webServer: Array.isArray(base.webServer) ? base.webServer.map(withCwd) : base.webServer && withCwd(base.webServer),
  use: { ...(base.use || {}), ...chromium },
  projects: (base.projects || []).map((p) => ({ ...p, use: { ...(p.use || {}), ...chromium } })),
}
