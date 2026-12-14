#!/usr/bin/env bash
# Installs Playwright's Chromium and its system packages for the e2e and smoke jobs, retrying:
# on 2026-12-14 a runner's apt mirror (packages.microsoft.com) answered 403 and failed PR #177's
# e2e job before any test ran; the same job passed on a re-run. A real failure still fails
# after the last attempt.
#
# Each attempt is cut off after ATTEMPT_SECONDS (a download hung for over ten minutes on PR
# #219). Cutting one off can leave its apt-get running, holding the package lock: on PR #225
# the next two attempts then failed at once with "Could not get lock /var/lib/dpkg/lock-frontend".
# So before a retry the script waits (up to LOCK_WAIT_SECONDS) until no apt-get or dpkg is
# running. ATTEMPTS, WAIT_SECONDS, ATTEMPT_SECONDS, LOCK_WAIT_SECONDS and APT_BUSY are for the test.
set -u
attempts="${ATTEMPTS:-3}"
wait_s="${WAIT_SECONDS:-30}"
attempt_s="${ATTEMPT_SECONDS:-480}"
lock_wait_s="${LOCK_WAIT_SECONDS:-300}"
apt_busy="${APT_BUSY:-pgrep -x apt-get >/dev/null || pgrep -x dpkg >/dev/null}"
for i in $(seq 1 "$attempts"); do
  if timeout --kill-after=10 "$attempt_s" npx playwright install --with-deps chromium; then exit 0; fi
  if [ "$i" -lt "$attempts" ]; then
    echo "::warning::Browser install failed (attempt $i of $attempts); retrying in ${wait_s}s"
    sleep "$wait_s"
    waited=0
    while bash -c "$apt_busy" && [ "$waited" -lt "$lock_wait_s" ]; do
      [ "$waited" -eq 0 ] && echo "Waiting for the previous attempt's package install to finish"
      sleep 5; waited=$((waited + 5))
    done
  fi
done
echo "::error::Browser install failed after $attempts attempts"
exit 1
