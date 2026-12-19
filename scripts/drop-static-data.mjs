#!/usr/bin/env node
// Vercel build (V-7): Vite copies public/ into dist/, including public/data, the snapshot
// committed to git and refreshed only on a developer's machine. On Vercel the API serves the
// live data from Redis; shipping the snapshot would let the front end fall back to an old
// slate as if it were current. `npm run build:vercel` removes dist/data after the build; the
// container route keeps it (its API serves public/data and dist/data as the fallback).
import { rm } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** @param {string} distDir */
export async function dropStaticData(distDir) {
  await rm(join(distDir, 'data'), { recursive: true, force: true })
}

/* v8 ignore start -- CLI entry */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
  await dropStaticData(dist)
  console.log('[build:vercel] removed dist/data (the API serves the data from Redis)')
}
/* v8 ignore stop */
