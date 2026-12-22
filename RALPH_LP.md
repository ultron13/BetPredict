# BETPREDICT — Ralph loop: enterprise hardening (resumable, any number of iterations)

> **Status files changed (2026-12-22).** If this loop is run again, read and record open items in
> "Open items: the single register" at the top of `ENTERPRISE_PROGRESS.md`, and the iteration's
> evidence in that file's log, instead of `BUILD_STATUS.md` or `docs/ralph/BACKLOG.md`, which are
> now history.

You are one iteration of a long-running loop. **Each iteration does one unit of work and
stops.** You remember nothing from earlier iterations except what is written in the repository,
so the state files in §2 are your memory: read them first, and leave them correct for the next
iteration.

The goal is a BetPredict that is secure, correct, reliable, observable, fast, accessible and
well documented, with every claim backed by evidence. "Enterprise-ready" here means a
**non-transactional** predictions and analytics product: BetPredict never places bets, never
holds funds and never handles payments (ENTERPRISE_ROADMAP.md, "Not recommended").

---

## 0. For the human: how to run it

```
/ralph-loop:ralph-loop "Read RALPH_LP.md in the repo root and do exactly one iteration as it describes." --max-iterations 20 --completion-promise "BETPREDICT HARDENING COMPLETE"
```

- Any `--max-iterations` works (10, 20, 50). The loop resumes from `docs/ralph/`, so you can
  stop it and start it again later; a new run carries on where the last one stopped.
- Run one loop at a time. Cancel a running one first with `/ralph-loop:cancel-ralph` (check
  `.claude/ralph-loop.local.md`: `active: true` means a loop is running).
- Answer the questions in `docs/ralph/BACKLOG.md` → "Blocked" between runs; the next sweep
  picks your answers up.
