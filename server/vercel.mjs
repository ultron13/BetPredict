// The API as one Vercel Function (V-1). api/index.mjs exports createHandler()'s result.
// vercel.json rewrites /api/:path* to this function. The Vercel docs do not say whether the
// function then sees the original URL or the rewrite's destination (docs/vercel/FACTS.md), so
// the rewrite also passes the path as `__path`, and restoreApiPath() puts the original URL
// back either way before Express routes it.
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { buildApp, defaultLog } from './build.mjs'
import { toProblem, PROBLEM_TYPE } from './problem.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const PATH_PARAM = '__path'

/**
 * Rewrites req.url to `/api/<path>?<rest of the query>` when the rewrite's `__path` is present;
 * leaves any other URL alone.
 * @param {{ url?: string }} req
 */
export function restoreApiPath(req) {
  const u = new URL(req.url ?? '/', 'http://function.local')
  const path = u.searchParams.get(PATH_PARAM)
  if (path === null) return
  u.searchParams.delete(PATH_PARAM)
  const qs = u.searchParams.toString()
  req.url = `/api/${path.replace(/^\/+/, '')}${qs ? `?${qs}` : ''}`
}

/**
 * Builds the function handler. Nothing here listens, registers signal handlers or starts a
 * timer: a function instance only answers requests.
 * @param {{ env?: Record<string, string | undefined>, log?: typeof defaultLog, build?: typeof buildApp }} [options]
 */
export function createHandler({ env = process.env, log = defaultLog, build = buildApp } = {}) {
  const { app, errors, warnings } = build({ env, root: ROOT, runtime: 'vercel', log })
  for (const w of warnings) log('warn', 'config_warning', { detail: w })
  if (errors.length || !app) {
    // A function cannot exit the way the server does: log why once, then answer every request
    // with 503 so the problem shows in monitoring instead of as a crash loop.
    for (const e of errors) log('error', 'config_invalid', { detail: e })
    return (/** @type {import('node:http').IncomingMessage} */ _req, /** @type {import('node:http').ServerResponse} */ res) => {
      res.statusCode = 503
      res.setHeader('Content-Type', PROBLEM_TYPE)
      res.setHeader('Cache-Control', 'no-store')
      res.end(JSON.stringify(toProblem(503, { error: 'config_invalid' })))
    }
  }
  return (/** @type {import('node:http').IncomingMessage} */ req, /** @type {import('node:http').ServerResponse} */ res) => {
    restoreApiPath(req)
    return app(req, res)
  }
}
