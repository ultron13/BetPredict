# BETPREDICT hardening: iteration log

Numbering: iterations 1–5 (loop 1), 6–7 (loop 2, headed "Loop 2, iteration 1/2"), 8–14 (loop 3,
one combined entry), then one heading per iteration from 15 (RALPH_LP.md).

Iteration 1: bootstrap/discovery, no code (baseline vitest 1124/1124; 0 P0, 5 P1).

Iteration 2: B-01 done (`15f5381`), B-03 done (`14919aa`), B-02 done (`f6989b9`).
Iteration 3: B-08 done (`7c59725`), B-09 done (`fb8adc6`), B-18 done (`db7cd9c`); B-15 e2e part (`626d649`).
Iteration 4: B-06 done (`d6740e1`).
Iteration 5: B-05 done (`3687edd`).

Iteration 6 (loop 2, 1): B-07 done (`4ded389`), B-04 done (`dcbfcd5`).
Iteration 7 (loop 2, 2): B-21 and B-22 done (`d0b1362`, `1af1bf4`); B-12 blocked.
Iterations 8–14 (loop 3): B-23, B-17 (`9a3acbc`); B-24 (`496e8d2`); B-19 (`10e4d3f`); B-25 (`72ed096`); B-26 (`4c93fe6`); B-27 (`e112e4d`); B-28 (`2539131`).
Iteration 15: sweep (`1b1e720`): B-32 (P1), B-33, B-34, B-36 (P2), B-35 (P3) found.
Iteration 16: B-32 done (`b92bdb6`).
Iteration 17: B-37 done (`f8a9dd9`).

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

## Iteration 25 (2026-12-09): sweep
- Baseline: verify pass at `9cde924` (1255 passed, 11 skipped; coverage 98.11 %; load ~5). e2e not re-run (no code change since `ccc2888`, 17/17).
- Re-audited Operations (68) and Observability (70), the lowest scores:
  - External calls: every `fetch` has a timeout and bounded retries.
  - Container: `docker build` of the current tree (with `otpauth`), then CI's smoke steps on scratch containers (port 3097; removed afterwards). health, live and site 200; uid 1000; one `rl:*` key in Redis; `SIGTERM` exit 0. A bad `MFA_KEY` gave exit 1 with `config_invalid` and the value was not printed. Trivy 0.58.1: 0 HIGH/CRITICAL.
  - Docs against code: every metric the alert rules name exists. The new log events are documented. One description was wrong (`rate_limit_store_fallback` "until restart"); I corrected it.
- Blocked items: no owner answers (B-10, B-11, B-12).
- New: B-40 (P2): failed sign-ins are only generic request lines, with no reason, no client address and no alert.
- Re-scored: Security 78 → 80, Authorization 85 → 86. Operations and Observability unchanged (evidence in `docs/ENTERPRISE_AUDIT.md`).
- Compacted iterations 6–17. Refreshed REPORT, TECHNICAL_DEBT and ROADMAP.
- §7 check: not met. B-40 and B-31-b-2 are open P2, and this sweep found a new P2, so another sweep with no new P0–P2 is needed.
- Next: B-40 (small, security), then B-31-b-2.

## Iteration 26 (2026-12-09): B-40
- Baseline: verify pass at `4449919` (1255 passed, 11 skipped).
- Test first: `tests/server/auth-failures.test.mjs`. All 5 cases failed for the right reason: no `bp_auth_failures_total` line ("expected null to be +0") and no `auth_failed` lines ("expected [] …").
- Change (commit `5ca5bdb`):
  - `server/auth.mjs` `authFailed(req, reason, userId)`, called for a wrong password or unknown email (same reason, no user id), a disabled account, a wrong code (sign-in, enable, disable), a wrong password on account routes, and both limiters' 429.
  - `server/metrics.mjs`: `bp_auth_failures_total{reason}`, with every reason starting at 0.
  - `createApp` passes the counter in.
  - Docs: two alert rules and the event in OPERATIONS.md; a security-events row in SECURITY.md with log retention, since client addresses are personal data; the README metric list.
- Verify after: verify pass (1260 passed, 11 skipped; coverage 98.12 %); e2e 17/17 (2.4 min, load ~6). Real Redis not re-run: no storage change.
- Self-review: I first wrote the second-factor branch with a stray `finishLogin()` call, which would have broken successful sign-ins with a code. I rewrote it before any test ran, and the MFA sign-in tests pass.
- Re-scored: Observability 70 → 72.
- Found: none new.
- Not done / risks:
  - Thresholds in the alert rules are starting points; there is no production traffic to tune them.
  - Failed sign-ups (`409 email_taken`) are not counted.
  - Next: B-31-b-2 (two-step sign-in screens), the last open P2.

## Iteration 27 (2026-12-09): B-31-b-2
- Baseline: verify pass at `ac6ba65` (1260 passed, 11 skipped).
- Test first:
  - `tests/ui/two-step.test.jsx`: all 5 cases failed ("Unable to find a label with the text of: Authentication code"; no "Two-step sign-in" region).
  - The new admin-column assertion failed ("Unable to find an element with the text: On").
- Change (commit `a267129`):
  - `src/lib/auth.js` and `useAuth`: `code` on sign-in, plus `mfaSetup`, `mfaEnable` and `mfaDisable`.
  - `AccountMenu.jsx`: a code step on `mfa_required`, which is not shown as an error, with a way back to the password step; a Two-step sign-in section in settings (setup with password, then the grouped key, the `otpauth://` link and a first code, then the recovery codes shown once; turn-off with password and code).
  - The admin users table gets a column. The e2e server gets an `MFA_KEY`, and E2E-07 runs the whole journey in Chromium.
  - README and SECURITY are updated; the "API-only, do not enable" warning is gone.
- Verify after:
  - First full run, at load 9.0: verify failed with 2 UI timeouts (`a11y.test.jsx` "assistant panel …", `builder.test.jsx` "starts empty …"). Both pass alone (52/52), so they are flaky under §5.9; B-15 is back at load 9.
  - In the same run, E2E-07 hit the 30 s per-test timeout. The trace showed every step passed and the last started at 29.9 s. I gave this one new test a 60 s budget, with the reason in a comment and no assertion changed.
  - Re-run at load ~5.5: verify pass (1265 passed, 11 skipped; coverage 98.09 %); e2e 18/18 (2.1 min).
- Self-review: an unknown error field on the code step points at the code input, not the password. Codes are trimmed before sending. The recovery list is gone after "I have saved these codes".
- Found: B-41 (P3), recovery codes cannot be renewed.
- Re-scored: Authentication 75 → 80.
- §7: no P0–P2 item open now. A sweep with no new P0–P2 is still needed (iteration 28 is not a 5th, but the last sweep, 25, found B-40), so the next iteration is a sweep.

