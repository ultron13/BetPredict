# Technical debt and known limitations

> **Not the status file any more (2026-12-22).** A snapshot of what remained on 2026-12-09; the items still open are carried into the register, and the ones done since are listed there as closed. Open items and status are tracked in
> one place: "Open items: the single register" at the top of `ENTERPRISE_PROGRESS.md`. This file
> is kept unchanged because code comments and commits cite its IDs.

Everything known to be missing, weak or deferred, as of 2026-12-09 (sweep 15). IDs refer to
`docs/ralph/BACKLOG.md`. P0 = security hole or data loss; P1 = auth, critical logic, reliability;
P2 = performance, maintainability, UX; P3 = features. There is **no open P0**.

## Blocked on a decision by the owner

| ID | Item | Why it is blocked |
|---|---|---|
| B-12 | No email: no password reset, no email verification, and sign-up reveals whether an email is registered | needs a transactional email provider (paid; it would hold user addresses) |
| B-10 | Age check is a self-declared 18+ gate stored in the browser | depends on the jurisdictions served and whether a tips product needs real age verification |
| B-11 | No personal stake budget or cool-off for tracked bets | a product and responsible-gambling decision; would be advisory only, since no bets are placed |

## P1

| Item | Risk | Suggested fix |
|---|---|---|
| Two-step sign-in is optional for administrators | an admin who does not turn it on is protected by the password alone (every admin change is in the audit trail) | require it for the admin role (a policy decision) |
| Single Redis, no replica | a Redis or host loss means restore from the last backup (RPO ≤ 6 h with the documented schedule) | managed Redis with replication, or a replica plus Sentinel |
| Not deployed anywhere yet | nothing has been verified behind real TLS, with real traffic, or with a managed Redis | a staging environment built from `docker-compose.yml` |

## P2

| Item | Notes |
|---|---|
| Recovery codes cannot be renewed (B-41, P3) | a user low on recovery codes must turn two-step sign-in off and on again |
| Type check is non-strict and skips the JSX components | catches wrong arities and unknown properties, not missing nulls. Since S-15 it covers the UI's logic (`src/lib`, `src/hooks`); `src/components` and `src/pages` are still unchecked |
| Stats cover only the 31 retained days | a longer track record needs stored aggregates (separate from B-32, which is about recomputing per request) |
| Metrics are per process and in memory | reset on restart (normal for Prometheus counters); no tracing |
| Logs are only written to stdout | nothing ships or retains them; choose a log store and alert on `request_failed` |
| Release versioning | images are tagged by commit by hand (DEPLOYMENT.md); there is no release pipeline or changelog automation |
| Main bundle 317 kB (104 kB gzip) | route-level splitting already exists for heavy pages; not measured against a performance budget |
| No screen-reader pass | sweep 15 ran an automated Playwright audit (names, labels, alt text, contrast, reflow, target size); a manual screen-reader pass has not been done |

## P3

| ID | Item |
|---|---|
| B-39 | API p95 latency is measured but has no budget. The size budgets are enforced since S-13: the main JS chunk and the CSS in verify and CI, and `/api/slate` in `npm run smoke:prod` (`config/budgets.json`) |
| B-38 | The in-process cache keeps an entry per date requested until the next refresh |
| B-35 | Touch targets: 20 px links on `/sources`; many controls under 44 px on phones |
| B-13 | Mixed tickets have no AI summaries |
| B-14 | Old 8 Dec history entries list 9 Dec games without a date (counted once by the dedupe) |
| — | No SAST engine (CodeQL availability depends on the GitHub plan) |
| — | Odds and probabilities are rounded with floats for display only (money is exact) |

## Resolved in this loop (for reference)

B-16 e2e in CI, B-17 CORS default, B-19 wider type check, B-20 cross-process compare-and-set,
B-23 startup configuration checks, B-24 access log, metrics and liveness, B-25 container image,
B-26 secret and image scanning, B-27 stale offline snapshots, B-28 N+1 list reads, B-32 computed stats cached, B-37 slate and history bodies cached with ETags, B-33 320 px reflow, B-34 contrast, B-36 phone checks that can fail, B-30 atomic lock release, B-15 UI test timeouts under load, B-29 rate limits shared through Redis, B-31-a admin audit trail, B-39 size budgets enforced (S-13; p95 still open). See CHANGELOG.md.
