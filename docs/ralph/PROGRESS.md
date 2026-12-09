# BETPREDICT hardening: iteration log

Numbering: iterations 1–5 (loop 1), 6–7 (loop 2, headed "Loop 2, iteration 1/2"), 8–14 (loop 3,
one combined entry), then one heading per iteration from 15 (RALPH_LP.md).

Iteration 1: bootstrap/discovery, no code (baseline vitest 1124/1124; 0 P0, 5 P1).

## Iteration 2 (2026-12-09): B-01, B-03, B-02
- Baseline re-check: the branch was unchanged since iteration 1's green baseline (docs only), so
  the full checks ran once after the changes (below).
- **B-01** `15f5381`: `shared/money.mjs` does exact decimal money (BigInt, rounded once, half
  away from zero). `slipSummary`, `settleSlip`, `settleTracked`, `trackerSummary` and
  `profitSeries` use it. Stored stake and cash-out are kept in whole cents. Real bug shown by
  a test: a stake of 1 at 1.015 showed a 1.01 return; the exact figure is 1.02. Tests:
  `tests/shared/money.test.mjs` (9). With the `slip.mjs` change stashed, 3 of them fail.
- **B-03** `14919aa`: sign-up throttle per address, 5 per hour (`registerLimitPerWindow`;
  the e2e server sets 1000). Test `B-03-1`; it fails with the limiter removed.
- **B-02** `f6989b9`: `kv.batch()` (MULTI/EXEC on Redis, synchronous in memory). It is used for
  saved accumulators and conversations (save, update, delete). A save racing past the
  per-user limit rolls itself back by position. Contract tests B-02-1..3 run on both
  adapters; all 6 fail before the change. Also checked against the local Redis container:
  batch applied with its TTL, and an unknown op rejected with nothing written.
- Verify (run this iteration): `npm run lint` pass; `npx vitest run --coverage` 1140/1140,
  85 files, statements 98.29 %; `npm run build` pass; `npm audit` 0. The suite passed with the
  dev servers running (no B-15 timeouts this time).
- No dependencies added. New finding: B-18 (user deletion is not batched).

## Iteration 3 (2026-12-09): B-08, B-09, B-18 (+ B-15 e2e)
- Baseline: unchanged since iteration 2's green run except the data snapshots the running API
  rewrites (not committed). Full checks ran after the changes.
- **B-08** `7c59725`: tracked bets keep `audit` entries `{ at, field, from, to }` for stake,
  cashOut, currency and placedAt. Server-built (a client-sent `audit` is ignored), capped at
  50, owner-only. Test B-08-1 on both kv adapters (failed before).
- **B-09** `fb8adc6`: tests show settlement and mixed-leg stamping are already idempotent: a
  re-run changes nothing (settledAt included) and counts 0, and a later conflicting score
  cannot flip a result. No code change. While writing it, I checked that the result matcher keeps
  U19, B-team and women's sides apart from the senior team (probe; no cross-match).
- **B-18** `db7cd9c`: deleting a user gathers every key, then makes one `batch()`. Test B-18-1
  failed before the change: a failure part-way left the user half deleted.
- **B-15 (part)** `626d649`: e2e UI-RESP-01 loads every page and took 28.7 s of a 30 s
  budget (all assertions passed at 120 s); it now has 90 s.
- Verify (this iteration): `npm run lint` pass; `npx vitest run --coverage` 1147/1147, 86
  files, statements 98.3 %; `npm run build` pass; `npm audit` 0; `npm run e2e` 15/15 (after
  `626d649`; the run before it had 14/15, UI-RESP-01 timing out).
- No dependencies added. All P1 items are now done. Type check is still not configured (B-06),
  so the completion bar is not met.

## Iteration 4 (2026-12-09): B-06
- Baseline: green at `8155438` (iteration 3). Only the data snapshots the running API
  rewrites were modified (not committed).
