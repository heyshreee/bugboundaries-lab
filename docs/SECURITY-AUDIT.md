# BugBoundaries Lab — Security Audit (v0.2 baseline)

**Baseline commit:** `cd16416`  
**Branch:** `development` → sandbox `dev-work`  
**Scope:** All 16 services, Docker Compose, Nginx, PostgreSQL schema, frontends.

## Method

Every service was inspected for: authentication, authorization, CORS, input validation,
secret handling, SSRF surface, session/cookie configuration, error handling, and
dependency on client-provided data. Findings are classified:

* **P0** — Critical security or platform integrity problem. Must be fixed in Phase 2.
* **P1** — Major functionality or security issue. Fixed in Phase 3.
* **P2** — Missing feature / maintainability gap. Fixed in Phases 4–6.
* **P3** — Infrastructure optimization / documentation. Fixed in Phases 8–9.

> Intentional training vulnerabilities (Boundary B) are listed separately in
> §7 and are **preserved**, not patched.

---

## P0 — Critical security / platform integrity

### P0-1. Internal API has no authentication or authorization (internal-api)

**File:** `internal-api/server.js`

All endpoints are unauthenticated and expose sensitive platform data:

| Endpoint | Exposure |
|----------|----------|
| `GET /api/users` | Full user list (id, email, username, role, active, verified) |
| `GET /api/users/:id` | Any user's profile including `avatar_url`, `bio` |
| `GET /api/organizations` | All organizations + owners |
| `GET /api/reports` | Aggregate counts for users, orgs, products, orders, tickets, files |
| `GET /api/config` | DB host/port/name/user, NODE_ENV, and **all internal service URLs** |
| `GET /api/audit-log` | `lab_events` (event_type, source_service, user_id, payload) |
| `GET /api/service-status` | Probes `/health` of every internal service |

`cors({ origin: true, credentials: true })` reflects any origin with credentials, so a
malicious site can read these responses in a browser with the victim's cookies.

**Required fix (Phase 2):** Require authenticated service-to-service communication (shared
service token or internal JWT), explicit authorization on sensitive endpoints, remove
unauthenticated access to user records/config, never expose DB credentials or secrets,
restrict audit logs and service info to admins.

### P0-2. Permissive CORS on every service (all services)

**Files:** `*/server.js` — `cors({ origin: true, credentials: true })`

Every backend reflects the request `Origin` back as `Access-Control-Allow-Origin` with
`credentials: true`. This means:

* Any origin can make credentialed cross-origin requests and read responses.
* CORS is being used as though it were an access control mechanism (it is not).
* Combined with P0-1, an attacker-controlled site can read Internal API data if the
  victim has a session cookie.

**Required fix (Phase 2):** Replace with explicit origin allowlists. Credentials only for
trusted origins. CORS is not an authentication mechanism.

### P0-3. OAuth `redirect_uri` not validated against registered clients (oauth)

**File:** `oauth/server.js`

`GET /authorize` and `POST /authorize` accept `client_id` and `redirect_uri` from the
request and redirect the user (with an authorization code) to `redirect_uri` without ever
checking it against `oauth_clients.redirect_uris`. No exact matching, no rejection of
wildcard/prefix-based matching.

**Impact:** Open redirect and authorization-code theft → account takeover via OAuth.

**Required fix (Phase 2):** Validate `redirect_uri` against registered client redirect URIs
with exact matching. Reject wildcard/prefix matching. Validate client and authorization
parameters. Preserve legitimate OAuth functionality.

### P0-4. Storage trusts client-provided `user_id`, no ownership checks (storage)

**File:** `storage/server.js`

* `POST /objects` inserts `req.body.user_id || null` — client can claim ownership of
  another user's file.
