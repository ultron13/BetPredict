# Roadmap

What remains to make BetPredict a product you can put in front of paying users, in order. Each
item says why it matters and what it needs. Status as of 2026-12-09; the evidence behind each
starting point is in ENTERPRISE_AUDIT.md.

## Decisions needed from the owner first

1. **Jurisdictions and age verification (B-10).** Where will BetPredict be offered? In South
   Africa, gambling is regulated by the National Gambling Act 2004 and the provincial boards. A
   tips and analysis service that takes no bets is generally outside bookmaker licensing, but
   advertising rules, age restrictions and any affiliate or bookmaker links can bring it in. Get
   advice before marketing, payments or bookmaker partnerships. This roadmap assumes the product
   stays non-transactional.
2. **Email provider (B-12).** It unblocks password reset, email verification, neutral sign-up
   replies and notifications. Options: Postmark, Amazon SES, Resend. Cost is small at this scale;
   the provider will hold user email addresses (add it to the privacy notice).
3. **Responsible-gambling tools (B-11).** An optional weekly stake budget and a self-chosen
   cool-off. Recommended: low effort, clear user value, and it matches the product's stated values.

## P1: before the first real users

| Item | Why | Effort |
|---|---|---|
| Cache computed stats, history and dates (B-32) | measured: one client inside the rate limit can saturate the API | < 1 day |
| Staging deployment from `docker-compose.yml` behind TLS | nothing has run outside a developer machine; proves DEPLOYMENT.md | 1–2 days |
| Off-host, encrypted backups on a schedule, plus one restore drill on staging | RPO and RTO are only as good as the last drill | 1 day |
| Log shipping and the alerts in OPERATIONS.md | failures are only visible if someone reads stdout | 1–2 days |
| Password reset and email verification (after decision 2) | users locked out today have no way back | 2–3 days |
| Redis-backed rate limits | required before a second API replica | 1 day |
| Admin TOTP and an admin audit log | the admin console can change roles and data | 2–3 days |
| Privacy notice and data-retention statement (POPIA in South Africa) | accounts store email addresses and betting history | with legal review |

## P2: quality and scale

| Item | Why |
|---|---|
| Fix B-15 (UI test timeouts under load) | flaky local runs erode trust in the suite |
| Type-check `src/` and turn on `strictNullChecks` gradually | most remaining JS bugs will be null handling |
| Fix 320 px reflow and contrast (B-33, B-34, B-36) | measured AA failures from the sweep 15 audit |
| Screen-reader pass | the automated audit cannot judge reading order or announcements |
| Performance budget in CI (bundle size, API p95 from `/api/metrics`) | the numbers are measured now but not guarded |
| Managed Redis with replication | removes the single point of failure |
| Stored stats aggregates | needed if the track record should go beyond 31 days |

## P3: product (assessed, not started)

| Feature | User value | Business value | Complexity | Risks |
|---|---|---|---|---|
| Favourite teams and competitions, filtered dashboard | high: less scrolling | retention | low: client plus one user setting | none |
| Long-term public track record (beyond 31 days) | high: trust | the core differentiator | medium: stored aggregates | must not cherry-pick periods; show intervals, as today |
| Per-model and per-source calibration reports | medium: for power users | credibility | low: the data and metrics exist (`calibration.mjs`) | small samples; keep the "small sample" flags |
| Notifications (ticket posted, bet settled) | medium | engagement | medium: needs email or web push | must not become urgency or loss-chasing prompts |
| Subscription tier | — | revenue | high: billing, entitlements, tax | needs legal review, decision 1 and a payment provider; do not build before staging and email exist |

## Not recommended

- **Placing bets or holding funds.** It would need a bookmaker licence and changes every
  security and compliance requirement.
- **Microservices or a message broker.** The workload (one fetch an hour, a few hundred matches
  a day) does not justify them. One process plus Redis is easier to run and reason about.
