# BetPredict — Enterprise Readiness Roadmap

> **Not the status file any more (2026-12-22).** The go-live strategy as of 2026-12-07; its open items are carried into the register. Open items and status are tracked in
> one place: "Open items: the single register" at the top of `ENTERPRISE_PROGRESS.md`. This file
> is kept unchanged because code comments and commits cite its IDs.

Where the app is today and what it takes to run it for a **global, paying audience**.
Ordered by priority. ⚠️ = legally/financially significant — do not skip.

## Current state (✅ done; updated 2026-12-07, details in `README.md` and `BUILD_STATUS.md`)
- Multi-sport predictions aggregated from real sources (bettingexpert, The Odds API,
  SportsMole, Sportskeeda), with a source registry and admin on/off switches. The BetPredict
  Model is honestly marked **unavailable** until a fitted model exists (no placeholder numbers).
- Fresh data: the API fetches and settles automatically (`AUTO_UPDATE_MINUTES`, Redis lock),
  on the local slate date (`SLATE_TZ`); football results from football-data.org; a stale-slate
  notice in the UI.
- Redis store with 31-day retention; results, accuracy with sample sizes, proper scores and
  calibration (Platt / beta / isotonic, reliability diagrams, walk-forward).
- BetPredict accumulators: up to 6 different tickets for each of 11 sizes (2–30 legs), mixed
  markets and sports, graded from the ledger, with capped AI summaries.
- Accumulator builder, bet tracker, accounts, and an assistant with slip tools (OpenRouter).
- Express API live from Redis; React SPA; admin console (refresh, data quality, users, settings).
- 18+ gate and responsible-gambling page; WCAG-minded UI down to 320 px.
- Vitest (≈ 1,000 tests, ~98 % statements), Playwright end-to-end journeys, CI workflow.

---

## 0. ⚠️ Legal, compliance & responsible gambling (BLOCKER for going live)
Gambling content is heavily regulated and varies by country/US-state.
- **Geo-restriction / geo-blocking** by IP + declared location; block or adapt where
  betting content is illegal (many US states, several countries).
- **Age verification (18+/21+)** gate before content; KYC if you ever touch wagering.
- **Licensing**: affiliate/odds-content rules differ per jurisdiction (UKGC, MGA, state
  regulators). Get legal review before monetizing via bookmaker affiliate links.
- **Responsible gambling**: prominent RG messaging, self-exclusion links, deposit-limit
  resources, region-correct helplines (not just BeGambleAware).
- **Ad/affiliate disclosure**, T&Cs, privacy policy, cookie consent (GDPR/CCPA).
- **Data privacy**: GDPR/CCPA/LGPD — consent management, data-subject requests, retention
  policy, DPA with vendors.

## 1. Data quality & trust (the product's core value)
- **Team-name normalization service**: canonical IDs + alias mapping across sources
  (the current `norm()` is lossy). Use a sports-data master (e.g. Sportradar, Opta,
  TheSportsDB premium) as the entity backbone; map all sources to canonical event IDs.
- **More odds coverage**: The Odds API for football/tennis/etc. too; multiple odds
  providers for redundancy and true line consensus.
- **Closing-line value & calibration**: track predicted prob vs. actual outcomes
  (Brier score, reliability curves) so "accuracy" is statistically honest.
- **Settlement robustness**: handle pushes/voids, postponements, extra time/penalties,
  market-specific rules; per-market settlement (not just the headline tip).
- **Tipster/source leaderboards** with ROI (not just hit rate) and sample-size caveats.

## 2. Architecture & scalability (global audience)
- **Stateless API + horizontal scaling** behind a load balancer; the API is already
  stateless — containerize it (Docker) and run N replicas.
- **Managed Redis** (Upstash / ElastiCache / Redis Cloud) with replication + persistence;
  separate cache vs. durable store. Consider **Postgres** as the system of record for
  long-term history/analytics, Redis as hot cache.
