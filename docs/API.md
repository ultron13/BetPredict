# API conventions

The endpoint list, with every route's request and response, is the table in the README under
"API server (live from Redis)". `tests/scripts/docs.test.mjs` fails the build if a route exists
in the code but not in that table. This page describes what every endpoint has in common.

## Basics

- Base path `/api`, JSON in and out (`Content-Type: application/json`), UTF-8.
- Dates are `YYYY-MM-DD` calendar dates in the slate time zone (`SLATE_TZ`); instants are ISO 8601 UTC.
- Money fields (`stake`, `cashOut`) are decimal numbers with at most 2 decimal places; the
  server stores them in whole cents and computes returns exactly (`shared/money.mjs`).
- Probabilities are 0–1; odds are decimal odds (> 1).

## Authentication and CSRF

- Session cookie `bp_session` (`HttpOnly; SameSite=Lax`, `Secure` in production), set by
  `POST /api/auth/login` and `/register`. There are no API keys or bearer tokens for users.
- Every state-changing request (`POST`, `PUT`, `PATCH`, `DELETE`) must send
  `X-Requested-With: BetPredict`, or it gets 403 `csrf`.
- `/api/metrics` is the one route that uses a bearer token (`METRICS_TOKEN`), for scrapers.

## Idempotency keys

`POST` and `PATCH` requests under `/api/accumulators`, `/api/conversations` and `/api/admin`
accept an optional `Idempotency-Key` header (8–128 of `A–Z a–z 0–9 . _ : -`), after the IETF
draft *The Idempotency-Key HTTP Header Field* (`server/idempotency.mjs`). The first outcome is
kept for 24 hours, scoped to the user, method and path:

- the same key and body again: the stored response is replayed with `Idempotent-Replayed: true`,
  and nothing runs a second time;
- the same key with another body: `422 idempotency_key_reused`;
- while the first request is still running: `409 idempotency_in_progress`, `Retry-After: 1`;
- a 5xx outcome is not kept, so the same key can be retried.

The web client keys the creation of a saved accumulator by its local id and retries a keyed
request once when the network fails, so a lost answer never saves a duplicate. Records are in
Redis (`idem:*`), shared by every instance; without Redis, in the process's memory.

## Errors

Every error is an RFC 7807 / RFC 9457 problem document, served as `application/problem+json`
(`server/problem.mjs`). Besides the standard members it keeps a stable machine-readable `error`
code and, for user-facing errors, a `message` that can be shown as is:

```json
{
  "type": "urn:betpredict:problem:invalid_request",
  "title": "Bad Request",
  "status": 400,
  "detail": "Use a password of at least 10 characters.",
  "instance": "/api/auth/password",
  "requestId": "7d0c…",
  "field": "newPassword"
}
```

`type` is `urn:betpredict:problem:<error code>`; `instance` is the path without its query;
`requestId` matches the `X-Request-Id` header and the server's log line. Other route-specific
members (`field`, `current`, `date`, `running`, ...) are extension members. A failed
`/api/cron/<task>` run is `500 cron_step_failed` with the step's error as `detail`, plus `task`,
`durationMs` and `jobId`. `/api/health`'s 503 is a status report (`{ "status": "degraded", ... }`),
not a problem document.

**Reading an error.** Take the code from `type` (the part after `urn:betpredict:problem:`) and
the message from `detail`. Until iteration 77 (2026-12-22) the API also sent them as `error` and
`message`; it no longer does, so a client that reads `error` must read `type` instead. The web
client reads errors in one place, `readProblem` in `shared/problem.mjs` (used by
`src/lib/http.js`, `src/lib/api.js`, `src/lib/assistant.js` and `src/lib/auth.js`). It still
falls back to `error` and `message` when `type` and `detail` are missing, for a body from a proxy
or one cached before the change. Its `ApiError` also carries `type` and `requestId`.

