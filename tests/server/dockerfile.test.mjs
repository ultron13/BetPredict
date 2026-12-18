// The Docker image builds the site in a stage that copies only some of the repository. When
// vite.config.js started importing scripts/lib/route-preload.mjs (iteration 11), that stage
// did not copy it, and the CI image job failed with "Could not resolve". This test follows every
// local import from vite.config.js and checks the build stage copies each file.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join, relative, resolve } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

/** The COPY sources of the Dockerfile's first (build) stage, as repository paths. */
function buildStageCopies() {
  const docker = readFileSync(join(ROOT, 'Dockerfile'), 'utf8')
  const stage = docker.split(/^FROM /m)[1]
  /** @type {string[]} */
  const sources = []
  for (const [, args] of stage.matchAll(/^COPY (?!--from)(.+)$/gm)) {
    const parts = args.trim().split(/\s+/)
    sources.push(...parts.slice(0, -1).map((p) => p.replace(/^\.\//, '').replace(/\/$/, '')))
  }
  return sources
}

/** Every repository file reached through relative imports, starting from `entry`. */
function localImports(entry) {
  const seen = new Set()
  const queue = [entry]
  while (queue.length) {
    const file = /** @type {string} */ (queue.shift())
    if (seen.has(file)) continue
    seen.add(file)
    const src = readFileSync(join(ROOT, file), 'utf8')
    for (const [, spec] of src.matchAll(/^\s*import\s[^'"]*['"](\.{1,2}\/[^'"]+)['"]/gm)) {
      queue.push(relative(ROOT, resolve(ROOT, dirname(file), spec)))
    }
  }
  return [...seen]
}

describe('Dockerfile build stage', () => {
  it('copies every local file vite.config.js imports', () => {
    const copies = buildStageCopies()
    const covered = (file) => copies.some((c) => file === c || file.startsWith(`${c}/`))
    const files = localImports('vite.config.js')
    expect(files).toContain('scripts/lib/route-preload.mjs')
    expect(files.filter((f) => !covered(f))).toEqual([])
  })
})
