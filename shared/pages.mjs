// The app's page paths: the one list the server (Express fallback), the Vercel rewrite and the
// front end's routes agree on (tests/server/vercel-config.test.mjs, tests/ui/app.test.jsx).
// Any other path is answered with the app shell and status 404, so the app shows "Not found"
// and crawlers and monitors see a real 404 (live 2026-12-14: /nope was 200).
export const PAGE_PATHS = ['/', '/predictions', '/sports', '/insights', '/accumulators', '/builder', '/tracker', '/results', '/analytics', '/how-we-grade', '/sources', '/source-record', '/health', '/admin', '/responsible-gambling']
