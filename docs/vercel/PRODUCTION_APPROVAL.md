# Production approvals

- **2026-12-11, owner (in chat to Claude Code):** "fix this with correct score  Radnički 1923 v FK Partizan
  shows 0–0 on the live site; the real final was 1–3."
  - Action approved: on production Redis, `npm run unsettle -- --date 2026-12-10 --home "Radnicki 1923"
    --away "Partizan" --apply`, then settle once with a manual override of 1–3 for that match.
  - Backup taken first: `redis-2026-12-11T03-33-13Z.ndjson` (53 keys, sha256 e2f8ef22…).
