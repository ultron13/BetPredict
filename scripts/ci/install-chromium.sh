#!/usr/bin/env bash
# Installs Playwright's Chromium and its system packages for the e2e and smoke jobs, retrying:
# on 2026-12-14 a runner's apt mirror (packages.microsoft.com) answered 403 and failed PR #177's
# e2e job before any test ran; the same job passed on a re-run. A real failure still fails
# after the last attempt. Each attempt is cut off after ATTEMPT_SECONDS: on 2026-12-14 a
# download hung for over ten minutes and held PR #219 (the job had no time limit, so GitHub's
# six hours applied). ATTEMPTS, WAIT_SECONDS and ATTEMPT_SECONDS are for the test.
set -u
attempts="${ATTEMPTS:-3}"
wait_s="${WAIT_SECONDS:-30}"
attempt_s="${ATTEMPT_SECONDS:-300}"
for i in $(seq 1 "$attempts"); do
  if timeout "$attempt_s" npx playwright install --with-deps chromium; then exit 0; fi
  if [ "$i" -lt "$attempts" ]; then
    echo "::warning::Browser install failed (attempt $i of $attempts); retrying in ${wait_s}s"
    sleep "$wait_s"
  fi
done
echo "::error::Browser install failed after $attempts attempts"
exit 1
