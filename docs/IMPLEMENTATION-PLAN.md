# BugBoundaries Lab — Implementation Plan

**Baseline commit:** `cd16416`  
**Working branch:** `dev-work` (sandbox) → merge to `development` → push to GitHub  
**Target:** Complete, secure, maintainable bug bounty training platform (v0.3 → v1.0).

This plan is executed phase by phase. No phase is skipped. Fixes are implemented only
after the service dependencies are understood (see `docs/ARCHITECTURE.md`,
`docs/SERVICE-MAP.md`, `docs/SECURITY-AUDIT.md`).

---

## Phase 0 — Sandbox & Baseline (DONE)

* Repository inspected at `F:\Bugbounty\lab\bugboundaries-lab`.
* Baseline commit confirmed: `cd16416` (HEAD == origin/main == origin/development).
* Isolated sandbox worktree created: `bugboundaries-sandbox` on branch `dev-work` at
  `cd16416`.
* Original repository preserved unchanged.
* Phase 1 audit documents written: `docs/ARCHITECTURE.md`, `docs/SERVICE-MAP.md`,
  `docs/SECURITY-AUDIT.md`, this file.

---

## Phase 1 — Full Architecture Audit (DONE)

Deliverables:
* `docs/ARCHITECTURE.md` — system design, two-boundary model, topology, data model.
* `docs/SERVICE-MAP.md` — per-service routes, schemas, dependencies, maturity.
* `docs/SECURITY-AUDIT.md` — P0/P1/P2/P3 findings.
* `docs/IMPLEMENTATION-PLAN.md` — this file.

No implementation was started before dependencies were understood.

---

## Phase 2 — Critical Security Remediation (P0)

Goal: Secure the platform control plane (Boundary A). Preserve intentional training
vulnerabilities in Boundary B.

### 2.1 Internal API — authentication & authorization
* Add service-to-service auth: shared internal service token (`INTERNAL_SERVICE_TOKEN`)
  validated via middleware on all endpoints except `/health`.
* Add role-based authorization: `GET /api/users`, `/api/users/:id`,
  `/api/organizations`, `/api/audit-log` → admin/service only.
* `GET /api/config`: remove DB user/host exposure in production; keep service URLs but
  gate behind admin.
* `GET /api/service-status`, `GET /api/reports`: admin/service only.
* Replace `cors({ origin: true, credentials: true })` with explicit allowlist.
* Never log or return `DB_PASSWORD`/`SESSION_SECRET`.

### 2.2 CORS — explicit origin allowlists
* Create shared CORS helper (or per-service config) with `ALLOWED_ORIGINS` env
  (comma-separated). Reflect only listed origins; credentials only for trusted origins.
* Default to denying when origin not in list.
* Document that CORS ≠ authentication.

### 2.3 Storage Service — ownership & validation
* Derive `user_id` from authenticated session/token, never `req.body.user_id`.
* Add ownership check (`WHERE id = $1 AND user_id = $2`) on GET/preview/download/delete.
* Validate upload file types (extension + mime), enforce size limit (keep 50MB cap,
  configurable), sanitize stored filenames, prevent path traversal in `file_path`.

### 2.4 OAuth Service — redirect URI validation
* Load registered `redirect_uris` per client; validate `redirect_uri` with exact match in
  `GET /authorize` and `POST /authorize`.
* Reject wildcard (`*`) and prefix-based matching.
* Validate required params (`client_id`, `redirect_uri`, `response_type`, `scope`, `state`).
* Preserve authorize/token/userinfo flows for legitimate clients.

### 2.5 Lab Engine — authenticate learners, derive identity
* Add auth middleware: require valid session (via Identity `/auth/me`) or bearer token.
* Derive `user_id` from verified session, reject client-provided `user_id` in event body.
* Validate event schema and challenge state before writing `lab_events`.
* Auto-progress only on verified `challenge.completed` from authenticated learner;
  ignore client claims of completion without evidence (Phase 6 strengthens this).

### 2.6 Payments Service — SSRF protection
* Allowlist of permitted webhook destinations (explicit lab service hostnames + configured
  internal lab destinations).
* Validate URL scheme (http/https only), hostname, and all resolved IP addresses.
* Block loopback (`127.0.0.0/8`, `::1`), private (`10/8`, `172.16/12`, `192.168/16`),
  link-local (`169.254/16`), multicast/reserved unless explicitly allowlisted.
