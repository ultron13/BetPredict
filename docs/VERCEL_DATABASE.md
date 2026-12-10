# Database on Vercel: Upstash Redis

Redis is the only database. It holds slates, accounts, sessions, rate limits, locks and job
records. There is no other store and no migration.

## The resource *(waiting for the owner to accept the Upstash terms)*

- **Provider:** Upstash for Redis, through the Vercel Marketplace. Free tier: 256 MB and
  500K commands a month.
- **Name:** `betpredict-redis`. **Region:** `iad1`, the same region as the project's
  functions.
- **Connected to:** production and preview, which share it. It is not connected to
  development, so local work keeps using local Redis.
- **Install, once:**
  ```
  vercel --scope belo-s-projects integration add upstash/upstash-kv --name betpredict-redis \
    --meta primaryRegion=iad1 -e production -e preview --no-env-pull --no-claim
  ```
  The integration sets `REDIS_URL` (and `KV_*`, which the app does not use).
- **Upstash defaults** (FACTS.md): persistence always on; eviction off by default, so data
  is never dropped for space.
- **To check on the live database (V-11/V-12):** that `EVAL` works (the lock release
  script) and the exact URL scheme.

## Client behaviour (`scripts/lib/store.mjs`, built in V-8)

- `rediss://` URLs use TLS; this is read from the URL.
- One client per process or function instance. Concurrent callers share one connect.
- **No offline queue:** commands fail at once while disconnected instead of waiting.
- **Connect timeout 5 s.** A client that never connected retries once, then fails.
  Measured: about 20 ms for a refused connection, 10.0 s for a host that never answers.
  Before V-8 it took 39 s.
- After a connection drops, it keeps reconnecting on the old schedule (21 retries, up to
  3 s apart).
- **Not covered:** a server that accepts the connection and then stops answering. Only the
  function's 300 s limit bounds that; `/api/health` has its own 2 s limit.

## Data lifetime

- Slates live 31 days (TTL) with a sorted index. Account and session data have their own
  TTLs (`docs/DATABASE.md`).
- The rolling month is a few megabytes, far inside 256 MB.

## Backups

`docs/BACKUP_AND_RECOVERY.md` covers the local and Docker Redis. Backups of the cloud
database and a restore drill are V-12; they need the database (OA-1) and backup storage
chosen by the owner (OA-6). Until then, the cloud database has no off-site backup beyond
Upstash's own persistence.

## Rules

No `FLUSHDB`, key renames or data migrations against the cloud Redis without a verified
backup taken the same day and the owner's written approval.
