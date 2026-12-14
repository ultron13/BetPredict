#!/usr/bin/env bash
# Installs Playwright's Chromium and its system packages for the e2e and smoke jobs, retrying:
# on 2026-12-14 a runner's apt mirror (packages.microsoft.com) answered 403 and failed PR #177's
# e2e job before any test ran; the same job passed on a re-run. A real failure still fails
# after the last attempt. ATTEMPTS and WAIT_SECONDS are for the test.
set -u
attempts="${ATTEMPTS:-3}"
wait_s="${WAIT_SECONDS:-30}"
for i in $(seq 1 "$attempts"); do
  if npx playwright install --with-deps chromium; then exit 0; fi
  if [ "$i" -lt "$attempts" ]; then
    echo "::warning::Browser install failed (attempt $i of $attempts); retrying in ${wait_s}s"
    sleep "$wait_s"
  fi
done
echo "::error::Browser install failed after $attempts attempts"
exit 1
