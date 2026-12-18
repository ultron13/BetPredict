// One-off (2026-12-17): store the slates already in Redis Brotli-packed (scripts/lib/store.mjs).
//
//   REDIS_URL=rediss://… npm run repack-slates
//
// Safe to re-run: packed slates are skipped. Run it outside the :01 fetch and :31 settle runs.
import { close, repackSlates } from './lib/store.mjs'

try {
  console.log(JSON.stringify({ repacked: await repackSlates() }))
} finally {
  await close()
}
