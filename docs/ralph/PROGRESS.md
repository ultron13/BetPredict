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

Iteration 18: B-33 done (`2633c66`), B-36 done (`8e7d8e2`), B-34 done (`dc841e9`).
Iteration 19: B-30 done (`0088fed`).
Iteration 20: sweep (`a47c057`): B-39 (P3) found; Performance 55 → 72, Accessibility 60 → 70.

Iteration 21: B-15 done (`da616d6`).
Iteration 22: B-29 done (`0c297db`).

Iteration 23: B-31-a done (`853b905`).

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

## Iteration 28 (2026-12-09): sweep
- A sweep because no P0–P2 item was open (§4). Baseline: verify pass at `2be9d78` (1265 passed, 11 skipped; coverage 98.09 %). e2e not re-run (no code change since `a267129`, 18/18).
- Re-audited Accessibility (70), the lowest score not audited since its code changed. Operations (68) was covered at sweep 25 with nothing changed since.
- Method: scratch Playwright scripts (Chromium) against `node e2e/server.mjs` on port 4391, stopped afterwards; nothing added to the repo.
  - The full two-step flow at 1280 and 320 px in both themes: contrast of every text node, overflow, targets, focus after each step, `aria-describedby`.
  - Tab order at 375 px.
  - The Sign in button's name at five widths.
- Code read since sweep 25: B-40 and B-31-b-2 found no issue (no secret in logs; constant-time recovery compare).
- New:
  - B-42 (P2): Sign in is a bare `button` at ≤ 720 px, from the CSS rule added on 2026-12-05 (`02259a4`). Sweep 20 missed it, and its claim is corrected in the scorecard.
  - B-43 (P2): focus drops to `<body>` after a mouse submit of the password step, after "Turn on" and after "I have saved these codes"; the code hint is not linked.
  - B-35 (P3) gained two small targets.
- False alarms checked: the missing outline (focus is drawn with a box shadow); "unnamed" drawer links (named when open, and skipped by Tab when closed).
- Blocked: no owner answers (B-10, B-11, B-12).
- Re-scored: Accessibility 70 → 66.
- Compacted iterations 18–20. Refreshed REPORT, TECHNICAL_DEBT and ROADMAP.
- §7: not met; B-42 and B-43 are open P2.
- Next: B-42 (smallest), then B-43.

## Iteration 29 (2026-12-09): B-42, B-43 (a11y, one area)
- Baseline: verify pass at `9aa0d38` (1265 passed, 11 skipped).
- Root cause of B-43 at sign-in: the code field took the password field's place in the form, so React reused that `<input>`. `autoFocus` runs only on mount. Enter worked because focus was already in that input; a mouse submit left focus on the button, which is disabled while waiting, so focus fell to `<body>`.
- Test first:
  - `npx vitest run tests/ui/two-step.test.jsx`: 3 failed on `toHaveFocus` (code field after a click submit, the recovery list after "Turn on", the heading after turn-off).
  - `npx playwright test -g "B-42|E2E-07 two-step"` (after `npm run build`): 3 failed. E2E-07 on `toBeFocused()` for "Authentication code"; B-42 at 375 and 320 px on "element(s) not found" for `button "Sign in"`.
- Change (commit `91dee94`):
  - B-42: `src/styles.css` hides `.account-label` visually (the `sr-only` pattern) at ≤ 720 px.
  - B-43: `AccountMenu.jsx` keys the code field and focuses it in an effect, and adds the hint to `aria-describedby`. `TwoStepSection` moves focus to the recovery list (`tabIndex=-1`) after "Turn on", and to the heading after "I have saved these codes", Cancel and turning it off.
- Verify after: verify pass (1266 passed, 11 skipped; coverage 98.08 %); e2e 20/20 (2.2 min, load ~4.5), including the 320 px no-sideways-scroll check, which matters because a visually hidden label once caused B-33.
- Score: Accessibility is not re-scored here (scores move only in sweeps); the next sweep re-measures.
- Found: none new.
- §7: no P0–P2 item open. Iteration 30 is a sweep; if it finds no new P0–P2 item and the gates stay green, the completion conditions can be checked.

