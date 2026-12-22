# Roadmap

> **Not the status file any more (2026-12-22).** The roadmap as of 2026-12-09; its open items are carried into the register. Open items and status are tracked in
> one place: "Open items: the single register" at the top of `ENTERPRISE_PROGRESS.md`. This file
> is kept unchanged because code comments and commits cite its IDs.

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
| Staging deployment from `docker-compose.yml` behind TLS | nothing has run outside a developer machine; proves DEPLOYMENT.md | 1–2 days |
| Off-host, encrypted backups on a schedule, plus one restore drill on staging | RPO and RTO are only as good as the last drill | 1 day |
| Log shipping and the alerts in OPERATIONS.md | failures are only visible if someone reads stdout | 1–2 days |
| Password reset and email verification (after decision 2) | users locked out today have no way back | 2–3 days |
| Renew recovery codes (B-41) | users low on codes must turn two-step sign-in off and on | half a day |
| Privacy notice and data-retention statement (POPIA in South Africa) | accounts store email addresses and betting history | with legal review |

## P2: quality and scale

| Item | Why |
|---|---|
| Type-check `src/` and turn on `strictNullChecks` gradually | most remaining JS bugs will be null handling |
| Screen-reader pass | the automated audit cannot judge reading order or announcements |
| Performance budget in CI (bundle size, API p95), B-39 | measured at sweep 20 (316.82 kB; p95 ≤ 155 ms) but not guarded |
| Managed Redis with replication | removes the single point of failure |
| Stored stats aggregates | needed if the track record should go beyond 31 days |

## P3: product (assessed, not started)

| Feature | User value | Business value | Complexity | Risks |
|---|---|---|---|---|
| Favourite teams and competitions, filtered dashboard | high: less scrolling | retention | low: client plus one user setting | none |
| Long-term public track record (beyond 31 days) | high: trust | the core differentiator | medium: stored aggregates | must not cherry-pick periods; show intervals, as today |
| Per-model and per-source calibration reports | medium: for power users | credibility | low: the data and metrics exist (`calibration.mjs`) | small samples; keep the "small sample" flags |
| Notifications (ticket posted, bet settled) | medium | engagement | medium: needs email or web push | must not become urgency or loss-chasing prompts |
| Subscription tier | — | revenue | high: billing, entitlements, tax | needs legal review, decision 1 and a payment provider; do not build before staging and email exist. Owner decision 2026-12-18: the last item built, once the app is fully operational (`ENTERPRISE_PROGRESS.md`, "Final phase") |

## Not recommended

- **Placing bets or holding funds.** It would need a bookmaker licence and changes every
  security and compliance requirement.
- **Microservices or a message broker.** The workload (one fetch an hour, a few hundred matches
  a day) does not justify them. One process plus Redis is easier to run and reason about.
