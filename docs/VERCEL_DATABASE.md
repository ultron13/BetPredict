# Database on Vercel: Upstash Redis

Redis is the only database. It holds slates, accounts, sessions, rate limits, locks and job
records. There is no other store and no migration.

## The resource (provisioned 2026-12-10)

- **Provider:** Upstash for Redis, through the Vercel Marketplace. Free tier: 256 MB and
  500K commands a month.
- **Name:** `betpredict-redis`. **Region:** `iad1`, the same region as the project's
  functions.
- **Connected to:** production only (since 2026-12-10). It is not connected to
  development, so local work keeps using local Redis.
- **Previews have their own database (V-18, 2026-12-10):**
  - `betpredict-redis-preview`, Redis Cloud through the Vercel Marketplace, free plan
    "Redis/30 MB", region iad1, RAM only (no persistence), policy `noeviction`;
  - connected to preview only, where it sets `REDIS_URL` (`rediss://`);
  - created with `vercel integration add redis --name betpredict-redis-preview --meta
    Region=iad1 --no-connect --no-env-pull --no-claim`, then `vercel storage update
    betpredict-redis -e production --yes` and `vercel storage connect
    betpredict-redis-preview -e preview --yes`.
  - **Why Redis Cloud:** Upstash gives a team one free database, and that one is
    production's.
  - **Starts empty:** schedules run only in production. To give a preview data, call
    `POST <preview URL>/api/cron/fetch` with the cron secret. One slate is about 4.7 MB of
    the 30 MB.
  - **Separation proven:** an account registered through a preview existed in the preview
    database and not in production's; it was then deleted.
  - **Since 2026-12-10, branch pushes make no previews** (`git.deploymentEnabled`). The
    database serves only previews made by hand with `vercel deploy`. It is free and kept
    for that.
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

## Backups (V-12)

Upstash has no `BGSAVE` or dump file, so `scripts/redis-backup.sh` (Docker) cannot be used.
`scripts/redis-dump.mjs` makes a **logical** copy instead.
- **Read-only for the source:** it uses only `SCAN`, `TYPE`, `GET`, `ZRANGE` and `PTTL`.
- **Format:** NDJSON (a header line, then `{k, t, ttl, v}` per key), with a `.sha256`
  beside it. Both files are mode 600; they hold account data.
- **Types:** strings, sorted sets, hashes, sets and lists. Anything else stops the dump with
  an error rather than being skipped.
- **Not a point-in-time snapshot:** keys written during the dump may or may not be in it.
  Run it away from 00:00–00:15 local time.

Usage. The URL comes from a named variable, never the command line:

```
vercel env pull /tmp/prod.env --environment production --yes --scope belo-s-projects
SRC_URL=$(grep '^REDIS_URL=' /tmp/prod.env | cut -d= -f2- | tr -d '"'); rm /tmp/prod.env
SRC_URL=$SRC_URL npm run redis:dump -- --from-env SRC_URL --out <backup folder>
```

Restore with `RESTORE_URL=<target> npm run redis:dump-restore -- <file> --to-env RESTORE_URL`.
It checks the `.sha256`, refuses a non-empty target unless `--replace` is given, and refuses
a non-private host unless `--allow-remote` is given. Restoring into the cloud database also
needs a verified backup taken the same day and the owner's written approval (20.0.3).

**Drill, 2026-12-10:**
- **Dump of production:** 15 keys (13 strings, 2 sorted sets; families `cache`, `job`,
  `jobs`, `slate`), 1.77 MB, in 11.9 s from South Africa.
- **Restore** into an empty local scratch database: 333 ms.
- **Re-read:** identical keys, types and values, and TTLs within 10 minutes of the dump.
- **Refusals:** both checked (non-empty target, remote host).
- **Clean-up:** the scratch database was cleared and the dump deleted afterwards.

**Scheduled off-site copies (owner's request, 2026-12-10: on a different system):**
- **Where:** the private Vercel Blob store `betpredict-backups`, in **cdg1 (Paris)**. The
  data lives with another provider (Upstash) in another region (iad1).
- **How:** the `backup-daily` schedule (04:15 Africa/Johannesburg) calls
  `POST /api/cron/backup` (`server/backup.mjs`). It dumps every key, uploads
  `redis/redis-<UTC time>.ndjson` and its `.sha256` (private, never overwritten), and keeps
  the newest **30**.
- **Proven 2026-12-10:**
  - backup on production 200 in 1.9 s, 24 keys, 1.8 MB;
  - downloaded with `npm run redis:backup-fetch`;
  - restored into an empty scratch database, with identical keys and values.
- **Hobby Blob allowance** (docs, 2026-09-23): 1 GB storage, 10,000 simple and 2,000
  advanced operations, 10 GB transfer a month. The backup uses about 93 advanced
  operations (2 uploads and 1 list a day) and about 54 MB. Over a limit, Blob stops for 30
  days (no charge).
- **Restore from the newest off-site copy:**
  ```
  vercel env pull .env.local --environment development --yes   # BLOB_READ_WRITE_TOKEN
  set -a; . ./.env.local; set +a
  npm run redis:backup-fetch -- --out backups/cloud
  RESTORE_URL=redis://127.0.0.1:6379/14 npm run redis:dump-restore -- backups/cloud/<file> --to-env RESTORE_URL
  ```
  Into the cloud database, add `--allow-remote --replace`, but only with the owner's
  written approval.
- **Contents:** a dump also contains short-lived `lock:*` and `rl:*` (rate-limit) keys. They
  expire by themselves (6 minutes and 1 minute).

## Rules

No `FLUSHDB`, key renames or data migrations against the cloud Redis without a verified
backup taken the same day and the owner's written approval.
