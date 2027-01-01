# Testing

How BetPredict is tested, how to run each layer, and what the gates are. The detailed matrix
of test IDs (CALC-, ACC-, ADM-, SEC- and so on) is in [`TEST.md`](../TEST.md) at the repository root.

## Layers

| Layer | Tool | Where | Notes |
|---|---|---|---|
| Unit | Vitest | `tests/shared`, `tests/scripts`, `tests/server` (`node` project) | pure logic with exact expected values: money, odds, scoring rules, calibration, settlement, identity |
| Data layer contract | Vitest | `tests/scripts/db.test.mjs` | the same suite runs on `memoryKv` and on a scripted `redisKv` |
| Integration, real Redis | Vitest | `tests/scripts/db-redis.integration.test.mjs` | runs only with `REDIS_TEST_URL` set to a disposable database, 2 or higher. This file flushes the database before it (14 for 15), which must be empty. CI uses a Redis service on database 15 |
| API | Vitest + supertest | `tests/server/*` | the real Express app over in-memory storage; auth, CSRF, ownership, admin, metrics, config |
| Startup | Vitest | `tests/server/config.test.mjs` | spawns `server/index.mjs` with a bad setting and expects exit 1 |
| UI | Vitest + Testing Library (jsdom) | `tests/ui` (`ui` project) | role- and label-based queries, focus traps, accessibility attributes |
| End-to-end | Playwright (Chromium) | `e2e/` | production build on `e2e/server.mjs` (in-memory storage, scripted model, no network); desktop 1280 px and mobile 375 px (320 px set per test); sideways scroll is measured as `scrollWidth − clientWidth`, because with `isMobile` Chrome widens `innerWidth` to fit overflowing content (B-36) |
| Whole app, by hand | `npm run demo` | `scripts/demo.mjs`, `scripts/lib/demo-data.mjs` | the real server and Redis with two weeks of sample matches: use it in place of the live site while deployments are paused |
| Container | Docker + curl, Trivy | CI job `image` | builds the image, checks live/health/site, non-root, clean `SIGTERM`, no fixable HIGH/CRITICAL |
| Secrets | gitleaks | CI job `secrets` | the whole history |
| Docs | Vitest | `tests/scripts/docs.test.mjs` | every setting the code reads is in `.env.example` and the README; every route is in the README's API table; named paths and npm scripts exist |

## Commands

```bash
npm test                         # all Vitest projects
npm run coverage                 # with coverage; fails below 85 % on any metric
REDIS_TEST_URL=redis://127.0.0.1:6379/15 npm test   # include the real-Redis integration tests
npm run lint && npm run typecheck
npm run verify                   # lint, type check, coverage, build: what a commit must pass
npm run e2e                      # Playwright (builds first)
```

## Gates

CI (`.github/workflows/ci.yml`) runs on every push and pull request: `verify` (lint, type check,
coverage gate with a Redis service, build, `npm audit --omit=dev --audit-level=high`), `e2e`,
`image` and `secrets`. A failing gate is fixed, never skipped or loosened to get a green build.

## Conventions

- A bug fix starts with a test that fails for the reported reason; the commit says so.
- Tests never touch the developer's Redis database 0, the network or a paid API: providers are
  faked with recorded fixtures (`tests/scripts/fixtures`), and the model with a scripted client.
- Time is injected (`now`), never read inside the logic under test.

## Latest results

Branch head `2539131` plus the documentation in this commit; load average 1.7 to 4.1 during the run.

| Check | Command | Result |
|---|---|---|
| Lint | `npm run lint` | **pass** |
| Type check | `npm run typecheck` (`shared/`, `server/`, `scripts/`) | **pass**, 0 errors |
| Unit, integration, API, UI tests + coverage | `REDIS_URL=redis://127.0.0.1:6399 REDIS_TEST_URL=redis://127.0.0.1:6379/15 npx vitest run --coverage` | **1197 / 1197 passed**, 89 files (real-Redis integration tests included). Coverage: statements 98.24 %, branches 92.88 %, functions 98.11 %, lines 99.22 % (gate 85 %) |
| Build | `npm run build` | **pass**; main chunk 316.82 kB (103.84 kB gzip) |
| Dependencies | `npm audit` | **0 vulnerabilities** |
| End-to-end | `npm run e2e` (Playwright, desktop + 375 px) | **15 / 15 passed** (2.1 min) |
| Container | build, run with scratch Redis, `/api/live` `/api/health` `/`, `migrate`, `docker stop` | **pass**: 200/200/200, uid 1000, exit 0 |
| Image scan | Trivy 0.58.1, HIGH/CRITICAL | **0** (46 before the runtime stage dropped npm and ran `apk upgrade`) |
| Secret scan | gitleaks v8.24.2, 111 commits | **0** after allowlisting 146 reviewed false positives |
| Benchmark | list 200 saved accumulators, local Redis, 30 runs | median **55.7 → 5.6 ms**, p90 95.9 → 13.1 ms |
| CI on GitHub | — | **not run**: the branch has not been pushed in this loop, so the new `image` and `secrets` jobs have never run there |

## Known issues

- **B-15:** Testing Library's `getByRole` checks each candidate's ancestors for visibility with
  `getComputedStyle`, about 1 s per query on a page with ~60 buttons in jsdom. On a loaded
  machine the heaviest UI tests ran past their limits. Those tests now use `visible()` from
  `tests/ui/queries.js`: the same role-and-name match, then a visibility check on the matches
  only (no looser; see `tests/ui/queries.test.jsx`). Use it in a new UI test that queries a large
  page. If a UI test still times out under load, re-run its file alone. A test that fails alone
  is a real failure.
