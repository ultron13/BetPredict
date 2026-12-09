# Technical debt and known limitations

Everything known to be missing, weak or deferred, as of 2026-12-09. IDs refer to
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
| Rate limits are per process (in memory) | behind N replicas a client gets N × every limit, including sign-in | a Redis-backed store for `express-rate-limit` before running more than one replica |
| No MFA for administrators | an admin password is the only barrier to user management and data refresh | TOTP for admins (no email needed) |
| Single Redis, no replica | a Redis or host loss means restore from the last backup (RPO ≤ 6 h with the documented schedule) | managed Redis with replication, or a replica plus Sentinel |
| Not deployed anywhere yet | nothing has been verified behind real TLS, with real traffic, or with a managed Redis | a staging environment built from `docker-compose.yml` |

## P2

| Item | Notes |
|---|---|
| B-15 Heavy UI tests time out on a loaded developer machine | CI passes; locally 1–2 UI cases fail per full run at load ≥ 5, and pass when re-run |
| `releaseLock` is read-then-delete, not atomic | a Lua compare-and-delete would close a narrow window after a lock expires (DATABASE.md) |
| No complete admin audit log | role changes and disables are applied, but who did it and when is not recorded |
| Type check is non-strict and excludes `src/` | catches wrong arities and unknown properties, not missing nulls; the UI is JSX and unchecked |
| Stats are recomputed from the retained slates per request (15 s cache) | fine at 31 days; longer history needs stored aggregates |
| Metrics are per process and in memory | reset on restart (normal for Prometheus counters); no tracing |
| Logs are only written to stdout | nothing ships or retains them; choose a log store and alert on `request_failed` |
| Release versioning | images are tagged by commit by hand (DEPLOYMENT.md); there is no release pipeline or changelog automation |
| Main bundle 317 kB (104 kB gzip) | route-level splitting already exists for heavy pages; not measured against a performance budget |
| Accessibility checked by component tests (axe-style roles, labels, focus traps) and Playwright at 375 px | no full WCAG 2.2 AA audit with a screen reader has been done |

## P3

| ID | Item |
|---|---|
| B-13 | Mixed tickets have no AI summaries |
| B-14 | Old 8 Dec history entries list 9 Dec games without a date (counted once by the dedupe) |
| — | No SAST engine (CodeQL availability depends on the GitHub plan) |
| — | Odds and probabilities are rounded with floats for display only (money is exact) |

## Resolved in this loop (for reference)

B-16 e2e in CI, B-17 CORS default, B-19 wider type check, B-20 cross-process compare-and-set,
B-23 startup configuration checks, B-24 access log, metrics and liveness, B-25 container image,
B-26 secret and image scanning, B-27 stale offline snapshots, B-28 N+1 list reads. See CHANGELOG.md.
