# Deployment

BetPredict runs as **one Node process** (the API, the built site and the scheduled fetch/settle
it starts as child processes) plus **Redis**, which holds every piece of state. This page covers
the container route, which was verified on 2026-12-09. The plain `npm start` route is in the
README under "Deploying to production"; the settings table there applies to both.

## What was verified, and what was not

| Checked (2026-12-09, Docker 29.1, Compose v5.4) | Result |
|---|---|
| `docker build -t betpredict .` | builds; build stage runs `vite build`, runtime stage has production dependencies only |
| Run against a scratch Redis, auto-update off | `/api/live` 200, `/api/health` 200, `/` 200 (the site), `/api/slate` 404 (empty Redis, expected) |
| Process user | `uid=1000(node)`, not root |
| `node scripts/migrate.mjs` inside the container | schema 0 → 1 applied |
| Docker `HEALTHCHECK` | `healthy` after the start period |
| `docker stop` | `SIGTERM` handled, exit code 0, well inside the grace period |
| `docker compose config` | valid |
| CI job `image` | builds the image and repeats the smoke test on every push (see `.github/workflows/ci.yml`) |

**Not verified:** a deployment on a real host behind TLS, a managed Redis (`rediss://`), running
several API replicas, and `docker compose up` with a filled-in `.env`. The compose stack was not
started end to end here, because that would have run the fetch with the developer's real
provider keys and spent their API quota. Its parts were run individually, as listed above.

## Docker Compose (single host)

```bash
cp .env.example .env            # provider keys, OPENROUTER_API_KEY, TRUST_PROXY=1 behind a proxy
docker compose up -d --build
docker compose exec api node scripts/migrate.mjs
docker compose exec api node scripts/create-admin.mjs you@example.com
docker compose ps               # both services healthy
```

- `REDIS_URL` and `NODE_ENV=production` are set by `docker-compose.yml` and take precedence over `.env`.
- Redis runs with AOF on, in the named volume `redis-data`. Back it up as described in
  [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md). The backup script defaults to the container name
  `betpredict-redis`; for the compose stack pass the compose container as its first argument:
  `bash scripts/redis-backup.sh "$(docker compose ps -q redis)"` (container ids work as names).
- `init: true` gives the API a proper PID 1, so the fetch/settle child processes are reaped.
- The host port is `${BETPREDICT_PORT:-3001}`. Publish it only to the reverse proxy.

## TLS and the reverse proxy

The API speaks plain HTTP. Terminate TLS in front of it (Caddy, nginx, a cloud load balancer):

- Set `TRUST_PROXY=1` (or the number of proxy hops). Without it every client shares the proxy's
  rate limit; with it set and **no** proxy in front, clients can spoof their address.
- Do not buffer `text/event-stream` (the assistant streams). The API sends `X-Accel-Buffering: no` for nginx.
- `NODE_ENV=production` marks the session cookie `Secure`, so the site only works over HTTPS.

## Health checks

| Endpoint | Meaning | Use it for |
|---|---|---|
| `GET /api/live` | the process answers; no dependency checked | liveness / restart decisions (the image's `HEALTHCHECK`) |
| `GET /api/health` | Redis answers within 2 s (503 otherwise) | readiness / load-balancer routing |
| `GET /api/metrics` | Prometheus text, needs `METRICS_TOKEN` | scraping and alerting, see [OPERATIONS.md](OPERATIONS.md) |

Restarting on a failed `/api/health` is a mistake: a Redis outage would restart every API
process without fixing anything.

## Startup configuration checks

`server/config.mjs` checks every setting before the server listens. A malformed value stops the
process with exit code 1 and a `config_invalid` log line naming the setting; in a container this
shows as a restart loop with that line in `docker logs`. Valid but risky choices (plain
`redis://` to a public host, `CORS_ORIGIN=*` in production, no assistant key) are logged as
`config_warning`.

## Release and rollback

1. Take a backup (`npm run redis:backup`, or the steps in BACKUP_AND_RECOVERY.md).
2. Build and tag the image with the commit: `docker build -t betpredict:$(git rev-parse --short HEAD) .`
3. Run `node scripts/migrate.mjs` with the new image. Migrations are additive and safe to repeat.
4. Replace the container. The site's `index.html` is revalidated on every load, and hashed
   assets are cached for a year, so browsers pick up the new build at once.
5. Rollback: start the previous tag. Data written by the new version uses additive fields, which
   older versions ignore (see DATABASE.md). If a migration has to be undone, restore the backup.

## Scaling notes

- The API is stateless apart from a 15 s in-process cache, so several replicas can share one Redis.
  Accumulator edits use a Redis compare-and-set (B-20), and the automatic update takes a Redis
  lock, so only one replica runs a fetch.
- Rate limits are counted in Redis and shared by every replica on it (B-29; checked with two
  local processes on one Redis). While Redis is unreachable each replica counts on its own.
  No multi-replica deployment has been run.
- Redis is a single instance. There is no replica or failover; see BACKUP_AND_RECOVERY.md for
  recovery objectives.