## Iteration 30 (2026-12-09): sweep
- Baseline: verify pass at `6492cc8` (1266 passed, 11 skipped).
- Re-audited Accessibility (66) and Operations (68), the two lowest scores.
- Accessibility (scratch Playwright scripts, nothing added to the repo):
  - 78 views of live data via the Vite dev server: 13 pages × 320, 375 and 1280 px × light and dark.
  - Unnamed controls read from the accessibility tree. Also checked: contrast against the effective background, sideways scroll, unlabelled inputs, images without `alt`, one `h1` per page.
  - Result: 0 problems.
  - Control: the same checks on `/sources` with an injected unnamed button, 1.92:1 text and a 2000 px block caught all three.
- Operations, restore drill:
  - `scripts/redis-backup.sh` of the live local instance into the scratchpad, then `scripts/redis-restore.sh` into a new container `bp-drill30` on :6391.
  - 87/87 keys byte-identical by `DUMP`.
  - The current API on the copy (port 3096, auto-update off) answered 200 on health, live, dates, slate and stats. Dates, slate and history bodies hashed the same as live; stats differs every call because of `updatedAt`.
  - My first API check read a wrong field (`matches` on the slate), so I restored again and compared hashes instead.
  - The container, volume and scratch servers were removed.
- Docs: corrected a stale debt line ("No MFA for administrators"). A cross-check found no fixed item listed as open. BACKUP_AND_RECOVERY.md has the drill record.
- Blocked: no owner answers (B-10, B-11, B-12).
- New P0–P2: none.
- Re-scored: Accessibility 66 → 72, Operations 68 → 70.
- Compacted iterations 21–22. Refreshed REPORT and TECHNICAL_DEBT.
- Gates on this sweep's tree (docs only since `91dee94`): verify pass (1266 passed, 11 skipped; coverage 98.08 %); e2e 20/20 (2.0 min, load ~4.6).
- §7 check:
  1. No open P0–P2 item; the open items are P3 (B-35, B-38, B-39, B-41, B-13, B-14) or blocked on the owner (B-10, B-11, B-12).
  2. This sweep found no new P0–P2 item.
  3. verify and e2e are green.
  4. REPORT, the scorecard, TECHNICAL_DEBT and ROADMAP agree with BACKLOG.

## Iteration 31 (2026-12-09): sweep (after completion)
- The loop restarted after iteration 30 printed the completion promise, so §7 called for a sweep first.
- Baseline: verify pass at `766a243` (1266 passed, 11 skipped; coverage 98.08 %).
- Method: re-measured Performance and Observability (72 each); sweep 30 had covered the lowest two. The current API ran on port 3098 against a restored copy of the live data (`bp-sweep31` on :6392, from the sweep-30 backup).
- Performance (the latency script from sweep 20): every route's p95 ≤ 155 ms at concurrency 10 (load ~4); no regression.
- Rate limiting: the first run hit 429 at 120/min, which is correct. I cleared `rl:*` in the scratch copy only and restarted with a high limit for measuring.
- Observability checks:
  - 2 failed sign-ins gave 2 `auth_failed` lines and `bp_auth_failures_total{reason="credentials"} 2`.
  - Metrics answered 401 without the token.
  - 1809/1809 request lines had a `requestId`.
  - No email, password or token appeared in the log.
- Cleanup: the scratch API, container and volume were removed.
- New P0–P2: none. Scores unchanged. Blocked: no owner answers.
- Compacted iteration 23. Refreshed REPORT.
- Gates: verify green at `766a243`; e2e 20/20 on the same code (sweep 30; only docs changed since).
- §7 check:
  1. No open P0–P2 item.
  2. This sweep found no new P0–P2 item.
  3. verify and e2e are green.
  4. REPORT, the scorecard, TECHNICAL_DEBT and ROADMAP agree with BACKLOG.


## User-features run (2026-12-18), branch `loop/user-delight-20261218`
- Owner asked for new functionality to make users happy, choice left to the loop. Run in a cloud session: `gh` had no valid token, so the branch is pushed but no PR was opened or merged.
- Added (one commit each): odds format (decimal / fractional / American); followed teams with a My teams filter and a Your teams panel; Tracker → Staying in control (weekly stake budget, extend-only cool-off that hides tips and the assistant; closes B-11); share an accumulator by link (`#slip=`); Add to calendar (`.ics`).
- Main-chunk gzip budget 117,000 → 118,000 B with the reason in BUILD_STATUS.md; the cool-off screen and calendar code load on demand.
- Gates: verify pass (2117 passed, 12 skipped; coverage 97.72 %). e2e not run here (Playwright's browser download is blocked in this sandbox); CI runs it on the PR.
