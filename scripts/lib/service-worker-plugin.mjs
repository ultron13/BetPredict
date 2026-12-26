// Vite plugin: writes dist/sw.js once the build is on disk, naming the files it holds.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { WORKER_FILE, offlineFiles, retiredSource, workerSource } from './service-worker.mjs'

/**
 * @param {{ retired?: boolean }} [opts] `retired`: emit the worker that removes itself instead
 * @returns {import('vite').Plugin}
 */
export function offlineWorker({ retired = false } = {}) {
  let outDir = 'dist'
  return {
    name: 'betpredict-offline-worker',
    apply: 'build',
    configResolved(c) { outDir = c.build.outDir },
    closeBundle() {
      const files = offlineFiles(readdirSync(join(outDir, 'assets')))
      // A new version for any change to the page or its files; the same build gives the same worker.
      const version = createHash('sha256').update(readFileSync(join(outDir, 'index.html'))).update(files.join()).digest('hex').slice(0, 12)
      writeFileSync(join(outDir, WORKER_FILE), retired ? retiredSource() : workerSource({ version, files }))
    },
  }
}
