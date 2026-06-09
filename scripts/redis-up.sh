#!/usr/bin/env bash
# Start (or reuse) the BetPredict Redis container with a persistent volume.
set -euo pipefail

NAME=betpredict-redis
if docker ps -a --format '{{.Names}}' | grep -qx "$NAME"; then
  docker start "$NAME" >/dev/null
  echo "Redis container '$NAME' is running."
else
  docker run -d --name "$NAME" --restart unless-stopped \
    -p 6379:6379 -v betpredict-redis-data:/data \
    redis:7-alpine redis-server --appendonly yes >/dev/null
  echo "Created and started Redis container '$NAME'."
fi
docker exec "$NAME" redis-cli ping
