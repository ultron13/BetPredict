# Ralph task: make BetPredict more solid, end to end

Follow the iteration protocol in `PROMPT.md` §0 (branch, orient, baseline, tests first,
implement, `npm run verify`, record in `BUILD_STATUS.md` and `TEST.md`, commit, `npm run
loop:ship`, stop) and its rules in §3 and §4. This file replaces PROMPT.md's backlog for this
loop only. **One item per iteration**, the first unfinished one below.

**Reference material:** read every `.md` file in the repo that bears on the item, not only
`BUILD_STATUS.md`. At least:
- `README.md`, `ROADMAP.md`, `PROMPT.md`, `TEST.md`;
- `docs/*.md`, above all `ARCHITECTURE.md`, `TECHNICAL_DEBT.md`, `ENTERPRISE_AUDIT.md`,
  `ENTERPRISE_ROADMAP.md`, `SECURITY.md`, `TESTING.md`, `OPERATIONS.md` and
  `BACKUP_AND_RECOVERY.md`;
- `docs/VERCEL_*.md`, `docs/vercel/*.md` and `docs/research/*.md`;
- `VERCEL.md` and `RALPH_LP.md`.

Cite what you relied on.

## The owner's request (2026-12-11)

> Refer to all .md files as reference. Suggest a way to make the app more solid, and fix the
> app end to end. Use the browser (Brave, where we are already logged in, or Chrome) or our
> tools like Playwright. Do proper research.

## Fixed rules for this loop (in addition to PROMPT.md §4)

- **Browsers:**
  - Test the app with the repo's Playwright (`@playwright/test`, its own headless Chromium) or
    the `agent-browser` skill, in a fresh profile.
  - Never drive the owner's personal Brave or Chrome profile. Never read, copy, export or store
    its cookies, tokens or saved passwords. The app's own test accounts cover signed-in flows.
  - The Playwright MCP server failed to connect this session; the CLI works.
