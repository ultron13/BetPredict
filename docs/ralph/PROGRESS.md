# BETPREDICT hardening: iteration log

Numbering: iterations 1–5 (loop 1), 6–7 (loop 2, headed "Loop 2, iteration 1/2"), 8–14 (loop 3,
one combined entry), then one heading per iteration from 15 (RALPH_LP.md).

Iteration 1: bootstrap/discovery, no code (baseline vitest 1124/1124; 0 P0, 5 P1).

Iteration 2: B-01 done (`15f5381`), B-03 done (`14919aa`), B-02 done (`f6989b9`).
Iteration 3: B-08 done (`7c59725`), B-09 done (`fb8adc6`), B-18 done (`db7cd9c`); B-15 e2e part (`626d649`).
Iteration 4: B-06 done (`d6740e1`).
Iteration 5: B-05 done (`3687edd`).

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

## Iteration 20 (2026-12-09): sweep
- Baseline: verify pass at `74573b4` (1210 passed, 7 skipped; coverage 98.21 %; load ~5). e2e not re-run (no code change since `0088fed`, 17/17). `npm audit`: 0 vulnerabilities.
- Re-audited Performance and Accessibility, still the lowest scores:
  - Latency script on a scratch API (:3095, live data, 300 requests per route at concurrency 10, load ~4.5): every route p95 ≤ 155 ms; `/api/slate` p50 89 ms; warm slate 3–6 ms in the access log; cold slate 365 ms; RSS 171 MB. Main chunk 316.82 kB (unchanged).
  - Playwright audit (12 pages × 320/375/1280 × light/dark, live dev server): only B-35. A re-probe waiting for data (4 day chips, 4-button day switch) gave overflow 0 at 320 and 375 px in both themes.
  - Read the server diff since sweep 15: every cache key is bounded by validation or is B-38; a refresh clears all keys.
- Blocked items: no owner answers (B-10, B-11, B-12).
- New: B-39 (P3, budgets not enforced). B-15 evidence updated (5 of 6 runs; the same two UI cases).
- Re-scored: Performance 55 → 72, Accessibility 60 → 70, Data integrity 85 → 86, Testing 88 → 86 (evidence in `docs/ENTERPRISE_AUDIT.md`).
- Compacted iterations 2–5. Refreshed REPORT, TECHNICAL_DEBT and ROADMAP.
- §7 check:
  - Not met. B-15, B-29 and B-31 are open P2 and actionable without the owner.
  - This sweep found no new P0–P2, so condition 2 holds until iteration 23.
- Next: B-15 (it costs a re-run every iteration), then B-29, then B-31.

## Iteration 21 (2026-12-09): B-15
- Baseline: verify pass at `a47c057` (1210 passed, 7 skipped; load ~4.6).
- Diagnosis (measured, not guessed):
  - Alone, "starts empty and adds selections from the picker" took 7.3 s (limit 30 s; it had failed at 30.6 s under load) and the assistant-panel test 3.0 s (failing at ~10 s in a 5 s `findByRole`).
  - A scratch timing copy of the builder test (deleted) gave: render 424 ms; each `getByRole('button', { name })` 600–1,126 ms; a click 100–180 ms.
  - With `hidden: true` the same query took 124 ms, and 61 `getComputedStyle` calls took 19 ms. So the cost is Testing Library's visibility walk over every candidate's ancestors, not the accessible-name computation.
- Test first: `tests/ui/queries.test.jsx` failed before the helper existed ("Failed to resolve import ./queries.js").
  - It covers visible matches, refusal of hidden ones (aria-hidden and display: none, "every match is hidden"; a `hidden` button has no name, so it is "Unable to find"), container scope, multiple matches, a hidden duplicate counting as a second match, `getAllByRole`, and `findByRole`.
  - My first draft used the `hidden` attribute for the duplicate and matched /hidden/ loosely. The duplicate case failed (no name, so no second match) and the loose regex hid the difference. Both are tightened.
- Change: `tests/ui/queries.js` `visible(container)`. The "Builder page" block (39 role queries; `queryByRole` absence checks left as they were) and the assistant steps use it. The assistant steps changed in two tests: the identical lines in UI-BTN-01 matched the same replacement. That is the same change, and both pass. No limit was raised and no assertion was removed. Commit `da616d6`.
- Verify after: the four slowest tests alone took 7.3 → 4.6 s, 3.0 → 1.4 s, 3.2 → 1.6 s and 6.0 → 4.1 s. Two back-to-back full verifies passed (1216 passed, 7 skipped; coverage 98.21 %) with the dev servers and auto-update running, at load 4.6 → 5.4. e2e not run (tests only).
- Found: none new.
- Not done / risks:
  - The earlier failures were at load 6–8; the after runs reached only 5.4.
  - Other UI tests still use `getByRole` on large pages. If one times out, convert it the same way (TESTING.md).
  - Next: B-29 (shared rate limits) or B-31 (split: admin audit log first).

## Iteration 22 (2026-12-09): B-29
- Baseline: verify pass at `cb36e64` (1216 passed, 7 skipped; load ~4.6–5.3).
- Test first: `tests/server/rate-store.test.mjs`, with the store written but not wired in. The cross-process cases failed: two apps with a limit of 4 gave six 200s; sign-in across two apps gave 401, 401 instead of 429, 429; no `rl:api:` key; no fallback warning. The store's own tests and the in-memory default passed. My first draft used `/api/sports`, which answers 404 with no slate (noise), so it was switched to `/api/dates`.
- Change: `server/rate-store.mjs` (no new dependency), commit `0c297db`.
  - `HIT_LUA` does INCR and sets the window as expiry on the first hit; `DECR_LUA` never creates a key or goes below 0.
  - On a Redis error it falls back to `MemoryStore` and logs `rate_limit_store_fallback` once.
  - `createApp({ rateLimitStore })` is passed to all six limiters (api, login, register, account, assistant, refresh), each with its own prefix. `index.mjs` wires Redis. Tests and e2e keep memory.
