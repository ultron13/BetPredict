# Vercel environment variables (project `betpredict`)

Set 2026-12-10. List names with `vercel env ls --scope belo-s-projects`. Sensitive values
can't be read back in Vercel. Every name the code reads (`server/`, `scripts/`, `api/`) is
in this table; that is checked whenever configuration changes.

| Name | Type | Production | Preview | Value / source |
|---|---|---|---|---|
| `REDIS_URL` | Sensitive | ✓ (Redis Cloud `betpredict-redis-preview`, since 2026-12-17) | ✗ (none until OA-11) | set by connecting the store (`rediss://…`); Upstash `betpredict-redis` sets it for development only since 2026-12-17 (`docs/VERCEL_DATABASE.md`) |
| `OPENROUTER_API_KEY` | Sensitive | ✓ | ✓ | from the owner's `.env` |
| `FOOTBALL_DATA_API_KEY` | Sensitive | ✓ | ✓ | from the owner's `.env` |
| `CRON_SECRET` | Sensitive | ✓ | ✓ | generated (`openssl rand -hex 32`); the scheduler's bearer token |
| `MFA_KEY` | Sensitive | ✓ | ✓ | generated (32 bytes, base64); encrypts two-step sign-in secrets |
| `PUSH_NOTICES` | Config | not set (on) | not set (on) | `0` stops all notices to phones; then redeploy |
| `ADMIN_REQUIRE_MFA` | Config | not set (off) | not set (off) | `1` requires two-step sign-in for administrators; off until the owner switches it on (2026-12-12). Set it, then redeploy |
| `METRICS_TOKEN` | Sensitive | ✓ | ✓ | generated (`openssl rand -hex 24`); bearer token for `/api/metrics` |
| `AUTO_UPDATE_MINUTES` | Config | `0` | `0` | schedules replace the in-process timer |
| `TRUST_PROXY` | Config | `1` | `1` | client IPs from Vercel's proxy header |
| `SECURE_COOKIES` | Config | `1` | `1` | HTTPS-only session cookies |
| `SLATE_TZ` | Config | `Africa/Johannesburg` | same | the local day for slates and the midnight build |
| `NODEJS_HELPERS` | Config | `0` | `0` | Vercel's body helpers off; Express parses bodies |
| `OPENROUTER_MODEL` | Config | `nvidia/nemotron-3.5-super-vl:free` | same | |
| `RATE_LIMIT_PER_MIN` | Config | `120` | `120` | |
| `ASSISTANT_RATE_PER_MIN` | Config | `10` | `10` | |
| `ACCA_AI_MAX` | Config | `11` | `11` | lower it if summaries run out of time |
| `ACCA_MIXED_AI_MAX` | Config | `4` | `4` | summaries per mixed batch; lower it if the free daily allowance runs out |
| `SOURCE_TERMS`, `SOURCES_PERMITTED` | Config | not set (`enforce`) | not set | since 2026-12-22, sources whose terms forbid BetPredict's use (bettingexpert, SoccerVital, SportsMole) are off unless `SOURCES_PERMITTED` lists them after written permission. `SOURCE_TERMS=personal` keeps them on, for a private site only. Set, then redeploy |
| `APP_URL` | Config | `https://betpredict-xi.vercel.app` | not set (preview URLs change per deployment) | the deployment's address |
| `THE_ODDS_API_KEY`, `THESPORTSDB_KEY` | — | not set | not set | optional; not in the owner's `.env` |
| `CORS_ORIGIN`, `ODDS_API_FOOTBALL_LEAGUES`, `HTTP_BACKOFF_MS` | — | not set | not set | defaults apply |
| `ADMIN_PASSWORD` | — | **never** | **never** | only for the local `npm run create-admin` |
| `NODE_ENV`, `PORT` | — | set by Vercel | set by Vercel | |
| `BLOB_READ_WRITE_TOKEN` | Config (set by the store) | ✓ | — (development ✓) | token of the private Blob store `betpredict-backups`; used by the daily backup and `npm run redis:backup-fetch` |
| `VERCEL` | — | set by Vercel (`1`) | set by Vercel (`1`) | makes a missing `REDIS_URL` a config error (V-17) |

## The owner's copy of the generated secrets

`/home/belo/.config/betpredict/vercel-secrets.env`: mode 600, outside the repo, never
committed. Preview and production use the same values because they share one database.

## Adding or changing a value

Pipe it in. Never type it as `--value`, and never let it reach the shell history or a log.

```
openssl rand -hex 32 | tr -d '\n' | vercel env add CRON_SECRET production --sensitive --force --scope belo-s-projects
```

A changed value takes effect at the next deployment.

## Rotating

- **`CRON_SECRET` and `METRICS_TOKEN`:** generate, add with `--force` to both
  environments, update the owner's copy, redeploy.
- **`MFA_KEY`:** do not rotate casually. Two-step sign-in secrets stored under the old key
  can no longer be decrypted, and those users must set up two-step sign-in again.
- **API keys:** replace at the provider, then the same as above.
