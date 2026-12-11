# Solidity audit: where BetPredict is weakest (S-01, 2026-12-11)

Loop 7 (`PROMPT_SOLID.md`). The question: what is most likely to hurt a user or lose data,
and what would let us notice it first? Findings are ranked by user impact times likelihood.
Each has evidence, a fix and the test that proves it. The fixes are appended to
`PROMPT_SOLID.md` as S-10 onwards.

## Method

**Reference material read:**
- `docs/TECHNICAL_DEBT.md` and `docs/ENTERPRISE_AUDIT.md` (the scorecard and sweeps 15–31);
- `docs/OPERATIONS.md` and `docs/BACKUP_AND_RECOVERY.md`;
- `docs/vercel/REPORT.md` and `docs/vercel/PROGRESS.md` (the pause and resume on 10–11 Dec);
- `BUILD_STATUS.md` (the I-24 wrong-score incident, Loop 6);
- `docs/research/BOOKS_RESEARCH.md` (SRE sources from M-03).

**Code read:** `server/cron.mjs`, `server/backup.mjs`, `server/slo.mjs`, `server/app.mjs` (the
health route and helmet), and `scripts/lib/results.mjs` (the I-24 full-time guard).

**Production sweep** (read-only):
- headless Chromium, fresh profile;
- 12 pages × 1280, 375 and 320 px, one at a time;
- recorded per load: console errors and warnings, failed or 4xx/5xx requests, horizontal
  overflow, requests over 1 s, and the response headers of `/`;
- the same sweep against the local build on `e2e/server.mjs`.

**Targets:** every visible link, button, input, select and summary under 24 × 24 CSS px at
375 px, on the 11 public pages.

**Schedules:** `vercel schedules ls` and `vercel schedules executions list <name>`, read-only.

**Outside practice checked (2026-12-11):**
- WCAG 2.2, *Understanding SC 2.5.8 Target Size (Minimum)*,
  https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html: Level AA, at least
  24 × 24 CSS px. Its exceptions are spacing (a 24 px circle around each small target touches
  no other), equivalent, inline (in a sentence), user-agent control, and essential.
- OWASP *HTTP Headers Cheat Sheet*,
  https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html. It recommends
  Permissions-Policy: "disable all the features that your site does not need", for example
  `geolocation=(), camera=(), microphone=()`.
- Google SRE book, ch. 4 *Service Level Objectives* and ch. 6 *Monitoring Distributed
  Systems*, https://sre.google/sre-book/ (read for M-03; see BOOKS_RESEARCH.md). Measure what
  users need and alert on symptoms. A backup that has never been restored, or has never run,
  is a risk that goes unseen.
- Playwright, *Best Practices*, https://playwright.dev/docs/best-practices: test user-visible
  behaviour, and let web-first assertions retry.

## Baseline in one line

| Check | Result |
|---|---|
| Production sweep | 36 loads: **0** console errors, **0** failed requests, **0** overflow |
| Local sweep | 36 loads: also 0 |
| `npm audit --omit=dev` | 0 |
| `/api/health` | 200; `slo` ok (slate 53 min, settle 21 min, model off) |
| Hourly fetch and settle runs | every listed run `succeeded` |

The app works today. The weaknesses are in what happens when something stops working, not in
what the pages show.

## Findings, ranked

### 1. Nobody would notice a missed backup, and none has ever run on its own · high

**Evidence:**
- `vercel schedules executions list backup-daily` gives "Found 0 executions"
  (`recordedInvocations: 0`). `summaries-overnight` also has none.
- The schedules were resumed at 2026-12-11 04:17 UTC (`updatedAt` 1796962633057), two hours
  after the 04:15 SAST (02:15 UTC) slot, so the first unattended backup is due 2026-12-12.
- A backup writes a `cron:backup` job record (`server/cron.mjs:85`). But `server/slo.mjs` reads
  only `listJobs(30)`, and fetch and settle add about 48 jobs a day. A day-old backup job is
  therefore never among the 30, and `/api/health` says nothing about backups.

**Update (S-10, 12:44 UTC):** `/api/health` now shows a successful `cron:backup` about
23.7 h old, so one backup exists: most likely run by hand on 10 Dec, since the schedule has no
executions. "None has run on its own" still holds; "no backup at all" would have been wrong.

**Impact:** with no backup, a lost or corrupted Upstash database loses accounts, bets and
history. The RPO in BACKUP_AND_RECOVERY.md assumes the schedule runs.

**Fix (S-10):**
- A `backup` objective in `pipelineSlo`: the last successful `cron:backup`, met within 26 h,
  look soon within 50 h, missed after that, unknown when no record exists.
- It needs the newest job of each type, not the last 30 jobs: add a by-type lookup to the job
  store (memory and Redis), with a contract test.

**Test:** slo unit tests at each threshold. A store contract test shows that a backup older
than 100 newer jobs is still found. A health test shows the objective.

### 2. A production problem is found by a user, not by a check · high

**Evidence:**
- Nothing exercises production after a deploy beyond `loop:ship`'s health read.
- The 2026-12-10 pause was noticed by people, and so was the I-24 wrong score (Radnički 1923 v
  FK Partizan graded 0–0, lost; the final was 1–3).