* Disable redirects (`follow: 0` equivalent) or revalidate every redirect destination
  against the allowlist.
* Apply network-level egress restriction where possible (Compose network segmentation;
  note: Docker does not provide per-container egress firewalling without additional tooling
  — document as operator responsibility).
* Keep synthetic payment flow functional (create/authorize/capture/refund/get).

### 2.7 Secrets via environment variables
* Remove hardcoded `DB_PASSWORD`, `SESSION_SECRET` from compose and source.
* Compose references `${POSTGRES_PASSWORD}`, `${SESSION_SECRET}`, `${DB_USER}`, etc.
* `.env.example` documents all required variables (dev-only defaults clearly labeled).
* No `.env` committed (already gitignored).
* No committed `*.pem`/`*.key`/`*.crt`/`*.p12`.

### 2.8 Migration: control-plane table ownership (documented)
* Before touching `lab_progress` / `lab_learner_progress` / `lab_learners`, write the
  migration plan (see §Phase 2 migration note below). Preserve existing learner data.

### Migration plan — lab progress tables (documented before any DDL)
Current state:
* `public.lab_progress(user_id, challenge_id, status, attempts, solved_at, notes)` — init.sql.
* `public.lab_learners(id, name, email)` — Lab Engine `initDB()`.
* `public.lab_learner_progress(learner_id, challenge_id, status, completed_at)` — Lab Engine `initDB()`.

Plan:
1. Add versioned migration files under `postgres/migrations/` (e.g. `001_init.sql`,
   `002_consolidate_progress.sql`).
2. `002_consolidate_progress.sql`: create canonical `lab_learner_progress` if missing,
   copy existing `lab_progress` rows into it (mapping `user_id` → `learner_id` where a
   `lab_learners` row exists, else create one), preserve `attempts`/`solved_at`/`notes`,
   keep `lab_progress` as a legacy read-only view or leave in place (do not drop — data
   preservation). Mark migration as additive + backfill, non-destructive.
3. All services read/write through Lab Engine API; no direct table access by apps.
4. Migration executed on InstaBox via Compose entrypoint or explicit `docker compose exec
   postgres psql -f` step; recorded in deployment notes.

---

## Phase 3 — P1 Fixes

### 3.1 Rate limiting
* Add `express-rate-limit` (or equivalent) to all services: global per-IP limits plus
  stricter limits on auth (`/auth/login`, `/auth/register`), OAuth (`/authorize`,
  `/token`), coupon validation, webhook trigger.
* Distinguish hard lockout vs soft throttle; document per-endpoint limits.

### 3.2 CSRF protection
* CSRF token (`csurf`-style or double-submit cookie) on all state-changing
  session-based endpoints (`/auth/login`, `/auth/register`, `/api/orders`,
  `/api/tickets`, `/api/coupons/validate`, `/webhooks/trigger`, profile/password changes).
* SameSite review: `strict` for state-changing, `lax` for navigation.

### 3.3 Secure session & cookie config
* `secure: true` behind TLS (or conditional on `NODE_ENV=production`); `sameSite:
  'lax'` minimum, `strict` where appropriate; `__Host-` prefix; `httpOnly`; `maxAge`
  reviewed; session regenerated on login.

### 3.4 EduSpace SQL parameter bug
* Fix `course_id = $1 AND status = $1` → `$1` and `$2`.

### 3.5 Identity Service integration endpoints
* Add `GET /users/:id` and `GET /users/search?q=` (admin-scoped or public profile as
  appropriate) so EduSpace integrations work.

### 3.6 Mailbox authorization
* `GET /mailbox/:address`, `GET /email/:id`, `DELETE /email/:id`: require authentication
  and verify the caller owns the address/message (or is admin).

### 3.7 Input validation
* Joi/Express-validator-style validation on all request bodies/query/params.
* Bounds on `limit`/`offset`, allowed `sort` values, enum checks.

### 3.8 Coupon race conditions
* Wrap coupon validation + `used_count` increment in a transaction with `SELECT ... FOR
  UPDATE` (or atomic `UPDATE ... SET used_count = used_count + 1 WHERE used_count <
  max_uses RETURNING *`).