- **CDN in front of everything** (Cloudflare/Fastly/CloudFront): cache `/api/slate`,
  `/api/dates`, `/api/stats` (they're public + already send `Cache-Control`). Edge-cache
  the SPA assets globally → low latency worldwide.
- **Decouple ingestion**: move scrapers/odds-fetch/settlement to a queue + workers
  (BullMQ/SQS) instead of a single cron; retries, backoff, dead-letter queues.
- **Per-source circuit breakers & schema validation** (zod) so one bad source can't
  poison a slate; snapshot raw payloads for replay/debugging.

## 3. Reliability & operations
- **Observability**: structured logging (pino), metrics (Prometheus/OpenTelemetry),
  tracing, dashboards (Grafana), uptime + synthetic checks on `/api/health`.
- **Error tracking**: Sentry for API and frontend.
- **Alerting**: page on stale slate (no fresh data), settlement failures, quota
  exhaustion (The Odds API 500/mo), Redis down.
- **SLOs**: define availability/latency targets; the `/api/health` 503 already supports LB
  health checks.
- **Backups & DR**: Redis AOF/RDB backups, Postgres PITR, multi-region failover.
- **Quota management**: cache odds aggressively; schedule fetches to stay within API limits;
  budget alerts.

## 4. Security
- **Secrets management** (Vault / cloud secret manager) instead of `.env` on disk.
- **API hardening**: input validation, stricter per-IP + per-key rate limits, request size
  limits, tighten CSP/CORS to known origins, WAF (Cloudflare/Vercel) + bot mitigation.
- **Dependency & container scanning** (Dependabot, Trivy, `npm audit` in CI), SBOM.
- **AuthN/AuthZ** for any user features (see §6): OAuth/OIDC, JWT sessions, RBAC.
- **TLS everywhere**, HSTS, secure cookies.

## 5. Global / i18n & UX
- **i18n** (react-intl/i18next): translate UI; localized dates, **time zones** (show
  kickoff in the user's TZ — currently server-local), number/odds formats.
- **Odds format toggle**: decimal / fractional / American per region.
- **Accessibility (WCAG 2.2 AA)**: keyboard nav, ARIA, contrast, screen-reader testing.
- **Performance**: code-split, lazy-load history, virtualize long match lists, image/CDN
  optimization, Core Web Vitals budget. (Bundle currently ships all data inline as
  fallback — switch fully to API + small initial payload.)
- **PWA / mobile**: installable, offline cache of last slate, push notifications for
  tips/results. Native apps later.
- **SEO**: SSR/SSG for prediction pages (Next.js) → discoverability for a content product;
  structured data (schema.org SportsEvent).

## 6. Product & monetization
- **Accounts**: favorites, followed leagues/teams, notification preferences.
- **Personalization & alerts**: "your teams play today", value-bet alerts.
- **Premium tier**: advanced stats, model confidence, historical ROI, API access.
  **Built last** (owner decision, 2026-12-18): Free vs Pro tiers are the final phase of the
  enterprise upgrade, after the app is fully operational. Plan in `ENTERPRISE_PROGRESS.md`
  ("Final phase").
- **Affiliate integration** with bookmakers (region-aware, compliant) — primary revenue.
- **Editorial layer**: written previews to complement data (SEO + engagement).

## 7. Engineering hygiene
- **Tests**: ✅ Vitest unit + API (supertest on the real app) + component tests with an 85% coverage
  gate, and ✅ Playwright end-to-end journeys (`npm run e2e`). Still to do: scraper contract tests
  against fixture snapshots; e2e in CI.
- **CI/CD**: ✅ lint, coverage, build and `npm audit` on pushes to main and on pull requests (`.github/workflows/ci.yml`).
  Still to do: typecheck, preview deploys, automated rollouts/rollbacks.
- **TypeScript** across frontend + scripts + API for safety at scale.
- **Infra as code** (Terraform), containerization, blue/green or canary deploys.
- **API contract**: OpenAPI spec + versioning (`/api/v1`), pagination on list endpoints.

---

## Suggested next 5 (highest ROI)
1. ⚠️ Geo/age gating + RG messaging + legal review (unblocks public launch).
2. Canonical team/event ID mapping (fixes settlement & dedup — the biggest data-quality win).
3. Containerize API + workers; managed Redis + Postgres; CDN in front.
4. Observability + alerting (Sentry, health checks, stale-data alerts).
5. TypeScript, and CD (Vitest, Playwright and CI are done).
