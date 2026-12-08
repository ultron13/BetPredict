#!/usr/bin/env bash
# Installs (or refreshes) a daily cron job that regenerates the predictions slate.
# Idempotent: re-running replaces the existing BetPredict entry, never duplicates it.
#
# Usage:   bash scripts/setup-cron.sh [HH:MM]      (default 00:01 local time: the daily tickets are built at midnight)
# Remove:  bash scripts/setup-cron.sh --remove
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UPDATE_SH="$PROJECT_DIR/scripts/daily-update.sh"
LOG="$PROJECT_DIR/logs/cron.log"
TAG="# betpredict-daily"

mkdir -p "$PROJECT_DIR/logs"
chmod +x "$UPDATE_SH"

# Strip any existing BetPredict entry first.
current="$(crontab -l 2>/dev/null | grep -v "$TAG" || true)"

if [ "${1:-}" = "--remove" ]; then
  printf '%s\n' "$current" | crontab -
  echo "Removed BetPredict daily cron job."
  exit 0
fi

WHEN="${1:-00:01}"
HH="${WHEN%%:*}"; MM="${WHEN##*:}"
CRON_LINE="$((10#$MM)) $((10#$HH)) * * * /bin/bash $UPDATE_SH >> $LOG 2>&1 $TAG"

{ printf '%s\n' "$current"; printf '%s\n' "$CRON_LINE"; } | crontab -

echo "Installed daily cron job:"
echo "  $CRON_LINE"
echo "Logs: $LOG"
echo "List:   crontab -l"
echo "Remove: bash scripts/setup-cron.sh --remove"