- Verify after:
  - verify: pass (1223 passed, 11 skipped; coverage 98.16 %).
  - `REDIS_TEST_URL=redis://127.0.0.1:6379/15 npx vitest run`: 1234/1234 (no UI timeouts), including the new db15 test: two clients add up, later hits do not extend the window, the counter resets, decrement is safe.
  - e2e: 17/17 (1.7 min).
  - By hand: two real API processes (:3095, :3096) on db15 with `RATE_LIMIT_PER_MIN=5`, alternating, gave 200 ×5 then 429 ×3. No fallback warnings. Test keys deleted.
- Found: none new.
- Not done / risks:
  - The running dev API (:3001) still has the old code until it is restarted.
  - Each API request now makes one Redis round trip for the general limiter.
  - No multi-replica deployment has been run.
  - Next: B-31 (split; B-31-a, the admin audit log, first).

## Iteration 23 (2026-12-09): B-31-a (B-31 split)
- Baseline: verify pass at `502776d` (1223 passed, 11 skipped).
- Split: B-31 became B-31-a (audit trail, this iteration) and B-31-b (admin TOTP, open P2, with a fix and a check written down).
- Test first: `tests/scripts/admin-audit-db.test.mjs` (4) and `tests/server/admin-audit.test.mjs` failed before the change: "db.recordAdminAction is not a function", "AUDIT_KEEP expected undefined to be 1000", GET /audit 404. The "admins only" case already passed (the router checks the role first). Later UI tests (`tests/ui/admin.test.jsx`, "Admin changes" panel) and the email-resolution cases also failed first.
  - My first panel test claimed an error state but only counted calls: a failed reload keeps the old data, as in every panel. It was split into an honest empty-and-reload test and a first-load failure test (alert with the server message, then "Try again").
- Change (commit `853b905`):
  - `scripts/lib/db.mjs`: `recordAdminAction` writes `admin_audit:{id}` and the index in one batch, keeps the newest 1000, and stores ids only. `listAdminActions` reads them.
  - `server/admin.mjs`: user, source and settings changes record before and after (only the fields asked for); a refresh start is recorded before the 202. Rejected changes record nothing. A failed audit write logs `admin_audit_failed` with the entry and the change stands.
  - `GET /audit?limit=` (1–200, default 50, `no-store`) resolves current emails when read.
  - `src/pages/Admin.jsx`: the "Admin changes" panel. README API row updated.
- Verify after: verify pass (1238 passed, 11 skipped; coverage 98.16 %); real Redis (db15) 1249/1249; e2e 17/17 (1.8 min).
- Found: none new.
- Not done / risks:
  - The trail is not tamper-proof: an admin with Redis access can edit it.
  - Admin actions taken by scripts (e.g. `create-admin`) are not in it.
  - Next: B-31-b (admin TOTP). Iteration 25 is a sweep.

## Iteration 24 (2026-12-09): B-31-b-1 (B-31-b split)
- Baseline: verify pass at `b3f84f9` (1238 passed, 11 skipped).
- Split: B-31-b became B-31-b-1 (server, this iteration) and B-31-b-2 (screens, open P2).
- Dependency: `otpauth` 9.6.0 (MIT; one dependency, `@noble/hashes` 2.4.0, MIT). It was chosen over `otplib` (six packages) and over hand-written TOTP (the brief prefers established libraries). Installed with `--save-exact`. `npm audit` and `npm audit --omit=dev --audit-level=high`: 0 vulnerabilities.
- Test first: `tests/server/mfa.test.mjs` failed ("Cannot find module ../../server/mfa.mjs"); the new `config.test.mjs` case failed on `mfaKey`. Then the docs test failed on the undocumented routes and the missing `.env.example` entry, and I fixed both.
- Change (commit `ccc2888`):
  - `server/mfa.mjs`: TOTP checks with ±1 step and replay refusal, AES-256-GCM secret encryption, and recovery codes stored as SHA-256 hashes.
  - `server/auth.mjs`: setup, enable and disable routes. Sign-in answers `mfa_required` and `invalid_code` only after a right password. One function checks codes and spends recovery codes.
  - `scripts/lib/db.mjs`: validated `mfa` and `mfaPending` fields. `publicUser` and `adminUser` gain `mfaEnabled` and never carry a secret.
  - `server/config.mjs`: `MFA_KEY` (32 bytes, hex or base64; the error never echoes the value). README and `.env.example` document it.
- Verify after: verify pass (1255 passed, 11 skipped; coverage 98.11 %); real Redis (db15) 1266/1266; e2e 17/17 (1.7 min). The RFC 6238 SHA-1 vectors pass (T=59 → 287082; T=1111111109 → 081804).
- Record:
  - My docs script stopped at CHANGELOG, which had a duplicate `**Added**` heading from iteration 23, so the state commit `bee70c6` went out without the changelog line and this entry. A follow-up commit adds them and merges the duplicate heading. No history was rewritten.
- Found: none new. B-31-b-2 is written up with a fix and a check.
- Not done / risks:
  - There are no screens yet, so an account that turns the feature on through the API cannot sign in through the site (SECURITY.md).
  - The last-used step is read, then written, so two simultaneous sign-ins with one code could both pass. Sign-in is throttled.
  - Losing `MFA_KEY` leaves only recovery codes.
  - Next: sweep (iteration 25), then B-31-b-2.