- The sweep above was done by hand.

**Fix (S-02):** `e2e/prod-smoke.spec.mjs` with `npm run smoke:prod`. It is read-only and fails
on a console error, a failed same-origin request, overflow at 375 px, `/api/health` not ok, or
an SLO breach.

**Test:** it passes against production, and it fails against a local server that injects each
fault.

### 3. "View as table" is a 17 px-tall control · medium

**Evidence:** at 375 px, the `<summary>` "View as table" on `/results` and `/analytics` is
80 × 17 px. It is a standalone control, not text in a sentence, so the inline exception does
not apply. The other targets under 24 px are mostly inline links (the footer's responsible
gambling line, BeGambleAware in prose). The `/sources` source-name links in table cells are
20 px tall.

**Impact:** hard to hit on a phone, and a WCAG 2.2 AA failure (2.5.8) unless the spacing
exception holds. Nothing in CI checks target size, so new small controls go unnoticed.

**Update (S-11): not a failure.** The S-01 measurement flagged everything under 24 px and
ignored the spacing exception. Measured properly (`e2e/target-size.mjs`), "View as table" and
the `/sources` links pass: nothing else lies within 12 px of their centres. That holds on
production and on every page of the e2e build. What remains is the guard below, so a crowded
small control can't be added unnoticed.

**Fix (S-11):**
- An e2e check over every public page at 375 px. Every visible control must be at least
  24 × 24, or pass the spacing or inline exception (computed as WCAG defines them).
- Fix what it finds: at least the summary, and the `/sources` links if they fail the spacing
  rule.

**Test:** the check fails before the fix on the summary, and passes after.

### 4. No Permissions-Policy header · low

**Evidence:** response headers of `/` on production include CSP, HSTS, nosniff,
`Referrer-Policy: no-referrer`, X-Frame-Options and COOP, but no `Permissions-Policy`. OWASP
recommends disabling features the site does not use, and BetPredict uses none of camera,
microphone, geolocation, payment or USB.

**Fix (S-12):** send `Permissions-Policy: camera=(), microphone=(), geolocation=(),
payment=(), usb=()` from the API and the static pages, in the same place helmet's headers
are set.

**Test:** a server test on the header, and an e2e check that a page has it.

### 5. Performance budgets are measured, not enforced (B-39) · medium

**Evidence:**
- TECHNICAL_DEBT lists B-39.
- The main chunk grew from 306.88 kB to 322.62 kB over Loop 5 with no gate.
- `/api/slate` is 713 kB of JSON (58 kB gzip). Of that, `accumulators` is 305 kB and `mixed`
  177 kB, and every page that reads the slate downloads them.
- Requests on the first load at 1280 px took 1.4–1.9 s on a CDN miss; later requests were CDN
  hits in about 0.25 s.

**Fix (S-13):** a `budget` check in `npm run verify` and CI that fails when the main JS chunk
or the gzipped e2e slate response grows past a stated budget (today's size plus 10 %). The
budgets go in one file with the reason for each.

**Test:** a unit test on the checker with a file over budget.

### 6. Slate payload carries tickets every page downloads · medium

**Evidence:** finding 5's measurement; 68 % of the slate body is tickets. To check before
fixing: which pages read `accumulators` and `mixed` (Overview, Accumulators, Builder?).

**Update (S-14): measured, and smaller than it looked.** The app loads the slate once and
shares it between pages, and the landing page shows tickets, so a ticket-free slate "for pages
without tickets" would save nothing. The real waste was in the next days' slates. They are
loaded on every visit for their matches and ticket count only:
- tomorrow's was 465 kB raw (16.3 kB gzip), 330 kB of it tickets;
- without them it is 8.7 kB gzip.

They now come from `?tickets=count`.

**Fix (S-14):** serve tickets from their own route, or drop them with `?fields=`, so pages
that don't show tickets fetch a smaller slate. Keep the ETag and the 304 path.

**Test:** an API test on the smaller body, and e2e on the pages that show tickets.

### 7. The type check skips the UI (`src/`) · low to medium

**Evidence:** TECHNICAL_DEBT P2: "Type check is non-strict and excludes `src/`".

**Fix (S-15):** type-check `src/lib` and `src/hooks`, the plain JS that holds the UI's logic,
and fix what it finds. JSX components can come later.

**Test:** `npm run typecheck` covers them. A deliberately wrong call in a scratch file fails
it, and the scratch file is not committed.

## Not for the loop: needs the owner

- **The wrong result on production:** Radnički 1923 v FK Partizan is still graded 0–0 (lost)
  there. The code that let in-play scores through is fixed (`scripts/lib/results.mjs:136`,
  full time only). Correcting the stored grade is a production data write, so it needs a
  backup and the approval line in `docs/vercel/PRODUCTION_APPROVAL.md`.
- **Two-step sign-in for administrators** (TECHNICAL_DEBT P1): requiring it is a policy
  decision.
- **Scheduled smoke runs:** running S-02 on a schedule (a GitHub Actions cron, or a Vercel
  Schedule) is a new schedule, so it needs the owner's request.
- **Watching the first unattended backup** on 2026-12-12 after 02:15 UTC: after S-10, the
  admin panel and `/api/health` will show it.