### 3.9 Error handling
* No raw `err.message` to clients. Standard 500 shape. Log server-side.

### 3.10 Consistent API response format
* Standard envelope `{ data, error, meta }` across control-plane APIs; keep vulnerable
  target responses realistic (they are training surfaces, documented separately).

---

## Phase 4 — Research Workspace (persistent)

Replace localStorage stub with persistent, authorized workspace.

Backend (`research/server.js`):
* PostgreSQL schema: `research.notes`, `research.assets`, `research.endpoints`,
  `research.findings`, `research.evidence`, `research.requests` — all with `user_id`.
* REST API: CRUD for each, search/filter (`?q=`, `?category=`, `?status=`),
  export/import JSON.
* Auth: require Identity session; derive `user_id` from verified auth; ownership checks
  on every row.
* Frontend: keep existing UI look/feel; swap `localStorage` calls for API calls; keep
  tabs (Assets, Endpoints, Findings, Notes) and markdown preview.

No secrets in browser. No exposure of other users' rows.

---

## Phase 5 — Admin Console

Backend (`admin/server.js`):
* Auth: verified administrator (Identity `role = admin`) via session; middleware on all
  mutating endpoints.
* Capabilities:
  * Learner management (list, create, disable, role change).
  * Application/service status (calls Lab Engine `/dashboard`, `/services` health).
  * Challenge management (list, activate/deactivate, adjust points via Lab Engine).
  * Lab configuration (feature flags, rate limits, CORS origins — read-only values, no
    secrets).
  * Progress overview (per-learner, per-challenge).
  * Event & audit inspection (`lab_events`, Internal API audit log).
  * Seed-data management (re-seed, reset progress — destructive ops require confirmation,
    never delete production learner data without flag).
  * System diagnostics (DB connectivity, service health, version).
* Frontend: extend existing vanilla UI with new views; no secrets in browser.

---

## Phase 6 — Lab Engine & Learning Curriculum

Backend (`lab-engine/server.js`):
* Challenge definitions: `lab_challenges` (slug, name, description, category, difficulty,
  points, objective, target, recon_task, guidance, evidence_requirements,
  remediation, retesting).
* Progress persistence: `lab_learner_progress` (canonical, migrated per plan).
* Attempt history: `lab_events` with `challenge.attempted`, `challenge.completed`,
  `challenge.failed`, plus `lab_submissions` (evidence references).
* Evidence references: learners submit finding/evidence links; engine stores references,
  does **not** accept bare flags.
* Completion status + scoring rules (points by difficulty, partial credit, chain bonus).
* Learning progression: levels 0–5, unlock next module on completion.
* Instructor/admin visibility via Admin Console + Lab Engine `/dashboard`, `/progress`.

Curriculum modules (beginner → advanced):
1. HTTP & web fundamentals (recon, headers, cookies).
2. Authentication & authorization (login flaws, IDOR).
3. Web & API security (XSS, SQLi, mass assignment).
4. Session management (fixation, cookie attrs, JWT).
5. OAuth & identity boundaries (redirect validation, code theft).
6. SSRF & file handling (payments SSRF, storage ownership).
7. Business logic (coupon race, price manipulation).
8. Cross-application attack chains (IDOR → XSS → ATO; SSRF → metadata → creds → admin).
9. Vulnerability reporting (Research Workspace findings → draft report).
10. Remediation & retesting (apply fix, re-test, regression).

Each module: objective, background, target, recon task, guidance, evidence requirements,
vulnerability explanation, remediation guidance, retesting requirements.

Do not expose all vulnerability locations/solutions immediately. Engine evaluates learner
evidence, not flags.

---

## Phase 7 — Testing & Quality (local sandbox)

* Unit tests for each service (route + middleware tests where dependencies permit).
* Database migration validation (run `001`, `002` against a throwaway PG instance).
* Static analysis (eslint), linting, type-checking where applicable.
* Config validation (`docker compose config`).
* Secret scanning (grep for hardcoded passwords/tokens).
* Dependency vulnerability review (`npm audit`).

Do **not** claim Docker/full-stack integration tests passed locally if Docker is
unavailable.

---

## Phase 8 — Infrastructure & Resource Management (pre-InstaBox)

Inspect before InstaBox:
* `/`, `/data`, Docker Root Dir (`/var/lib/docker`), available RAM, image sizes, existing
  volumes, network config.