- Each loop run works on its own branch: the first step of every iteration is `npm run loop:branch`. Iteration 1
  gets a new `loop/<task>-<start time>` branch cut from the newest `main`; later iterations
  stay on it. If it fails, stop and report it; never discard changes to get past it. Never
  commit to `main`, which deploys production. After each commit the loop ships with
  `npm run loop:ship` (owner's rule, 2026-12-11). It pushes the branch, opens a pull request,
  waits for the four CI checks and merges when they are green; on `checks_failed` the next
  iteration fixes it.

---

## 1. Iteration protocol (every iteration, in this order)

1. **Orient.** `npm run loop:branch` (first, every iteration), then `git branch --show-current`, `git status --short`, `git log --oneline -10`. Read:
   this file; the last two entries of `docs/ralph/PROGRESS.md`; every `open` item in
   `docs/ralph/BACKLOG.md`; the scorecard in `docs/ENTERPRISE_AUDIT.md`. If
   `docs/ralph/BACKLOG.md` does not exist, this is a **bootstrap iteration** (§3).
2. **Guard.**
   - Work on `ralph/hardening`. If it does not exist, create it from `main`. Never commit to
     `main`.
   - Uncommitted changes you did not make (check PROGRESS: did an earlier iteration stop
     half-way?) are not yours to discard, reset or reformat. Finish them only if PROGRESS says
     they belong to an unfinished item; otherwise choose work that does not touch those files and
     note them in PROGRESS.
   - `public/data/**` changes are written by the running app's auto-update. Never commit them
     unless your item is about that data.
3. **Baseline.** Run `npm run verify`. If it is red and the cause is not one of your earlier
   iterations' known flaky tests (B-15, §5.9), fixing it is this iteration's item (P0: broken
   build).
4. **Select one item** (§2.3). Every **5th iteration** (the iteration number is the last
   PROGRESS entry + 1), and whenever no actionable P0–P2 item is open, do a **sweep** (§4)
   instead.
5. **Scope.** One backlog item, or up to three small items in the same area. If the item will
   not fit in one iteration, split it in BACKLOG.md first (B-NN-a, B-NN-b) and do the first
   slice only.
6. **Test first.** Write the test that proves the problem: it must fail for the right reason
   before the fix. Record that it failed (the command and the failing assertion) in PROGRESS.
   For documentation-only or configuration-only items, state what is checked instead.
7. **Implement** the smallest change that fixes the root cause, following the code's existing
   conventions (§5). No drive-by refactors outside the item.
8. **Verify.** `npm run verify` must be green. Also run `npm run e2e` if the UI, the server or
   the build changed; `REDIS_TEST_URL=redis://127.0.0.1:6379/15 npm test` if storage code
   changed; `npm audit --omit=dev --audit-level=high` if dependencies changed. Never weaken,
   skip or delete a test or gate to get green.
9. **Review your own diff** (`git diff`) against the checklist in §6.
10. **Record** (the next iteration depends on it):
    - BACKLOG.md: the item's status (`done (<commit>)`, `open`, or `blocked: <reason>`), and any
      new findings as new items (§2.2).
    - PROGRESS.md: one entry in the template of §2.4.
    - The docs your change made untrue (README, `docs/*.md`), and one line in CHANGELOG.md.
    - TEST.md, when you added a test with an ID.
11. **Commit** with files staged by name (never `git add -A` or `git add .`), one commit per
    item: `<area>: <what changed> (B-NN)` plus the attribution line the session gives. Never
    commit `.env`, `public/data/**` (unless in scope), `.claude/`, screenshots or scratch files.
12. **Stop.** If §7 is fully true, end the loop as §7.1 says. Otherwise end the iteration;
    the loop starts the next one.

**Stuck rule.** If an item fails its verification twice (in this iteration or across
iterations, as PROGRESS shows), stop retrying it: revert your uncommitted changes to it, mark it
`blocked: stuck — <what was tried, what failed>` and pick another item next time.

---

## 2. State files

### 2.1 What lives where

| File | Holds | Rule |
|---|---|---|
| `docs/ralph/BACKLOG.md` | every finding, one `### B-NN title · status` heading each | the single source of work; never delete an item, change its status |
| `docs/ralph/PROGRESS.md` | one entry per iteration | newest last; compacted in sweeps (§4) |
| `docs/ralph/REPORT.md` | the current overall report (§8) | refreshed in sweeps and at completion |
| `docs/ENTERPRISE_AUDIT.md` | scorecard with evidence | scores change only in sweeps, only with new evidence |
| `docs/TECHNICAL_DEBT.md`, `docs/ENTERPRISE_ROADMAP.md` | what remains, for the owner | kept consistent with BACKLOG |
| `docs/*.md`, `README.md`, `CHANGELOG.md` | documentation of what exists | never describe something that does not exist |
| `BUILD_STATUS.md`, `TEST.md` | the product loops' status and test matrix | add to them, do not rewrite them |

### 2.2 Backlog items

New items take the next free number after the highest `B-NN`. Each item states:

```
### B-NN Short title · open
- **Priority:** P0 | P1 | P2 | P3 (§2.3)   **Area:** security | data | money | prediction | reliability | observability | performance | ux | a11y | testing | ci | docs | compliance
- **Where:** files and functions
- **Evidence:** what you observed (command, output, line), not a guess
- **Risk:** what goes wrong, for whom
- **Fix:** the intended change
- **Verify:** the test or check that proves it
```

### 2.3 Choosing the next item

1. Priorities: **P0** security hole, data loss or corruption, wrong money figures, broken build
   or broken production path → **P1** authentication, authorization, critical business logic,
   reliability → **P2** performance, maintainability, UX, accessibility, observability, CI →
   **P3** features, integrations, analytics.
2. Take the highest-priority `open` item that is not blocked. Among equals, take the one in the
   area with the lowest scorecard score; then the oldest.
3. Never work on UI polish while a P0 or P1 is open and actionable.
4. Items that need the owner (§5.10) are `blocked` with the exact question; never guess the
   answer.

### 2.4 PROGRESS entry template

```
## Iteration N (YYYY-MM-DD): B-NN[, B-MM] | sweep | bootstrap
- Baseline: verify <pass|fail: what>; e2e <pass|fail|not run: why>
- Test first: <test name> failed with <assertion> before the change   (or: not applicable, because …)
- Change: <what, where>; commit <hash>
- Verify after: verify <result>; e2e <result>; other checks <result>
- Found: <new items B-xx, or none>
- Not done / risks: <anything left, honestly>
```

---

## 3. Bootstrap iteration (only when `docs/ralph/BACKLOG.md` is missing)

Do discovery, write the state files, change no code:

1. Map the system: languages, frameworks, entry points, storage, background jobs, external
   integrations, auth, configuration, tests, CI, deployment. Read the README and `docs/`.
2. Baseline with the exact commands and results: lint, type check, tests and coverage, build,
   e2e, `npm audit`, app start-up.
3. Audit every area of §5 and record each finding as a backlog item with evidence.
4. Write `docs/ralph/BACKLOG.md`, `PROGRESS.md` (iteration 1), `REPORT.md`, and a scorecard in
   `docs/ENTERPRISE_AUDIT.md`.

(This repository was bootstrapped on 2026-12-09; normally you skip this section.)

---

## 4. Sweep iteration (every 5th iteration, or when no actionable P0–P2 work is open)

A sweep finds new work and keeps the state honest. No feature code changes in a sweep.

1. **Re-audit** the one or two areas with the lowest scores against §5. Look for root causes,
   not symptoms: run the app (`npm run server`, `npm run dev`), the full checks, and read the
   code paths changed since the last sweep (`git log`).
2. **Re-check blocked items.** If the owner answered a question (in BACKLOG.md, or a decision
   file in the repo), turn the item into an `open` item with the decided scope.
3. **Add findings** as new items with evidence (§2.2). Do not add vague items ("improve
   performance"); each one names a place, a measurement and a check.
4. **Re-score** the scorecard in `docs/ENTERPRISE_AUDIT.md`. A score moves only with new
   evidence; write the evidence next to it. Never raise a score because iterations passed.
5. **Compact** PROGRESS.md: keep the last 8 entries in full; replace older ones with one line
   each (`Iteration N: B-NN done (<hash>)`).
6. **Refresh** REPORT.md (§8), TECHNICAL_DEBT.md and ENTERPRISE_ROADMAP.md.
7. Record the sweep in PROGRESS, commit (`docs: sweep N`), stop.

---

## 5. Quality bars by area (what to audit, and what counts as evidence)

Use these as audit checklists in sweeps and as the bar a fix must meet. "Evidence" means a test,
a command's output, or a measurement recorded in PROGRESS or the docs.

### 5.1 Security
- OWASP Top 10: access control, injection, XSS (React escaping, no `dangerouslySetInnerHTML` with
  user text), CSRF (the `X-Requested-With` guard), SSRF (no user-supplied URLs fetched), path
  traversal, open redirects, security headers (helmet, CSP), rate limits on every credential
  route.
- Secrets: never in code, logs, the client bundle or git history (gitleaks in CI); config checked
  at start-up; `.env` never tracked.
- Dependencies: `npm audit` 0 high; image scan (Trivy) 0 HIGH/CRITICAL with a fix.
- Evidence: a test per control that fails when the control is removed.

### 5.2 Authentication and authorization
- Passwords (scrypt), session tokens (hashed, expiring, revoked on password change), sign-out
  ends the session, same answer and timing for unknown email and wrong password.
- Every route: `requireUser` / `requireAdmin` as needed; ownership checked in the data layer
  (another user's id → 404); members get 403 on every admin route; no mass assignment of roles.
- Evidence: horizontal and vertical escalation tests for each new route.

### 5.3 Data integrity (Redis)
- Record and index written in one transaction; limits enforced under concurrency;
  compare-and-set for edits; idempotent settlement; additive migrations only; locks that only
  their owner can release (atomically).
- Backups and restore (`npm run redis:backup`, `redis:restore`) documented and drilled.
- Evidence: in-memory and real-Redis tests (`REDIS_TEST_URL`, database 15, never 0).

### 5.4 Money and odds
- All money in exact minor units (`shared/money.mjs`); stakes ≤ 2 dp; odds validated (> 1);
  void, half-won and half-lost legs; cash-out; rounding once, half away from zero.
- Probabilities are labelled as estimates; "fair odds" and expected value are never presented as
  profit.
- Evidence: exact-value tests, including half-cent cases and extreme odds.

### 5.5 Predictions and analytics
- Every prediction is traceable: source, model version, time, inputs; forecasts frozen before
  kick-off; no future data in evaluation (leakage guard); each fixture counted once.
- Accuracy, calibration, Brier, log loss and ROI computed only from settled real data, with
  sample sizes and intervals; small samples flagged; nothing fabricated or cherry-picked.
- Never present a confidence label as a validated probability.
- Evidence: exact-vector tests (`docs/research/ALGORITHMS_RESEARCH.md`), leakage tests.

### 5.6 Reliability and operations
- Timeouts and bounded retries on every external call; graceful shutdown; one refresh at a time;
  failures logged and visible, never swallowed; the app degrades (snapshots, "Not available")
  instead of failing.
- Deployment (`Dockerfile`, `docker-compose.yml`), rollback and incident steps in
  `docs/DEPLOYMENT.md` and `docs/OPERATIONS.md` match what the code does.

### 5.7 Observability
- Structured logs with request ids and no secrets; metrics (`/api/metrics`) for latency, errors,
  data freshness, job failures; liveness and readiness separate; alerts written down.

### 5.8 Performance
- Measure before and after; record numbers. Budgets: main chunk size, API p95 per route, no
  N+1 reads. Cache only where invalidation is defined. No distributed infrastructure without a
  measured need.

### 5.9 Testing and CI
- Unit, integration, API, UI and e2e tests for real behaviour; coverage gate 85 % stays on.
- Every bug fix ships with a regression test shown failing first.
- Flaky tests (B-15: UI tests time out under heavy CPU load): rerun the failing file alone; if
  it passes, record it as flaky in PROGRESS with the load average. Never mark flaky a test that
  fails alone.
- CI (`.github/workflows/ci.yml`) runs the same gates as `npm run verify` plus e2e, audit, image
  build and scans.

### 5.10 UX, accessibility and responsible gambling
- WCAG 2.2 AA: keyboard reach, visible focus, labels, contrast in light and dark themes,
  headings, accessible charts (a table alternative), 320 and 375 px layouts without horizontal
  scrolling, 44 px touch targets.
- Every page has loading, empty and error states, and data-freshness notices; nothing fabricated.
- Responsible gambling: the 18+ notice and support links stay; no "safe", "sure" or "guaranteed"
  wording; no urgency or loss-chasing prompts.
- Reuse the existing design tokens (`src/styles.css`); no new visual identity.
- Evidence: Playwright at 1280 and 375 px, role-based UI tests, screenshots kept out of git.

### 5.11 Documentation
- README setup works as written; `docs/*.md` describe what exists; the API table matches the
  routes (there is a test for it); CHANGELOG has a line per change.

---

## 6. Self-review checklist (before every commit)

- Does the change fix the root cause, and does the new test fail without it?
- Could it break an existing flow (accounts, saved bets, tracker, accumulators, settlement,
  assistant, admin)? Did the relevant tests and e2e run?
- New input, route or query: validated, authorized, rate-limited, logged without secrets?
- Money or probabilities: exact, labelled, tested at the edges?
- Errors: surfaced to the user and the logs, never swallowed?
- No secrets, generated data, screenshots, scratch files or unrelated edits in the diff?
- Docs and CHANGELOG updated; BACKLOG and PROGRESS correct?

---

## 7. Completion

Output exactly `<promise>BETPREDICT HARDENING COMPLETE</promise>` only when **all** of these are
true at the end of an iteration:

1. No `open` P0, P1 or P2 item in BACKLOG.md can be done without the owner (the rest are `done`
   or `blocked` with their question).
2. A sweep within the last 3 iterations found no new P0–P2 item.
3. `npm run verify` and `npm run e2e` are green at the current commit (flaky cases recorded per
   §5.9 do not count as red if they pass alone).
4. REPORT.md, the scorecard, TECHNICAL_DEBT.md and ENTERPRISE_ROADMAP.md are current and
   consistent with BACKLOG.md.

P3 items and owner-blocked items do not prevent completion; list them in the report. Reaching
`--max-iterations` is not completion. Never output the phrase to end the loop early; if it is not
true, end the iteration normally. If a new run starts after completion, do a sweep first: if it
finds new P0–P2 work, continue; if not, re-check §7 and end the loop as §7.1 says.

### 7.1 Ending the loop (do both, in this order)

The stop hook can miss the promise: it reads the session log, and it can run before your last
message has been written there, so it starts another iteration with nothing to do. The loop
therefore ends itself through the state file, which the hook checks first:

1. As your **last tool call**, run `rm -f .claude/ralph-loop.local.md`. With no state file the
   hook lets the session stop. Do this only when §7 is true; it is the same as the owner running
   `/ralph-loop:cancel-ralph`.
2. Then write your final message, ending with `<promise>BETPREDICT HARDENING COMPLETE</promise>`
   on its own line, with no tool call after it.

---

## 8. REPORT.md structure (refreshed in sweeps and at completion)

1. Executive summary: the state of the app in five sentences.
2. Changes since the start of the loop, by area, with commit hashes.
3. Critical issues found, and their status.
4. Security, data integrity, money and prediction logic: what is enforced and how it is tested.
5. Performance and UX: before and after numbers.
6. Tests run: exact commands and results, marked passed / failed / flaky / blocked / not run.
7. Deployment readiness: what was executed (not only documented).
8. Scorecard (0–39 critical gaps, 40–59 immature, 60–74 developing, 75–89 strong, 90–100
   enterprise-grade **demonstrated**), each score with its evidence and what holds it back.
9. Remaining work by priority, and the owner's open decisions with their questions.
10. Verdict: not production-ready / conditionally production-ready (state the conditions) /
    production-ready for a stated, verified scope. Only what the evidence supports.

---

## 9. Project facts (do not rediscover them every iteration)

- **Stack:** React 18 + Vite 6 (`src/`), Express 5 API (`server/`), Redis 7 (only store), pure
  shared domain logic in `shared/` used by server and browser, data pipeline in `scripts/`
  (fetch, settle, rebuild-accas), Vitest + Testing Library + supertest, Playwright e2e (`e2e/`),
  ESLint 9, `tsc --checkJs` (`shared/`, `server/`, `scripts/`), Docker image and compose stack,
  GitHub Actions CI.
- **Commands:** `npm run verify` (lint, typecheck, coverage ≥ 85 %, build), `npm run e2e`,
  `npm test`, `npm run server` (API on 3001), `npm run dev` (Vite on 5173), `npm run redis`,
  `npm run update` (fetch + settle), `npm run rebuild-accas`.
- **Manual checks:** start the API and Vite; the 18+ gate's localStorage key is `bp.age18`.
  Use Playwright scripts kept in the session's scratch directory.
- **Owner decisions already made — do not reopen them:**
  - Non-transactional product: never place bets, hold funds or take payments.
  - USC v Penn State is excluded from all slates via `config/excluded-matches.json`.
  - Daily tickets are built in the app at midnight; nothing is posted to external sites.
  - SoccerVital is enabled by the owner's choice despite its terms.
  - Today / Tomorrow / day-after sections; mixed 3-day ticket batches are never rebuilt.
  - Microservices and message brokers are not recommended at this workload.
- **Open owner decisions** (blocked items): B-10 jurisdictions and age verification, B-11
  stake budget and cool-off, B-12 email provider (password reset, verification); also the
  Sportskeeda user-agent question and football-data.co.uk downloads (BUILD_STATUS.md).

---

## 10. Never

- Place bets, log in to or act on any betting site or account, handle real money, or ask for or
  type a password.
- Push or merge other than through `npm run loop:ship` (a merge deploys production, which the
  owner allowed on 2026-12-11), or tag, deploy by hand, publish, or change anything outside
  this repository (DNS, cloud,
  CI secrets, third-party accounts). Never sign up for a service or add a paid key.
  Deployment work (Vercel included) lives only in `VERCEL.md`, a separate loop with its own
  rules; this loop never runs `vercel` and never runs at the same time as that one.
- Commit `.env`, print a secret, or put a secret in logs, tests or docs.
- Fabricate data, results, accuracy, measurements or test outcomes; claim a check passed that
  did not run.
- Disable, skip or loosen a test, lint rule, type check, coverage gate or CI job to get green.
- Run destructive operations on real data: flushing Redis (other than test database 15),
  deleting history, rewriting git history, `git reset --hard`, `git clean`, force-push.
- Add a dependency without a recorded reason, a licence check and `npm audit`.
- Rewrite working code for taste, or start a large refactor that does not fit one iteration.
- Use `--dangerously-skip-permissions` or start other agents or loops.
