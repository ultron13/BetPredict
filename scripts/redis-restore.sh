#!/usr/bin/env bash
# Restore a backup into a NEW Redis container (B-07). It never touches the live container.
#
#   scripts/redis-restore.sh <backup.rdb> [target-container] [host-port]
#
# Checks the .sha256, starts redis:7 on a fresh volume with the snapshot as its data, and
# turns the append-only file back on (rewritten from the snapshot). Point the app at it with
# REDIS_URL=redis://127.0.0.1:<host-port>; docs/BACKUP_AND_RECOVERY.md says how to switch over.
set -euo pipefail

SRC=${1:?usage: redis-restore.sh <backup.rdb> [target-container] [host-port]}
NAME=${2:-betpredict-redis-restore}
PORT=${3:-6380}
[ "$NAME" != "betpredict-redis" ] || { echo "refusing to restore over the live container; pick another name" >&2; exit 1; }
[ -f "$SRC" ] || { echo "no such backup: $SRC" >&2; exit 1; }
if [ -f "$SRC.sha256" ]; then
  (cd "$(dirname "$SRC")" && sha256sum -c --quiet "$(basename "$SRC").sha256") || { echo "checksum mismatch: $SRC" >&2; exit 1; }
else
  echo "warning: no $SRC.sha256; integrity not checked" >&2
fi
if docker ps -a --format '{{.Names}}' | grep -qx "$NAME"; then
  echo "container '$NAME' already exists; remove it first (docker rm -f $NAME)" >&2; exit 1
fi

VOL="$NAME-data"
docker volume create "$VOL" >/dev/null
# Copy the snapshot into the new volume before Redis starts, owned by the redis user.
docker run --rm -v "$VOL":/data -v "$(cd "$(dirname "$SRC")" && pwd)":/backup:ro redis:7-alpine \
  sh -c "cp /backup/$(basename "$SRC") /data/dump.rdb && chown redis:redis /data/dump.rdb" >/dev/null
# AOF off for the first start: with it on, Redis would load an empty AOF and ignore dump.rdb.
docker run -d --name "$NAME" -p "$PORT":6379 -v "$VOL":/data redis:7-alpine redis-server --appendonly no >/dev/null
for _ in $(seq 1 30); do [ "$(docker exec "$NAME" redis-cli ping 2>/dev/null)" = "PONG" ] && break; sleep 1; done
while docker exec "$NAME" redis-cli INFO persistence | grep -q '^loading:1'; do sleep 1; done
loaded=$(docker exec "$NAME" redis-cli DBSIZE)
# Rebuild the append-only file from the loaded data, then recreate the container with the
# same flags as the live one (scripts/redis-up.sh), so a restart keeps everything.
docker exec "$NAME" redis-cli CONFIG SET appendonly yes >/dev/null
for _ in $(seq 1 120); do
  info=$(docker exec "$NAME" redis-cli INFO persistence | tr -d '\r')
  echo "$info" | grep -q '^aof_rewrite_in_progress:0' && echo "$info" | grep -q '^aof_rewrite_scheduled:0' && echo "$info" | grep -q '^aof_last_bgrewrite_status:ok' && break
  sleep 1
done
docker rm -f "$NAME" >/dev/null
docker run -d --name "$NAME" --restart unless-stopped -p "$PORT":6379 -v "$VOL":/data redis:7-alpine redis-server --appendonly yes >/dev/null
for _ in $(seq 1 30); do [ "$(docker exec "$NAME" redis-cli ping 2>/dev/null)" = "PONG" ] && break; sleep 1; done
while docker exec "$NAME" redis-cli INFO persistence | grep -q '^loading:1'; do sleep 1; done
after=$(docker exec "$NAME" redis-cli DBSIZE)
[ "$after" = "$loaded" ] || { echo "key count changed across the AOF restart: $loaded -> $after" >&2; exit 1; }
echo "restored: $NAME on :$PORT ($after keys) from $SRC"
echo "before switching to it, set the breaks started since this backup: npm run redis:keep-breaks (docs/BACKUP_AND_RECOVERY.md)"
