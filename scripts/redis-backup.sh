#!/usr/bin/env bash
# Copy a consistent snapshot of the BetPredict Redis out of its Docker volume (B-07).
#
#   scripts/redis-backup.sh [container] [backup-dir] [keep]
#
# Asks Redis for a background save (BGSAVE), waits until it has finished, copies dump.rdb to
# <backup-dir>/redis-<UTC time>.rdb with a .sha256 beside it, and keeps the newest <keep>
# backups. Read-only for the running server; safe while the app is serving.
set -euo pipefail

NAME=${1:-betpredict-redis}
DIR=${2:-backups}
KEEP=${3:-14}
cli() { docker exec "$NAME" redis-cli "$@"; }

[ "$(cli ping)" = "PONG" ] || { echo "Redis container '$NAME' is not answering" >&2; exit 1; }
mkdir -p "$DIR"

before=$(cli LASTSAVE)
cli BGSAVE >/dev/null
for _ in $(seq 1 120); do
  # LASTSAVE moves when the save completes; a failed save is reported in INFO persistence.
  [ "$(cli LASTSAVE)" != "$before" ] && break
  sleep 1
done
[ "$(cli LASTSAVE)" != "$before" ] || { echo "BGSAVE did not finish within 120 s" >&2; exit 1; }
status=$(cli INFO persistence | tr -d '\r' | awk -F: '$1=="rdb_last_bgsave_status"{print $2}')
[ "$status" = "ok" ] || { echo "BGSAVE failed (rdb_last_bgsave_status=$status)" >&2; exit 1; }

dir=$(cli CONFIG GET dir | tail -1)
file=$(cli CONFIG GET dbfilename | tail -1)
out="$DIR/redis-$(date -u +%Y%m%dT%H%M%SZ).rdb"
docker cp "$NAME:$dir/$file" "$out" >/dev/null
(cd "$DIR" && sha256sum "$(basename "$out")" > "$(basename "$out").sha256")
echo "backup: $out ($(wc -c < "$out") bytes, $(cli DBSIZE) keys)"

# Keep the newest $KEEP backups.
ls -1t "$DIR"/redis-*.rdb 2>/dev/null | tail -n +"$((KEEP + 1))" | while read -r old; do rm -f "$old" "$old.sha256"; done
