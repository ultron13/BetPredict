# BetPredict — Enterprise Readiness Roadmap

Where the app is today and what it takes to run it for a **global, paying audience**.
Ordered by priority. ⚠️ = legally/financially significant — do not skip.

## Current state (✅ done)
- Multi-sport predictions (9 sports) aggregated from real sources (bettingexpert, The
  Odds API, SportsMole, Sportskeeda) + a transparent model.
- Daily refresh via cron; predictions settled against real scores.
- Redis store with 31-day retention; results tracked + accuracy stats.
- Express API serving live from Redis; React SPA with history + accuracy UI.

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
- **Affiliate integration** with bookmakers (region-aware, compliant) — primary revenue.
- **Editorial layer**: written previews to complement data (SEO + engagement).

## 7. Engineering hygiene
- **Tests**: ✅ Vitest unit + API + component tests with an 85% coverage gate (done). Still to do: API
  integration tests, E2E (Playwright), scraper contract tests against fixture snapshots.
- **CI/CD**: lint + typecheck + test on PR, preview deploys, automated rollouts/rollbacks.
- **TypeScript** across frontend + scripts + API for safety at scale.
- **Infra as code** (Terraform), containerization, blue/green or canary deploys.
- **API contract**: OpenAPI spec + versioning (`/api/v1`), pagination on list endpoints.

---

## Suggested next 5 (highest ROI)
1. ⚠️ Geo/age gating + RG messaging + legal review (unblocks public launch).
2. Canonical team/event ID mapping (fixes settlement & dedup — the biggest data-quality win).
3. Containerize API + workers; managed Redis + Postgres; CDN in front.
4. Observability + alerting (Sentry, health checks, stale-data alerts).
5. TypeScript + Vitest + Playwright + CI/CD pipeline.