* `GET /objects/:id`, `GET /download/:id`, `GET /preview/:id`, `DELETE /objects/:id` filter
  only by `id` — no `user_id` ownership check. Any authenticated (or unauthenticated, since
  there's no auth) caller can read/delete any file.

**Required fix (Phase 2):** Enforce server-side ownership checks. Never trust client-provided
`user_id`. Authorize before download/preview/modification. Validate uploaded files and size
limits.

### P0-5. Payments webhook trigger is an open SSRF (payments)

**File:** `payments/server.js`

`POST /webhooks/trigger` calls `fetch(webhook.url)` where `url` is attacker-controlled (set
via `POST /webhooks`). No URL validation, no destination allowlist, follows redirects, no
egress restrictions.

**Impact:** SSRF to loopback (`127.0.0.1`), private ranges (`10.0.0.0/8`,
`172.16.0.0/12`, `192.168.0.0/16`), link-local (`169.254.0.0/16`), and cloud metadata
(`169.254.169.254`). Can reach Internal API, Identity, Docker metadata, etc.

**Required fix (Phase 2):** Restrict destinations to explicitly permitted lab services.
Validate DNS resolution and all resolved addresses. Block loopback/private/link-local/
reserved unless an explicitly configured internal lab destination is allowed. Disable
redirects or revalidate every redirect destination. Network-level egress restrictions.
Keep synthetic payment system functional.

### P0-6. Lab Engine trusts client-provided `user_id`, no authentication (lab-engine)

**File:** `lab-engine/server.js`

* `POST /events` and `POST /learners/:id/events` accept `user_id` from the client body with
  no authentication.
* `challenge.completed` events auto-mark progress complete → a learner can self-report
  completion of any challenge without doing any work.
* No event schema validation beyond event-type enum; no challenge-state validation.

**Required fix (Phase 2):** Authenticate learners before accepting progress events. Derive
identity from verified authentication. Do not trust arbitrary client-provided user IDs.
Validate event schemas and challenge states. Prevent unauthorized progress manipulation.

### P0-7. Hardcoded secrets in docker-compose.yml and source (all services)

**Files:** `docker-compose.yml`, `*/server.js`

* `DB_PASSWORD: bbadmin_secret_2024` in compose and hardcoded in every service `Pool` config.
* `SESSION_SECRET: lab-session-secret-do-not-use-in-prod` in compose.
* eduspace hardcodes `eduspace-session-secret-2024` and `bbadmin_secret_2024`.
* connectly `connectly_secret_change_in_production`; helpdesk
  `helpdesk_secret_change_in_production`.
* OAuth seed client secret is a bcrypt placeholder.

These are committed to version control. **Required fix (Phase 3):** Secret management through
environment variables; no committed secrets; `.env.example` for documentation only.

---

## P1 — Major functionality / security issues

### P1-1. No rate limiting (all services)

No endpoint has rate protection: login, registration, password reset, coupon validation,
webhook trigger, OAuth authorize/token, internal API listing. Enables brute force, OAuth
code abuse, coupon exhaustion, and abuse of unauthenticated endpoints.

### P1-2. No CSRF protection on state-changing requests (all session-based services)

State-changing endpoints (`/auth/login`, `/auth/register`, `/api/orders`, `/api/tickets`,
`/api/coupons/validate`, `/webhooks/trigger`, etc.) accept cookie-based sessions with no
CSRF token or SameSite enforcement beyond `lax`. Vulnerable to cross-site request forgery.

### P1-3. Insecure session/cookie configuration (identity, shop, connectly, helpdesk, oauth)

* `secure: false` — cookies sent over plain HTTP (no TLS in lab).
* `sameSite: 'lax'` — insufficient for sensitive state-changing operations.
* No `__Host-` prefix, no `domain` scoping.
* Session fixation: no session regeneration on login (identity creates session on register,
  login sets `req.session.user` without regenerating `req.sessionID`).

### P1-4. EduSpace SQL parameter bug (eduspace)

**File:** `eduspace/api/server.js` line 232

```js
'SELECT COUNT(*) FROM enrollments WHERE course_id = $1 AND status = $1'
```
called with `[parseInt(req.params.id), 'active']`. Both placeholders are `$1`, so the query
becomes `course_id = <id> AND status = <id>` (integer vs `'active'`). Enrollment count is
always 0; the "course is full" check never triggers, allowing over-enrollment.

**Fix:** Use `$1` and `$2`.

### P1-5. Missing Identity Service integration endpoints (identity)

EduSpace calls:
* `GET /identity/users/:id` — does not exist (identity only has `GET /auth/users` list).
* `GET /identity/users/search?q=` — does not exist.

EduSpace degrades gracefully (empty users array), but this is a broken integration contract.

### P1-6. Mailbox has no authorization (mail)

**File:** `mail/server.js`

`GET /mailbox/:address`, `GET /email/:id`, `DELETE /email/:id` filter only by address/id.
Any caller can read or delete any mailbox or message. No session, no ownership check.

### P1-7. Inconsistent input validation (all services)

Some routes validate bodies; many do not. `sort`, `limit`, `offset` passed raw into SQL
(parameterized, so no injection, but no bounds/schema validation). Error messages sometimes
leak raw `err.message` (eduspace returns `err.message` directly).

### P1-8. Coupon race conditions (shop)

`POST /api/orders` reads coupon, applies discount, then `UPDATE coupons SET used_count =
used_count + 1` non-atomically within no transaction. Concurrent orders can double-use a
coupon beyond `max_uses`.

### P1-9. Inconsistent API response formats (all services)

Some routes return `{ error }`, some `{ user }`, some raw rows, some `{ payment: ... }`.
No standard envelope, no standard error shape, no consistent status-code usage.

---

## P2 — Missing features / maintainability

### P2-1. Research Workspace is localStorage-only stub (research)

No persistence, no server, no auth, no ownership, no search/filter, no endpoint inventory
or HTTP observations beyond the four hardcoded tabs.

### P2-2. Admin Console is a stub (admin)

Static UI calling lab-engine with no authentication, no learner management, no lab
configuration, no seed management, no diagnostics.

### P2-3. Lab Engine is a skeleton (lab-engine)

No real challenge evaluation, no evidence verification, no scoring rules, no learning
progression, no instructor visibility beyond a dashboard.

### P2-4. No versioned database migrations

Schema is a single `postgres/init.sql` run once on container first start (`docker-entrypoint-initdb.d`).
No migration versioning, no rollback, no safe additive-change path. Legacy tables
`lab_progress`, `lab_learner_progress` coexist with no consolidation plan.

### P2-5. No tests

No unit, route, middleware, or integration tests anywhere in the repository.

### P2-6. Committed build artifacts

`connectly/frontend/build/`, `helpdesk/frontend/build/`, `helpdesk/agent/build/` contain
minified JS/CSS committed to version control.

---

## P3 — Infrastructure optimization / documentation

### P3-1. Most Dockerfiles are single-stage, non-minimal

Only ShopSphere API uses a multi-stage build. Other services copy `node_modules` produced by
`npm install --production` but still use `node:20-alpine` without non-root user, resource
limits, or health checks.

### P3-2. PostgreSQL port 5432 exposed to host

`ports: ["5432:5432"]` exposes the database directly to the host/network.

### P3-3. No `.env` usage; secrets hardcoded in compose

Compose hardcodes passwords instead of referencing an `.env` file.

### P3-4. No CI/CD pipeline

No GitHub Actions workflow for lint, tests, or static checks.

### P3-5. Documentation incomplete

No `SECURITY.md`, `CONTRIBUTING.md`, `DEPLOYMENT.md`, `INSTABOX-SETUP.md`,
`KALI-TESTING.md`, `LEARNING-PATH.md`, `CHALLENGE-CATALOG.md`, `TROUBLESHOOTING.md`.

---

## Hardening design notes (Boundary A vs Boundary B)

Control plane (Boundary A) services to harden: Identity, OAuth, Storage, Payments, Mail,
Internal API, Lab Engine, Research Workspace, Admin Console, Portal, Nginx, PostgreSQL.

Vulnerable targets (Boundary B) to **preserve as intentional training surfaces**:
ShopSphere, Connectly, EduSpace, HelpDesk, plus the OAuth/Open-Redirect, Storage/ownership,
Payments/SSRF, and Mail/authorization flaws **when used as designed training scenarios**.
The distinction: the *platform's own* use of these services (e.g. Internal API reading user
records, Lab Engine trusting client user_id) is a control-plane bug to fix. The same class
of flaw exposed *inside* ShopSphere/Connectly/etc. for learners to find is intentional and
documented — it must not be "fixed" out of the curriculum.

## Summary of required security work

| Phase | Focus |
|-------|-------|
| Phase 2 | P0 fixes: Internal API authN/authZ, CORS allowlists, OAuth redirect validation, Storage ownership, Payments SSRF, Lab Engine auth, secrets via env |
| Phase 3 | P1 fixes: rate limiting, CSRF, secure cookies, EduSpace SQL param, Identity integration endpoints, mailbox authorization, input validation, coupon race, error handling, response formats |
| Phases 4–6 | P2: Research Workspace persistence, Admin Console, Lab Engine curriculum, migrations |
| Phase 8 | P3: multi-stage Docker, non-root, resource limits, health checks, CI/CD |