- **Production** (https://betpredict-xi.vercel.app):
  - Read-only checks only: page loads, console errors, failed requests, response headers,
    `/api/health`, public API reads.
  - No sign-ups, sign-ins, saved accumulators, admin actions or other writes there. Signed-in
    and admin journeys run against the local build and the e2e server (`e2e/server.mjs`).
  - Any change to production data needs a fresh backup and the owner's approval line in
    `docs/vercel/PRODUCTION_APPROVAL.md`. The loop never writes that file.
  - Never touch the other Vercel projects. Never change env vars or schedules without the
    owner's request.
- **Load:** at most a few hundred requests to production per iteration, sequential, with no
  load or stress testing. Third-party sites are fetched only as the app already does.
- **football-data.co.uk:** Claude never fetches it and never runs `npm run history:load`.
- **Changes:**
  - Every fix comes with a test that failed before it (unit, component, server or e2e).
  - Never loosen tests, lint, coverage gates or CI to make something pass. A flaky test gets a
    root cause, not a longer timeout, unless measurement shows the work really takes that long.
- **Everything else:**
  - Never fabricate results. Never place bets. Never sign up for services or add paid keys.
  - Commit only named files: never `.env*`, `.vercel/`, `public/data/**`, `data/**`,
    `.claude/`, `RALPH_LP.md` or `VERCEL.md`.
  - PRs auto-merge once CI is green; never `--admin`.

## Before the first item (iteration 1 only)

Commit this file on the loop branch with S-01. Record the baseline in `BUILD_STATUS.md` under
`## Loop 7: solid end to end (PROMPT_SOLID.md)`:
- tests and coverage;
- `npm run e2e`;
- `npm audit --omit=dev`;
- console errors and failed requests per page on production at 1280 and 375 px;
- `/api/health` and its `slo`;
- the open items in `docs/TECHNICAL_DEBT.md` and `docs/ENTERPRISE_AUDIT.md`.

## Items (priority order)

- **S-01 ★ Research: where the app is weakest.**
  - **Read:** the docs above, the code paths users depend on most (slate build and serving,
    settlement, accumulators, auth, the assistant, the Vercel functions and schedules), and the
    last month of `BUILD_STATUS.md` incidents and fixes.
  - **Run:** a read-only Playwright sweep of production, covering every page at 1280, 375 and
    320 px. Record console errors, failed requests, layout overflow, the slowest requests and
    missing security headers. Run the same sweep against the local build with the e2e server.
  - **Compare:** against outside practice, citing primary sources:
    - the Google SRE book and Workbook (open online);
    - OWASP ASVS and the Cheat Sheets;
    - web.dev (Core Web Vitals, reliability);
    - WCAG 2.2;
    - Playwright's best-practices guide;
    - Vercel's docs for Functions, Schedules and Observability.
  - **Write** `docs/research/SOLIDITY_AUDIT.md`: findings ranked by user impact and likelihood,
    each with evidence (a log line, a screenshot path, a measurement or a code reference), the
    fix, and the test that proves it.
  - **Append** the fixes here as items S-10 onwards, one testable change each, most valuable
    first.
  - *Done when:* the document exists, the items are appended, and the baseline is recorded.
- **S-02 Production smoke test in CI-able form.**
  - A read-only Playwright spec (`e2e/prod-smoke.spec.mjs`, run with `npm run smoke:prod`, not
    part of the normal e2e) that loads each public page on production and fails on:
    - a console error;
    - a failed same-origin request;
    - a page wider than the viewport at 375 px;
    - `/api/health` not ok;
    - an `slo.status` of `breach`.
  - Document it in `docs/OPERATIONS.md`.
  - *Done when:* it passes against production today, and a test shows it fails on each of the
    listed faults (use a local server that injects them).

Appended by S-01 (`docs/research/SOLIDITY_AUDIT.md`, findings 1 and 3–7):

- **S-10 Backup objective.**
  - In `pipelineSlo`, the last successful `cron:backup`: met within 26 h, look soon within
    50 h, missed after that, unknown with no record.
  - The job store gets a newest-job-of-a-type lookup (memory and Redis, with a contract test),
    because `listJobs(30)` never reaches a day-old backup.
  - Show it in `/api/health` and the admin panel.
  - *Done when:* slo, store-contract and health tests pass; a backup older than 100 newer jobs
    is still found.
- **S-11 Target size check.**
  - An e2e check: every visible control on every public page at 375 px is at least 24 × 24
    CSS px, or meets WCAG 2.5.8's spacing or inline exception.
  - Fix what it finds: "View as table" (80 × 17) at least, and the `/sources` links if they
    fail.
  - *Done when:* the check failed before the fix and passes after.
- **S-12 Permissions-Policy.** Send `camera=(), microphone=(), geolocation=(), payment=(),
  usb=()` on every response. *Done when:* a server test and an e2e check see it.
- **S-13 Performance budgets (B-39).**
  - A budget check in `npm run verify` and CI, for the main JS chunk and the gzipped e2e slate
    response, at today's size plus 10 %. The budgets go in one file with their reasons.
  - *Done when:* a unit test shows it fails over budget.
- **S-14 Smaller slate for pages without tickets.**
  - Find which pages read `accumulators` and `mixed` (68 % of `/api/slate`).
  - Serve a slate without them to the others, keeping the ETag and the 304 path.
  - *Done when:* an API test covers the smaller body, and e2e passes on ticket pages.
- **S-15 Type-check the UI's logic.** Bring `src/lib` and `src/hooks` into `npm run
  typecheck` and fix what it finds. *Done when:* the type check covers them and verify is
  green.

## Completion

The loop is complete when:
- every item is done or `BLOCKED` with its reason recorded under "Needs the user";
- `npm run verify` and `npm run e2e` are green, and `npm run smoke:prod` passes;
- `BUILD_STATUS.md`'s Loop 7 section has a before/after table.

Then:
1. Make `rm -f .claude/ralph-loop.local.md` the last tool call.
2. End the final message with `<promise>Project IMPROVED</promise>`, with no tool call after it.

Never output the promise unless all of that is true.