- **B-06** `d6740e1`: `tsconfig.json` (`allowJs`, `checkJs`, `noEmit`, non-strict) over
  `shared/**/*.mjs`; `npm run typecheck`; added to `npm run verify` and to CI after lint.
  It reported 22 findings. 21 were inference gaps in untyped JS, fixed with JSDoc on
  destructured options, an explicit `any[]`, and `Number()` around boolean subtraction (same
  result). One was a real defect: `slateZone()` defaulted to `process.env` without a guard, so it
  throws where there is no `process`. It now uses `globalThis.process?.env`. Test B-06-1
  fails without the fix and passes with it.
- **Dependency added:** `typescript` ^5.9.3, dev only, no runtime code. Why: it is the
  standard checker for JS via `checkJs`, needs no source rewrite, and the loop requires a
  passing type check. `@types/node` was not needed for `shared/` (types: []).
- Verify (this iteration, after the change): `npm run lint` pass; `npm run typecheck` pass;
  `npx vitest run --coverage` 1148/1148, 86 files, statements 98.3 %; `npm run build` pass;
  `npm audit` 0. e2e was not re-run: nothing in this change reaches the UI beyond
  `slateZone`, which the UI does not import. Last run: 15/15 in iteration 3.
- State: every P1 is done, B-10/B-11 are blocked with questions, and there is no P0. New
  finding: B-19 (widen the type check).

## Iteration 5 (2026-12-09): B-05
- Baseline at `41611f0`: all checks had passed in iteration 4.
- **B-05** `3687edd`: every response sets `X-Request-Id`. A well-formed incoming id
  (`[A-Za-z0-9._-]{8,64}`) is kept; anything else is replaced with a UUID, so a client cannot
  inject into logs. `request_failed` log lines and 500 bodies carry `requestId`. Test B-05-1
  failed before the change. Three existing tests compared the 500 body exactly; they now
  expect the id, which is the documented change.
- Verify (this iteration): `npm run lint` pass (after fixing one useless escape in the new
  test); `npm run typecheck` pass; `npm run build` pass; `npm audit` 0.
  `npx vitest run --coverage`:
  - first run: 2 failures;
  - second run: 14 failures, all `Test timed out in 5000ms`, at load average 9-11 while an
    earlier verify command was still running in the background;
  - third run, alone at load ~5: **1149/1149**, 86 files, statements 98.3 %.
  This is recorded under B-15; the timeouts are not hidden. e2e was not re-run, because the
  only UI-facing change is a response header. Last run: 15/15 in iteration 3.
- No dependencies added.

# Loop 2 (enterprise prompt, 3 iterations), started 2026-12-09 on `ralph/hardening` = `main` `09c3958`

## Loop 2, iteration 1: B-07, B-04
- **B-07** `4ded389`: `scripts/redis-backup.sh` (BGSAVE, wait for success, copy off the volume,
  sha256, keep N) and `scripts/redis-restore.sh` (checksum, restore into a NEW container,
  refuses the live name, rebuilds the AOF, restarts with the live flags, fails if the key
  count moves). `docs/operations.md`: backups, restore, switch-over, rollback, incidents.
  **Drill, run for real:** backed up the local Redis, restored it into a scratch container,
  compared every key by type and value hash (76/76 identical), restarted the copy (76
  keys, AOF on), and ran the API on it (same slate as live: 300 matches, 66 tickets). The
  scratch container was then removed. Not unit-tested: these are shell scripts. The drill
  is the verification.
- **B-04** `dcbfcd5`: `rev` on saved accumulators (1 on save, +1 per user edit; grading does
  not move it). `PUT` takes optional `ifRev`: stale is 409 `conflict` with `current`, and
  nothing is written. Read-check-write and delete are serialised per accumulator in the
  process. That also fixes a found race: a delete landing between an edit's read and write
  was undone. Client: edits per accumulator are queued with the revision the last one
  produced; a conflict reloads the latest version and keeps the message. Tests: B-04-1..5
  (db, both adapters), B-04-4 (API), B-04-6/7 (client). All failed before the change; B-04-5
  was also shown failing with only the delete lock removed.
