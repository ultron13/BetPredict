# Security

What BetPredict protects, the controls in place with the tests that hold them, the automated
scans, and the known gaps. Last reviewed 2026-12-09 (branch `ralph/hardening`).

## What there is to protect

BetPredict **holds no money, takes no deposits and places no bets**. Users type in stakes and
cash-outs for bets they placed elsewhere, and the app works out returns and profit. The assets are:

| Asset | Where | Impact if exposed or altered |
|---|---|---|
| Account credentials | `user:{id}` (scrypt hash), session cookie | account takeover |
| Users' saved and tracked bets, assistant conversations | `acca:{id}`, `conv:{id}` | privacy; altered P/L history |
| Provider and model API keys | server environment only | spent quota, provider bans |
| Published predictions and track record | `slate:{date}` | misleading users; reputational and regulatory harm |
| Admin functions (sources, refresh, users, settings) | `/api/admin/*` | data tampering, user lock-out |

## Controls

| Area | Control | Held by |
|---|---|---|
| Passwords | scrypt (N 2^15, r 8, p 1), 16-byte salt, constant-time compare; 10–200 chars | `tests/server/auth.test.mjs` |
| Two-step sign-in (optional) | screens: code step at sign-in, setup and turn-off in Account settings, admin users column (B-31-b-2); TOTP (RFC 6238, SHA-1, 6 digits, 30 s, ±1 step) via `otpauth`; asked for only after a right password; each code works once, decided atomically by a Redis `SET NX` claim so two requests at once cannot both spend it (iteration 81) (last step recorded); 8 single-use recovery codes stored as SHA-256; secret encrypted with AES-256-GCM under `MFA_KEY`; setup and turning off need the password; same throttle as sign-in (B-31-b-1) | `mfa.test.mjs` (RFC 6238 vectors, replay, recovery, tamper) |
| Two-step sign-in required for admins (switch, off for now) | `ADMIN_REQUIRE_MFA=1`: `requireAdmin` refuses an admin without it (403 `admin_mfa_required`), the setup routes stay open to them, turning it off closes the admin API again; needs `MFA_KEY` or the server will not start. Off until the owner switches it on (2026-12-12) | `mfa.test.mjs`, `config.test.mjs`, `admin.test.jsx`, `two-step.test.jsx` |
| Sessions | 32 random bytes in an `HttpOnly; SameSite=Lax` cookie, `Secure` in production; only the SHA-256 is stored; 30-day TTL; password change ends every session; disabling a user signs them out everywhere | `auth.test.mjs`, `admin.test.mjs` |
| Brute force | sign-in 10 per 15 min per IP + email; wrong second-factor codes 10 per hour **per account**, from any address, then 429 `mfa_locked` (sign-in, turning two-step off, new recovery codes; a right code clears the count; iteration 80). The lock lets someone who has the password keep the owner out for up to an hour, accepted over letting them guess the code; sign-up 5 per hour per IP; password change and account deletion throttled like sign-in; starting a break has its own limit (30 per 15 min per account), so wrong passwords never stand in its way (iteration 173); `/api` 120 per minute per IP; assistant 10 per minute; admin refresh 3 per 10 min | `auth.test.mjs`, `app.test.mjs`, `admin.test.mjs` |
| Account enumeration | sign-in gives the same answer after the same scrypt work for unknown emails and wrong passwords. **Sign-up and changing an account's email still reveal a taken address** (B-12, needs email delivery) | `auth.test.mjs` |
| CSRF | every state-changing `/api` request needs `X-Requested-With: BetPredict`; CORS allows only GET/HEAD/OPTIONS and, in production, no other origin unless `CORS_ORIGIN` names it | `auth.test.mjs`, `admin.test.mjs` ADM-01, `config.test.mjs` |
| Authorization | owner checks on every saved-accumulator and conversation read and write (another user's id is a 404, never a 403, so ids cannot be probed); admin routes 401 signed out, 403 for members; sign-up never creates an admin; an admin cannot change their own role or disable themselves; the last admin cannot delete their account | `accumulators-api.test.mjs` ACC-02, `conversations.test.mjs`, `admin.test.mjs` ADM-01 |
| Mass assignment | server-owned fields (`ownerId`, `results`, computed odds and returns) sent by a client are ignored | `accumulators-api.test.mjs` |
| XSS | React escapes text; API responses are JSON with `nosniff` and a script-blocking CSP (helmet defaults); stored names and titles with markup come back unchanged and render as text | `sec06.test.mjs`, `tests/ui/sec06.test.jsx` |
| Outside scripts and trackers | None are allowed: the CSP permits only our own files, `npm run third-party` reads every built file for outside scripts, unknown hosts and known analytics, and the e2e run and the daily live check fail on a request to another site. Adding one needs the owner's decision and a consent notice | `check-third-party.test.mjs`, `e2e/smoke-faults.spec.mjs` |
| Browser features (S-12) | `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()` on every response (`server/security-headers.mjs`, repeated in `vercel.json` for the static pages): an injected script or a framing page cannot ask for features the app never uses (OWASP HTTP Headers Cheat Sheet) | `permissions-policy.test.mjs`, `vercel-config.test.mjs`, e2e S-12, `npm run smoke:prod` |
| Injection | Redis only (no SQL); keys are built from validated ids and dates (`DATE_RE`, UUIDs); request bodies are size-limited (64 KB assistant) and validated per field | `app.test.mjs` (`parseDateParam`), route tests |
| SSRF | the server fetches only fixed provider hosts from the pipeline scripts; no user-supplied URL is ever fetched | code review (`scripts/lib/providers.mjs`, `http.mjs`) |
| Secrets | keys only in the server environment; never in responses, logs or the built bundle | `tests/server/secrets.test.mjs` |
| Logging | JSON lines; no passwords, cookies, tokens or hashes; access log omits query strings; request ids validated so they cannot inject log lines | `auth.test.mjs`, `observability.test.mjs`, `app.test.mjs` |
| Self-exclusion after deletion | deleting an account (or changing its email) during a break keeps only the SHA-256 of the address and the break's end, expiring with the break, so the address cannot sign up again until then; the refusal (409 `email_unavailable`) names no break or date, as anyone can type an address. An email hash is guessable for a known address, so it says that some deleted account with it was on a break: kept no longer than the break | `self-exclusion.test.mjs` |
| Security events | every failed sign-in, wrong code, disabled-account sign-in, throttled attempt and wrong password on an account route is an `auth_failed` line with reason, action, client address and request id, never the email, password or code; `bp_auth_failures_total{reason}` with an alert rule (B-40). The client address is personal data: keep logs only as long as needed for investigations (30–90 days is typical) and set that in the log store | `auth-failures.test.mjs` |
| Configuration | every setting checked at startup; bad values stop the process (`config_invalid`); risky ones warn | `config.test.mjs` |
| Proxy trust | `X-Forwarded-For` trusted only with `TRUST_PROXY` set, so clients cannot choose their own IP to dodge rate limits | `app.test.mjs` (`parseTrustProxy`) |
| Container | runs as `node` (uid 1000); no npm, yarn or corepack at runtime; OS packages upgraded at build | CI job `image` |
| Admin audit trail | each admin change of a user, source or setting, and each refresh started, is stored with who, when, and the values before and after (ids only, newest 1000); a failed write goes to the error log | `admin-audit.test.mjs`, `admin-audit-db.test.mjs` |
| Data integrity | money in exact integer minor units; record and index written in one transaction; compare-and-set on accumulator edits; audit trail on stake and cash-out edits | `money.test.mjs`, `db.test.mjs`, `db-redis.integration.test.mjs` |

## Automated scanning

| Scan | Where | Result on 2026-12-09 |
|---|---|---|
| Dependency audit | CI `verify`: `npm audit --omit=dev --audit-level=high` | `npm audit` (all deps): 0 vulnerabilities |
| Secret scan, whole history | CI `secrets`: gitleaks v8.24.2, `.gitleaks.toml` | 111 commits: 146 raw hits, all false positives (the club name Bodø/**Glimt** matches GitLab's `glimt-` token rule; one fake sentinel key in a test). After the reviewed allowlist: none |
| Container image | CI `image`: Trivy 0.58.1, HIGH/CRITICAL with a fix fail the build | before: 12 Alpine + 34 in the bundled npm CLI (none in app dependencies). After removing npm and `apk upgrade`: **0** |
| Static analysis | ESLint (`npm run lint`) and `tsc --checkJs` over `shared/`, `server/`, `scripts/` | clean |

Not in place: CodeQL or another SAST engine (whether it is free depends on the repository's
GitHub plan), DAST against a running deployment, and infrastructure-as-code scanning (there is none to scan).

## Known gaps (the open ones are in the register at the top of ENTERPRISE_PROGRESS.md)

- **No email delivery** (B-12, blocked on a provider decision): no password reset or email
  verification (at sign-up or when an account changes its address), and both reveal whether an
  email is registered. A changed address is not told to the old one.
- **No multi-factor authentication.** It would be reasonable for administrators once email or
  TOTP is chosen.
- **Rate limits fall back to per-process counts while Redis is down** (B-29). Normally they
  are shared through Redis by every replica. During an outage, N replicas allow N × each limit
  until Redis is back.
- **Age gate is self-declared** (B-10, blocked on a jurisdiction decision).
- **Two-step sign-in is optional, not required for admins** (B-31-b). Admins choose it in
  Account settings, and the admin users table shows who has it on. Requiring it for the admin
  role is a policy decision, and nothing enforces it.
- **A code used by two sign-ins at the same moment** could be accepted twice. The last-used step
  is read, then written, and sign-in is throttled to 10 attempts per 15 minutes.

## Reporting a vulnerability

Email the maintainer privately rather than opening a public issue. Include steps to reproduce
and the `X-Request-Id` of any failing request. Rotate the provider keys in `.env` and restart
if one may have leaked; sessions can be ended for everyone by disabling and re-enabling the
users concerned in the admin console, or for one user by a password change.