Constraints (do not change without approval):
* Do not relocate Docker storage (`/var/lib/docker` stays on root).
* Do not delete volumes, prune images, or modify system-level storage config.

Standards:
* Multi-stage Docker builds where a frontend build exists.
* Lightweight base images (`node:20-alpine`).
* Non-root containers where appropriate.
* Health checks on all services.
* Resource limits where appropriate.
* Persistent DB volumes (`pgdata`, `storage-data`).
* Restart policies (`unless-stopped`).
* Proper logging (stdout/stderr, JSON).
* Estimate image footprint before building the full ecosystem.

---

## Phase 9 — Documentation

* `README.md` — updated quick start, architecture, default credentials (dev-only).
* `CONTRIBUTING.md` — workflow, branches, PRs.
* `SECURITY.md` — vulnerability disclosure, supported versions.
* `docs/DEPLOYMENT.md` — general deployment.
* `docs/INSTABOX-SETUP.md` — InstaBox-specific steps.
* `docs/KALI-TESTING.md` — how to test from Kali.
* `docs/LEARNING-PATH.md` — learner curriculum.
* `docs/CHALLENGE-CATALOG.md` — challenge list + objectives.
* `docs/TROUBLESHOOTING.md` — common issues.
* Document local sandbox setup, InstaBox deployment, domain resolution (`/etc/hosts` or
  local DNS), lab network architecture, learner accounts, reset/recovery, DB backups,
  security boundaries, known intentional vulnerabilities.
* Default credentials labeled **development-only**, must be replaced before any
  non-isolated deployment.

---

## Phase 10 — GitHub Delivery

* Branch structure: `main` (stable), `development` (active).
* Work in sandbox `dev-work`; commit meaningful changes.
* Never commit secrets (`.env`, keys, tokens, DB data).
* Migrations version-controlled under `postgres/migrations/`.
* Add GitHub Actions CI: lint, unit tests, static checks.
* Review diff before merge.
* No force-push. No incomplete features into `main`.
* Push only after local source review + supported tests complete.
* Merge `dev-work` → `development` via PR (non-fast-forward merge commit preferred for
  traceability), then `development` → `main` for releases.

---

## Phase 11 — InstaBox Deployment

1. Connect to InstaBox (Debian 13, Docker 29.9.3, Compose 5.7.0).
2. Clone repo to `/data/labs/bugboundaries`; checkout `development`; pull latest approved
   commit.
3. Review environment variables; configure deployment secrets securely (not in repo).
4. Inspect Docker storage capacity; resolve storage decision with user (do not relocate
   `/var/lib/docker` without approval).
5. `docker compose config` validation.
6. Build images incrementally; check resource consumption (4 vCPU, 7.8 GiB, 20 GB /data).
7. Start services in dependency order (postgres → identity → apps → nginx).
8. Run DB migrations.
9. Verify service health (health checks + `/health` endpoints).
10. Run full integration tests (service-to-service, authN/authZ, workflows, Lab Engine,
    end-to-end, network isolation, restart/persistence).
11. Record deployed commit and test results.

Destination: `/data/labs/bugboundaries`.

Do not expose publicly without explicit authorization and additional network isolation.

---

## Phase 12 — Final Report

* Original baseline commit: `cd16416`.
* Implemented commit IDs.
* Changed files & major architectural changes.
* Security findings fixed (P0/P1).
* Intentional vulnerabilities preserved (Boundary B catalog).
* Database migrations.
* Test results by environment (local sandbox vs InstaBox).
* Docker image & disk usage.
* Running container status.
* Service health status.
* Known remaining issues.
* InstaBox deployment commit.
* Exact instructions to start / stop / reset / update.

---

## Non-negotiable rules (throughout)

1. Never modify the original repository directly.
2. Develop in the isolated sandbox.
3. No local Docker integration tests if Docker unavailable.
4. Never claim tests passed unless executed.
5. InstaBox is the final deployment & full integration environment.
6. Never push secrets to GitHub.
7. Never force-push.
8. Never delete user data or Docker volumes without approval.
9. Preserve intentional training vulnerabilities.
10. Secure the platform control plane.
11. Document every database migration.
12. Do not deploy publicly without approval.
13. Do not skip phases silently.
14. Report blockers instead of inventing results.