- Verify: lint, typecheck, build, audit 0 and e2e 15/15 passed. vitest 1159/1160: one UI
  timeout (`builder` "shows more matches", 45 s) that passes alone in 7.4 s and does not reach
  the changed code (B-15).

## Loop 2, iteration 2: B-21, B-22; B-12 blocked
- Found while reviewing B-12: no password change, no password reset, and no self-service
  account deletion.
- **B-21/B-22** `d0b1362` (API) and `1af1bf4` (UI): `POST /api/auth/password` and
  `DELETE /api/auth/me`, both password-confirmed and throttled per account and IP like sign-in.
  Password change ends every session and renews this one. Delete is one transaction (B-18),
  with a last-admin guard. UI: Account settings in the account menu. Tests: 4 API (failed
  before), 3 UI (failed before).
  **Checked in the browser against the live API:** changed the password (old password 401, new
  200, this tab still signed in), then deleted the account (dialog closed, signed out, login
  401, and no Redis key left for the user id or email). The throwaway account was created for
  this and removed by the test itself. Added a hidden username field after Chrome's password-form
  hint.
- `fb32b1e`: README API reference (password, delete, rev / ifRev, audit).
- **B-12 → blocked:** needs an email provider (paid service, holds addresses). Question recorded.
- Verify: lint, typecheck, build, audit 0 and e2e 15/15 passed. Full vitest run: 1167/1169, 2
  UI failures under load (one 30 s timeout, one 1 s `findBy`), both passing alone. The UI
  project rerun alone passed 344/344, and the node project passed in full in the same run, so
  all 1169 pass. Recorded under B-15.
- No dependencies added in loop 2.

## Loop 3 (enterprise transformation prompt), 7 iterations
- 1 Baseline at `8d0e28a`: lint, typecheck, audit 0, vitest 1173/1173, build pass. B-16/B-20 were done but unrecorded.
- 2 `9a3acbc` startup config checks, CORS default (B-23, B-17). Startup test shown failing on the old entry (PORT=abc ran on 3001).
- 3 `496e8d2` access log, /api/metrics, /api/live (B-24). Checked against the live server.
- 4 `10e4d3f` type check of server/ and scripts/ (B-19): 96 findings, none a runtime bug.
- 5 `72ed096` Dockerfile, compose, CI image job (B-25). Container run verified.
- 6 `4c93fe6` gitleaks + Trivy (B-26): 146 false positives allowlisted; image 46 → 0 HIGH/CRITICAL.
- 7 `e112e4d` stale offline snapshots (B-27, test failed first); `2539131` N+1 list reads (B-28,
  55.7 → 5.6 ms median); docs set; full regression: vitest 1197/1197, e2e 15/15, all gates pass.

