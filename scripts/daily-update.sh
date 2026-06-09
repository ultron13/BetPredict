#!/usr/bin/env bash
# Regenerates today's predictions slate. Designed to be run by cron once a day.
# Updates public/data/predictions.json (served live in dev) and, if a production
# build exists, syncs the fresh JSON into dist/data so the built site stays current.
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"

# Make node available under cron's minimal environment (nvm-friendly).
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1 || true
for d in "$HOME/.nvm/versions/node"/*/bin /usr/local/bin /usr/bin; do
  [ -d "$d" ] && case ":$PATH:" in *":$d:"*) ;; *) PATH="$d:$PATH";; esac
done
export PATH

echo "[$(date '+%Y-%m-%d %H:%M:%S')] daily-update starting"

# Ensure the Redis container is running (durable store for slates + results).
if command -v docker >/dev/null 2>&1; then
  docker start betpredict-redis >/dev/null 2>&1 || true
fi

# 1) Generate today's predictions (saves to Redis + writes predictions.json).
node scripts/fetch-predictions.mjs
# 2) Settle finished matches against final scores; materialise history + stats.
node scripts/settle.mjs

# Keep a production build (if present) in sync with the freshly generated data.
if [ -d dist/data ]; then
  cp -rf public/data/. dist/data/
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] synced data into dist/data"
fi

echo "[$(date '+%Y-%m-%d %H:%M:%S')] daily-update done"
