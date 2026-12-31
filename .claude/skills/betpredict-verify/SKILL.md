---
name: betpredict-verify
description: Verify a BetPredict change the way CI does - npm run verify (lint, three type checks, Vitest with coverage, build, bundle budget) and the affected Playwright e2e specs run locally against the preinstalled Chromium. Use before every commit in this repo and whenever a test or type check fails.
---

# Verify a change

## The gate

`npm run verify > <scratch>/verify.log 2>&1; echo exit $?` then read the summary lines
(`Tests ...`, `budget: ...`, any `error TS` or `✖`). It runs lint, `tsc` on `tsconfig.json`,
`tsconfig.strict.json` and `tsconfig.tests.json`, the unit tests with coverage thresholds, the
build and `npm run budget` (main JS and CSS gzip sizes in `config/budgets.json`) and
`npm run third-party` (the built site loads nothing from other sites; a new outbound link's host
goes in `LINK_HOSTS`, an outside script or analytics needs the owner's decision). Exit 0 is
required before committing. Never lower a threshold or raise a budget without a recorded reason
(the budget file's `reason` and `ENTERPRISE_PROGRESS.md`).

## Type checks

- `tsconfig.strict.json` lists files explicitly (shared/*.mjs is globbed). A new file in `src/`,
  `server/` or `scripts/lib/` goes in it and in `tests/scripts/strict-types.test.mjs`.
- No explicit `any` anywhere (ratchet test). Use JSDoc types, `@typedef`, and
  `/** @type {X} */ (/** @type {unknown} */ (v))` only where a cast is unavoidable.
- Test mocks must match real types (e.g. a `ChatResult` needs `tokens`, `truncated`, `toolCalls`).

## E2E locally

CI uses Playwright's own Chromium; this container has Chromium at `/opt/pw-browsers/chromium`.
Use the wrapper config in this skill:

```bash
npx playwright test -c .claude/skills/betpredict-verify/scripts/pw.config.mjs e2e/<spec>.mjs --trace off --reporter=list
```

- Run the specs that touch the changed pages (`grep -ln "/builder" e2e/*.spec.mjs`), not the
  whole suite, unless the change is cross-cutting. The page-speed check is its own project:
  `--project vitals e2e/vitals.spec.mjs`.
- Text can wrap differently here than in CI's browser, so a target-size or overflow check can pass
  here and fail there (iteration 131: stacked 17 px links hidden by wrapped names). Give small
  stacked links `ext-link` (24 px high) rather than trusting the local pass.
- The offline worker (`/sw.js`) answers requests before `page.route` sees them, so the config blocks workers;
  a spec that needs it sets `test.use({ serviceWorkers: 'allow' })`. `context.setOffline` does not reach the
  worker's own requests: cut the connection with the relay in `e2e/offline.spec.mjs`.
- No push service can be reached from a test: replace `PushManager.prototype.subscribe`, and hand the real worker a
  message with CDP's `ServiceWorker.deliverPushMessage` (last test of `e2e/offline.spec.mjs`).
- CI runs Playwright's headless shell, not the full Chromium used here: it lists no notifications, for one. A spec that
  passes here and fails there: run it with
  `CHROMIUM_PATH=/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell`.
- A long e2e run may be moved to the background; wait for its completion notice before
  committing.

## The whole app locally

`npm run demo` runs the real server, Redis and settlement on two weeks of sample matches. Here, start a Redis
first (`redis-server --port 6390 --save "" --daemonize yes`), then in the background:
`DEMO_REDIS_URL=redis://127.0.0.1:6390/9 PORT=3055 node scripts/demo.mjs` (after `npm run build`). Open every
changed page with Playwright at 1280 and 375 px and list responses of 400 and above: this found a missing script
file that the e2e suite had not (iteration 186). The age question comes first on a new browser. `npm run update`
gets no matches here: the sources are blocked.

## Before saying "done"

State what ran and passed, and what did not run (e.g. "e2e left to CI").
