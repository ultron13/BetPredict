// The app's page paths: the one list the server (Express fallback), the Vercel rewrite and the
// front end's routes agree on (tests/server/vercel-config.test.mjs, tests/ui/app.test.jsx).
// Any other path is answered with the app shell and status 404, so the app shows "Not found"
// and crawlers and monitors see a real 404 (live 2026-12-14: /nope was 200).
/**
 * The legal pages (src/pages/Legal.jsx). While `LEGAL_PUBLISHED` is false they are drafts: only an
 * administrator sees them, and to everyone else they are not found. docs/LEGAL_PAGES.md lists what
 * publishing needs; tests/scripts/legal.test.mjs refuses it while a detail is missing.
 */
export const LEGAL_PATHS = ['/privacy', '/terms', '/cookies', '/paia']
export const LEGAL_PUBLISHED = /** @type {boolean} */ (false)
/**
 * The version of the terms people accept, by date (iteration 136). Once the pages are published a new
 * account must accept it, and an account that accepted another version, or none, is asked on its next
 * visit. Change it only when the terms change in a way that people must accept again: every account
 * is then asked. The date shown on the pages is `LEGAL_UPDATED` (shared/legal.mjs).
 */
export const TERMS_VERSION = '2026-12-25'

export const PAGE_PATHS = ['/', '/predictions', '/sports', '/insights', '/accumulators', '/builder', '/tracker', '/results', '/analytics', '/calls', '/how-we-grade', '/numbers', '/sources', '/source-record', '/health', '/admin', '/responsible-gambling', ...(LEGAL_PUBLISHED ? LEGAL_PATHS : [])]