## Iteration 15 (2026-12-09): sweep
- Baseline: verify pass at `902716b` (1193 passed, 4 real-Redis tests skipped: no `REDIS_TEST_URL`; load 1.4 → 5.4 during the run because the dev servers and auto-update were running); e2e not run (no code changed; last 15/15 at `2539131`).
- Test first: not applicable (sweep: no code changes).
- Re-audited the two lowest areas. **Performance:** latency script (scratch `sweep/lat.mjs`) against a separate API on :3095 with live data: `/api/stats` ~0.5 s CPU per request, recomputed on every call; at concurrency 10, p50 2.0 s, max 18.6 s, and `/api/dates` stalled to 4.4 s → B-32 (P1). Gzip sizes fine (slate 84 KB). **Accessibility:** Playwright script (scratch `sweep/a11y.mjs`), 12 pages × 320/1280 px × light/dark: no unnamed controls, unlabelled inputs or missing alt text; sideways scroll at 320 px on four pages (B-33), contrast 1.71:1 / 3.48:1 / 4.30:1 (B-34), 20 px links on `/sources` and widespread < 44 px targets (B-35, P3), and the existing 320 px e2e check misses the overflow (B-36).
- Blocked items B-10, B-11, B-12: no owner answer in the repo; still blocked.
- Re-scored: Performance 65 → 55, Accessibility 68 → 60 (evidence in ENTERPRISE_AUDIT.md). Added priorities to B-29..B-31; B-31 to be split (a: admin audit log, b: TOTP) before work starts.
- Found: B-32 (P1), B-33, B-34, B-36 (P2), B-35 (P3).
- Not done / risks: `RALPH_LP.md` (the owner's loop spec) is untracked and was left as it is; `public/data/**` is modified by the running app's auto-update and was not committed. Next iteration: B-32 (the only open P1).

## Iteration 16 (2026-12-09): B-32
- Baseline: verify pass at `1b1e720` (1193 passed, 4 skipped); e2e not run before the change.
- Test first: `tests/server/compute-cache.test.mjs` failed before the change: `computeStats` "expected to be called 2 times, but got 4"; `summariseSlates` "1 time, got 2"; `/api/stats` bodies differed (`updatedAt` regenerated). After the first fix, a concurrency case (8 requests on an empty cache, slow store) failed with "getSlates expected 1 call, got 8": the cache stored values only after the build, so bursts at each TTL expiry rebuilt in parallel.
- Change: `server/app.mjs`: `cached()` stores the in-flight promise and drops failed builds; `/api/stats` (per `days`), `/api/accumulators/history` (per `status`), `/api/dates` and the assistant's stats use it. Keys are bounded by the existing validation. Cached objects are only read (checked `assistant.mjs`, `slip-tools.mjs`). Commit `b92bdb6`.
- Verify after: verify pass (1200 passed, 4 skipped; coverage 98.21 % statements); e2e 15/15 (3.7 min; load 6–10 with the dev servers running). Latency script against a scratch API on :3095 (live data, 300 requests per route at concurrency 10, load ~5–6): `/api/stats` p50 81 ms, p95 171 ms (before: p50 2,020 ms, run not finished in 5 min); `/api/dates` p50 51 ms; the whole script finished in under a minute.
- Found: B-37 (P2): `/api/slate` (1.29 MB) and history are serialised and compressed on every request; slate p50 993 ms, p95 2,020 ms at concurrency 10.
- Not done / risks: before and after latency were taken at different machine loads (2–4 vs 5–6); the gain is far larger than that difference. Next: B-37 or the a11y items (B-36 first, then B-33, B-34).

## Iteration 17 (2026-12-09): B-37
- Baseline: verify fail → flaky: `tests/ui/builder.test.jsx` "starts empty and adds selections from the picker" hit its 30 s timeout at load ~7 (dev servers and auto-update running); the file alone passed 23/23 (B-15, §5.9). e2e not run before the change.
- Test first: `tests/server/body-cache.test.mjs` failed before the change for both routes: `JSON.stringify` ran on the second request ("expected 1 to be +0"); the ETag was Express's per-request weak one (`W/"511-…"`); no `Content-Encoding: gzip` for a gzip client (the bodies were under the compression threshold).
- Change: `server/app.mjs`: `jsonBody()` builds the text, its gzip (async zlib) and a strong ETag once, cached as `slate-body:{date}` and `history:{status}`; `sendBody()` answers 304 for a matching `If-None-Match`, cached gzip with `Vary: Accept-Encoding` for gzip clients, the text otherwise. 404 for unknown dates unchanged. Commit `f8a9dd9`.
- Verify after: verify pass (1209 passed, 4 skipped); e2e 15/15 (2.8 min). Latency script (scratch API :3095, live data, 300 requests at concurrency 10, load 2.3–5): `/api/slate` p50 81 ms, p95 152 ms (iteration 16: 993 / 2,020 ms at load 5–6); history 44 / 57 ms (was 262 / 319); `/api/stats` 31 / 46 ms. curl: strong ETag, gzip 84,153 bytes, 304 on `If-None-Match`.
- Found: B-38 (P3): the cache keeps an entry for every date requested (including dates without a slate) until the next refresh.
- Not done / risks: before and after loads differ (5–6 vs 2–5); the gain is an order of magnitude, far beyond that. Next: the a11y items (B-36 first so B-33 can be proven, then B-34), or B-30.

## Iteration 18 (2026-12-09): B-36, B-33, B-34 (a11y, one area)
- Baseline: verify pass at `f60df3a` (1209 passed, 4 skipped). e2e not run before the change.
- Test first:
  - B-36: with four older days and the next-day slates added to `e2e/server.mjs`, the 320 px check still passed. A probe (320 px, `isMobile`) found the cause: `scrollWidth − clientWidth` was 173 px on `/predictions`, `/insights`, `/results` and 4 px on `/accumulators`, while `scrollWidth − innerWidth` was 0, because Chrome widens `innerWidth` to fit overflow with `isMobile`. Switched to `clientWidth`; UI-RESP-01 then failed "/predictions scrolls sideways by 173px" and E2E-12 by 118 px at 375 px.
  - B-34: new e2e contrast checks (both themes) failed with "\"Wed 9 Dec\" is 3.48:1" (light) and "1.71:1" (dark), the sweep 15 numbers.
- Change:
  - `2633c66` (B-33): `.datenav-strip` is `position: relative`, so the chips' sr-only text is clipped with the strip; the day switch's buttons may wrap on a phone.
  - `8e7d8e2` (B-36): the fixture and measurement above.
  - `dc841e9` (B-34): selected-button `.muted` and counts take `--on-accent`, with an outlined pill; `.sporttab-count` uses `--ink-2`.
- Verify after: e2e 17/17 (2.7 min; 3 new checks). First verify: 1 failure, `tests/ui/a11y.test.jsx` "the assistant panel, when open, names every control too" timed out finding the textbox at load ~6. The file alone passed 29/29 and a second full verify passed (1209 passed, 4 skipped; coverage 98.21 %). This is B-15; the test uses jsdom and loads neither `styles.css` nor `e2e/`. Probe after the fix: overflow 0 on five pages at 320 and 375 px in both themes; ratios light 4.96–17.28, dark 4.92–8.26.
- Found: none new.
- Not done / risks:
  - The commits were split from one verified tree. The final tree was verified; the two intermediate commits were not run separately (the contrast CSS does not change widths).
  - Live data was not re-probed, since the dev server serves whatever the auto-update wrote.
  - Next: B-30 (atomic lock release); sweep at iteration 20.

## Iteration 19 (2026-12-09): B-30
- Baseline: verify **not clean**. It ran while I wrote the new test and picked up that test (failing, as intended), plus two B-15 UI timeouts (`a11y.test.jsx` assistant panel; `builder.test.jsx` picker) at load ~7.
- Test first: `tests/scripts/store.test.mjs` (mock) and new `tests/scripts/store-redis.integration.test.mjs` (db 15; only `lock:refresh` is touched). After the release's first command, the lock is deleted and re-taken by `b`, then the test asserts `b` still holds it. My first version hooked only `GET` and was wrong: the fix sends no `GET`, so the race never ran. It now hooks whichever command comes first and asserts the hook fired. With the old code, both fail ("expected null to be 'b'": b's lock was deleted); with the fix, both pass.
- Change: `scripts/lib/store.mjs`: `RELEASE_LOCK_LUA` (GET == owner → DEL), used by `releaseLock`. Commit `0088fed`.
- Verify after:
  - verify: 1 failure (B-15, assistant panel). The two UI files alone: 52/52. A second full verify passed (1210 passed, 7 skipped; coverage 98.21 %).
  - Full run with `REDIS_TEST_URL=redis://127.0.0.1:6379/15`: every non-UI test passed; 2 failures, both B-15 UI timeouts.
  - e2e: 17/17 (2.0 min).
- Found: none new. B-15 is getting worse: the assistant-panel test failed in 3 of the last 4 full runs on this machine (dev servers and auto-update running).
- Not done / risks:
  - Next: B-15, since flaky gates now cost a re-run every iteration and erode trust in the suite.
  - Iteration 20 is a sweep, so B-15 moves to 21 unless the sweep re-ranks it.