| Status | Error codes (in `type`) |
|---|---|
| 400 | `invalid_idempotency_key`, `invalid_request` (with `field` when one input is at fault), `invalid_date`, `invalid_days`, `invalid_status`, `invalid_category`, `self_change` |
| 401 | `unauthenticated`, `invalid_credentials` |
| 403 | `csrf`, `forbidden` (not an admin), `account_disabled` |
| 404 | `not_found`, `no_slates`, `conversation_not_found`. Another user's resource is also 404, so ids cannot be probed |
| 409 | `email_taken`, `conflict` (stale `ifRev`; the body has `current`), `last_admin`, `refresh_running`, `refresh_locked` (another process holds the shared refresh lock), `limit` (200 saved accumulators), `idempotency_in_progress` (with `Retry-After: 1`) |
| 422 | `idempotency_key_reused` (an `Idempotency-Key` sent again with a different body) |
| 413 | `payload_too_large` |
| 429 | `rate_limited` (with `RateLimit-*` headers, draft-7); `mfa_locked`: ten wrong two-step codes for the account within an hour, from any address |
| 499 | `assistant_stopped`: the question was stopped with `POST /api/assistant/stop` `{ "askId": "<uuid>" }` (204; the `askId` sent with the question), or its client disconnected |
| 500 | `internal_error`, `cron_failed`, `cron_step_failed` |
| 503 | `assistant_not_configured`, `assistant_disabled`, `refresh_unavailable`, `service_unavailable` (store out of reach, with `Retry-After`), `config_invalid` (Vercel, bad settings); `/api/health` when Redis is down |

(`sign_in_required` is not an HTTP error: the assistant's tools return it to the model when a
signed-out user asks it to save something.)

## Request ids

Every response has `X-Request-Id`. A well-formed incoming id (8–64 of `A-Z a-z 0-9 . _ -`, for
example from a load balancer) is kept; anything else is replaced with a UUID. 500 bodies repeat
it as `requestId`, and the access log and failure log lines carry it.

## Concurrency

Saved accumulators carry `rev`. Send `ifRev` with an edit to have it rejected (409 `conflict`,
nothing written, the latest version in `current`) if someone else changed it first. Without
`ifRev` the last write wins, as before.

## Caching

Public reads (`/api/slate`, `/api/dates`, `/api/stats`, `/api/backtest`, `/api/source-record`, `/api/posted`, `/api/posted-file`, `/api/sports`,
`/api/accumulators/history`) send `Cache-Control: public, max-age=30` and, for the Vercel CDN,
`CDN-Cache-Control: max-age=60, stale-while-revalidate=300` (only on 200 responses), and the server keeps a
15 s in-process cache. `/api/slate` and `/api/accumulators/history` also send a strong `ETag`
(a conditional request with `If-None-Match` gets 304 and no body) and are served from a body
serialised and gzipped once per cache period (B-37). Anything user-specific or operational sends `no-store`.

## Rate limits (per client IP)

Counted in Redis under `rl:<limiter>:<client>`, so the limits hold across every API process
sharing that Redis (B-29). If Redis cannot be reached, each process counts in memory and logs
`rate_limit_store_fallback` once; requests are still limited, not failed.

| Scope | Limit |
|---|---|
| All `/api` | `RATE_LIMIT_PER_MIN` (120) a minute |
| Sign-in | 10 per 15 minutes per IP and email |
| Sign-up | 5 an hour |
| Password change, account deletion | 10 per 15 minutes per account and IP |
| Starting a break | 30 per 15 minutes per account, counted apart from the other account changes |
| Assistant | `ASSISTANT_RATE_PER_MIN` (10) a minute, adjustable in the admin console |
| Admin refresh | 3 per 10 minutes per admin |
| Public prediction reads (`/api/slate`, `/api/dates`, `/api/sports`, `/api/stats`, `/api/backtest`, `/api/source-record`, `/api/posted`, `/api/posted-file`, `/api/accumulators/history`) | `BOT_BURST_LIMIT` (40) per 10 s, on top of the per-minute limit |

### Bot protection

The public prediction reads above are also refused with 403 `automated_client`
(`reason`: `no_user_agent` or `automation_library`) for a request without a User-Agent or from
an HTTP automation library or command-line tool (python-requests, Scrapy, Go's net/http, curl,
wget, axios and the like); a burst past `BOT_BURST_LIMIT` gets 429 `too_many_requests` with
`reason: burst`. Browsers, headless ones included, pass. Health, liveness, metrics, cron, auth
and signed-in routes are never checked. `BOT_GUARD=log` measures without refusing;
`BOT_GUARD=off` turns it off (`server/bot-guard.mjs`).

## Versioning

The API is unversioned and consumed only by the bundled SPA, which is deployed with it. Changes
so far have been additive (new fields, new optional parameters). A breaking change would need a
`/api/v2` prefix or a coordinated deploy; there are no third-party clients today.
