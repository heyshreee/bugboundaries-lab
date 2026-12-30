# BugBoundaries Lab — Architecture Audit

**Audited commit:** `f46f992` (`development` branch)  
**Audit date:** 2026-12-30  
**Scope:** Actual repository source code, Docker Compose, Nginx gateway, PostgreSQL schema/migrations, frontends, scripts, and existing docs.  
**Method:** Evidence-driven inspection of live files. Where earlier docs (`README.md`, `docs/ARCHITECTURE.md`, `docs/SERVICE-MAP.md`, `docs/SECURITY-AUDIT.md`) disagree with the code at `f46f992`, this report records the **actual source behavior**.

---

## 1. Executive Summary

BugBoundaries Lab is a 16-container Docker Compose environment (1 PostgreSQL database, 1 Nginx reverse proxy, 14 Node.js 20 / Express services) simulating a local multi-application Internet (`*.lab.local`) for bug bounty training.

At commit `f46f992`, prior commits (`9cb4e69`, `92f72f9`, `154bc7e`, `70c5cb3`, `0108d92`) implemented partial P0/P1 hardening, a DB-backed Research Workspace, an Admin Console, and expanded Lab Engine tables. However, **source-level inspection reveals critical regressions, broken cross-service contracts, and remaining control-plane vulnerabilities**:

1. **Control-plane integrity gaps (P0):**
   - `lab-engine` lets any authenticated learner mark challenges `completed` and earn points via `POST /attempts` (`status: 'completed'`) or `POST /learners/:id/events` (`challenge.completed`).
   - `internal-api` defines `requireServiceAuth` but never mounts it on any route; it is also missing from the `backend`/`frontend` networks so it cannot reach `http://identity:3001/auth/me`, and `/api/config` + `/api/service-status` reference wrong container names and ports.
   - `payments` has no authentication/authorization, allows negative/excessive and race-condition refunds, and crashes in `POST /webhooks/trigger` when URL validation fails (`ReferenceError: deliveryId` before initialization).
   - `oauth` bypasses `client_secret` verification when omitted, stores newly created client secrets in plaintext while verifying with `bcrypt.compare`, and redeems auth codes non-atomically (replay race).
   - `storage` has a broken MIME regex (`/^\/.../`), leaves rejected files on disk, lacks path containment checks on download/preview/delete, interpolates unsanitized filenames into `Content-Disposition`, and serves active content (`text/html`, `image/svg+xml`) inline (Stored XSS).
   - `docker-compose.yml` hardcodes `POSTGRES_PASSWORD: bbadmin_secret_2024` on `postgres` while all other services read `${POSTGRES_PASSWORD}`, exposes port `5432` on all interfaces, omits `depends_on: postgres` on `research` and `admin`, omits `SESSION_COOKIE_SECURE` and `POSTGRES_*` env pass-throughs, and omits healthchecks/restart policies/non-root users/resource limits.
2. **Broken application & control-plane routes (P0/P1):**
   - Global `csrfProtection` was added to `identity`, `oauth`, `shop-api`, `connectly-api`, `eduspace-api`, and `helpdesk-api`, but **none of the React frontends or service auth proxies send `X-CSRF-Token`**. Every state-changing browser request and proxied login/register fails with `403`.
   - `research/server.js` registers `/api/research/:tab` before `/api/research/notes`, `/api/research/export`, and `/api/research/import`, so those routes always return `400 Unknown tab`.
   - `identity/server.js` registers `GET /users/:id` before `GET /users/search`, shadowing search.
   - `admin/server.js` has a broken SQL parameter list in `listEvents` and updates non-existent `updated_at` columns on `lab_learners`/`lab_challenges`.
   - `connectly/api/server.js` embeds literal JS `req.user IS NOT NULL` inside a SQL string in `GET /api/users/:id/posts`.
   - `helpdesk/api/server.js` updates `assigned_to` while `helpdesk.tickets` defines `agent_id`, and proxies attachment downloads to `storage` without forwarding cookies or handling agent access.
   - `shop/api/server.js` executes `BEGIN` / `SELECT ... FOR UPDATE` / `UPDATE` / `COMMIT` on `pool.query(...)` instead of a single checked-out client, breaking transaction atomicity.
   - `eduspace/api/server.js` schema uses `INTEGER` user IDs while `public.users.id` is `UUID`.
   - `portal/server.js` lacks `GET /health` even though `admin` probes `http://portal:3004/health`.
3. **Repository/DevSecOps gaps:**
   - No `.github/workflows/` CI/CD pipeline exists.
   - `Makefile` `clean` target runs `docker compose down -v` and `docker system prune -f` without confirmation.
   - All `Dockerfile`s run as `root`; frontend `Dockerfile`s delete `package-lock.json` before `npm install`.
   - Only 2 test files exist (`oauth/redirect.test.js`, `payments/ssrf.test.js`), and `node_modules` are not installed in the workspace.
   - `postgres/migrations/003_lab_engine_curriculum.sql` is not mounted in `docker-compose.yml` (schema drift mitigated only by `lab-engine`'s startup `initDB()`).

---

## 2. Actual Repository Discrepancies vs Existing Docs

| Claim in existing docs | Actual state at `f46f992` |
|---|---|
| `README.md`: Research Workspace = Stub, Admin Console = Stub, Lab Engine = Skeleton | `research` has a full PG-backed Express API + static UI (broken by route order). `admin` has an Express API + static UI (broken SQL in `listEvents`). `lab-engine` has 1,018 lines with modules/evidence/attempts (vulnerable to self-completion). |
| `docs/ARCHITECTURE.md`: Identity uses PostgreSQL-backed `sessions` table | `identity/server.js` uses default `express-session` in-memory `MemoryStore` — the `sessions` table in `init.sql` is unused. |
| `docs/SECURITY-AUDIT.md` P1-4: EduSpace `$1` bound twice in `GET /api/courses/:id` | Already fixed to `$1` and `$2` in `eduspace/api/server.js:305`. |
| `docs/SECURITY-AUDIT.md` P2-6: Committed build artifacts in `connectly/frontend/build`, `helpdesk/*/build` | Untracked/gitignored (`git ls-files` returns empty); only present locally. |
| `docs/SECURITY-AUDIT.md` P0-3 / P0-5: OAuth has no redirect URI check; Payments has no SSRF guard | Both now have guards (`redirectUriMatches`, `validateWebhookUrl`), though each has remaining flaws documented below. |
| `docs/SERVICE-MAP.md`: `internal-api` uses ports `3015`–`3019` | `docker-compose.yml` uses `portal:3004`, `research:3005`, `admin:3006`, `lab-engine:3007`, `shop-api:3002`, `connectly-api:3020`, `eduspace-api:3021`, `helpdesk-api:3022`. `internal-api/server.js` still carries the stale names/ports. |

---

## 3. Complete Service Inventory (16 Docker Compose Services)

| Service name | Purpose | Runtime | Internal / Exposed Port | Docker Image | Networks | Dependencies | Key Routes | Authentication | Authorization | Data Storage | Healthcheck | Tests | Security Role |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `postgres` | Shared relational DB (`bugboundaries`) | PostgreSQL 15 | `5432` / `5432:5432` (all interfaces) | `postgres:15-alpine` | `database` | None | TCP 5432 | Password (`bbadmin`, hardcoded in compose) | DB superuser shared by all services | Volume `pgdata`; init script `./postgres/init.sql` | Yes (`pg_isready`) | None | Platform infrastructure |
| `nginx` | Reverse proxy gateway for `*.lab.local` | Nginx | `80` / `80:80` | `nginx:alpine` | `frontend`, `backend`, `internal` | 14 app services (start only) | Routes 20 `server_name` entries; catch-all `444` | None (pass-through) | None | Read-only bind mounts `./nginx/` | No | None | Platform infrastructure |
| `identity` | Central auth, users, sessions | Node 20 / Express 4.18 | `3001` / none | Built `./identity` (`node:20-alpine`) | `frontend`, `backend`, `database` | `postgres` (healthy) | `GET /health`, `GET /csrf-token`, `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `PUT /auth/profile`, `POST /auth/change-password`, `GET /auth/users`, `GET /users/:id`, `GET /users/search` (shadowed!) | `express-session` (`MemoryStore`), bcrypt cost 10, CSRF | `requireAuth`; `role === 'admin'` on `/auth/users` | `public.users` (`sessions` unused) | No (app has `/health`) | None | Platform infrastructure |
| `shop-api` | E-commerce app + React SPA | Node 20 / Express 4.18 | `3002` / none | Built `./shop` (`api/Dockerfile`, multi-stage) | `frontend`, `backend`, `database` | `postgres` (healthy), `identity` (started) | `GET /health`, `GET /csrf-token`, `/api/products`, `/api/categories`, `/api/cart`, `/api/orders`, `/api/orders/:id/pay`, `/api/orders/:id/payment`, `/api/products/:slug/reviews`, `/api/coupons/validate`, `/api/tickets`, `/api/files`, SPA `*` | Cookie forwarded to `identity /auth/me`; own `shop.sid` MemoryStore for CSRF | Order ownership checked; `/api/tickets/:id` lacks owner check (IDOR); `POST /api/products` lacks seller role check | `public` tables (`products`, `orders`, `order_items`, `payments`, `cart_items`, `reviews`, `coupons`, `tickets`, `ticket_messages`, `files`) | No (app has `/health`) | None | Intentionally vulnerable target (Boundary B) |
| `connectly-api` | Social network + React SPA | Node 20 / Express 4.18 | `3020` / none | Built `./connectly` (`api/Dockerfile`, multi-stage) | `frontend`, `backend`, `database` | `postgres` (healthy), `identity` (started) | `GET /health`, `GET /csrf-token`, `/auth/*` proxy, `/api/posts`, `/api/posts/:id/comments`, `/api/users/:id/follow`, `/api/users/:id`, `/api/users/:id/posts` (SQL bug!), `/api/search`, `/api/messages`, `/api/notifications`, SPA `*` | Cookie forwarded to `identity /auth/me`; own `connectly.sid` for CSRF | Owner checks on post PUT/DELETE and private post read | `connectly.*` (auto-created in `initSchema()` too) | No (app has `/health`) | None | Intentionally vulnerable target (Boundary B) |
| `eduspace-api` | LMS platform + React SPA | Node 20 / Express 4.18 | `3021` / none | Built `./eduspace` (`api/Dockerfile`, multi-stage) | `frontend`, `backend`, `database` | `postgres` (healthy), `identity` (started) | `GET /health`, `GET /csrf-token`, `/auth/*` proxy, `/api/courses`, `/api/courses/:id/enrollments`, `/api/courses/:id/enroll`, `/api/courses/:id/assignments`, `/api/assignments/:id/submit`, `/api/submissions/:id/grade`, `/api/grades`, `/api/users/:id`, `/api/search`, SPA `*` | Local `express-session` (`userId`, `userRole`) | `requireRole('teacher','admin')` / `requireRole('student')`; missing owner check on grade & enrollments list | `eduspace.*` (uses `INTEGER` IDs vs `UUID`!) | No (app has `/health`) | None | Intentionally vulnerable target (Boundary B) |
| `helpdesk-api` | Support portal + agent SPA | Node 20 / Express 4.18 | `3022` / none | Built `./helpdesk` (`api/Dockerfile`, 3-stage) | `frontend`, `backend`, `database` | `postgres` (healthy), `identity`, `storage` | `GET /health`, `GET /csrf-token`, `/auth/*` proxy, `/api/tickets`, `/api/tickets/:id/messages`, `/api/attachments`, `/api/tickets/:id/attachments`, `/api/attachments/:id/download`, `/api/kb`, `/api/agents`, `/api/dashboard`, `/agent/*`, SPA `*` | Cookie forwarded to `identity /auth/me`; own `helpdesk.sid` for CSRF | `isAgent` (`admin`/`agent`/`support`) + customer owner checks | `helpdesk.*` + `storage` proxy | No (app has `/health`) | None | Intentionally vulnerable target (Boundary B) |
| `portal` | Static landing page | Node 20 / Express 4.18 | `3004` / none | Built `./portal` (`node:20-alpine`) | `frontend` | None | `GET /`, `/static/*` (**missing `/health`**) | None | None | Static files (`portal/static/index.html`) | No (no `/health`!) | None | Platform infrastructure |
| `research` | Persistent research workspace | Node 20 / Express 4.18 | `3005` / none | Built `./research` (`node:20-alpine`) | `frontend`, `database` | **None** (missing `postgres`!) | `GET /health`, `/api/research/:tab`, `/api/research/notes` (shadowed!), `/api/research/export` (shadowed!), `/api/research/import` (shadowed!), static UI | Cookie forwarded to `identity /auth/me` | `user_id` ownership check per row | `research.{notes,assets,endpoints,findings}` | No (app has `/health`) | None | Platform infrastructure |
| `admin` | Instructor/admin console | Node 20 / Express 4.18 | `3006` / none | Built `./admin` (`node:20-alpine`) | `frontend`, `database` | **None** (missing `postgres`!) | `GET /health`, `/api/admin/learners`, `/api/admin/challenges`, `/api/admin/events` (SQL bug!), `/api/admin/audit-log`, `/api/admin/services`, `/api/admin/config`, `/api/admin/diagnostics`, static UI | Cookie forwarded to `identity /auth/me` | `requireAdmin` (`role === 'admin'`) | Reads/writes `lab_*` tables directly | No (app has `/health`) | None | Platform infrastructure |
| `lab-engine` | Event collector & curriculum engine | Node 20 / Express 4.18 | `3007` / none | Built `./lab-engine` (`node:20-alpine`) | `backend`, `database` | `postgres` (healthy) | `GET /health`, `GET /event-types`, `POST/GET /events`, `GET /challenges`, `POST/GET /evidence`, `POST/GET /attempts`, `POST/GET /learners`, `/learners/:id/progress`, `POST /learners/:id/events`, `GET /dashboard` | Cookie forwarded to `identity /auth/me` (except `POST /learners` unauth!) | Admin on `GET /learners`, `GET /dashboard`; **missing admin on `GET /events`**; **allows self-completion** | `lab_events`, `lab_challenges`, `lab_learners`, `lab_learner_progress`, `lab_evidence`, `lab_attempts`, `lab_modules` | No (app has `/health`) | None | Platform infrastructure |
| `oauth` | OAuth 2.0 / OIDC server | Node 20 / Express 4.18 | `3010` / none | Built `./oauth` (`node:20-alpine`) | `frontend`, `backend`, `database` | `postgres` (healthy) | `GET /health`, `GET /csrf-token`, `GET /.well-known/openid-configuration`, `GET/POST /clients`, `GET/POST /authorize`, `POST /token`, `GET /userinfo` | Own `express-session` (disconnected from Identity); Bearer opaque token; CSRF (blocks `/token`!) | Admin on `/clients`; exact `redirect_uri` check; **client_secret skipped if omitted** | `oauth.{oauth_clients,oauth_codes,oauth_tokens}` | No (app has `/health`) | `oauth/redirect.test.js` (cannot run without deps) | Platform + training surface |
| `storage` | Shared object storage | Node 20 / Express 4.18 | `3011` / none | Built `./storage` (`node:20-alpine`) | `backend`, `database` | `postgres` (healthy) | `GET /health`, `POST /objects`, `GET /objects/:id`, `GET /download/:id`, `GET /preview/:id`, `DELETE /objects/:id` | Cookie forwarded to `identity /auth/me` | `WHERE id = $1 AND user_id = $2` | `storage.storage_objects` + volume `storage-data` (`/data/uploads`) | No (app has `/health`) | None | Platform + training surface |
| `payments` | Synthetic payments & webhooks | Node 20 / Express 4.18 | `3012` / none | Built `./payments` (`node:20-alpine`) | `backend`, `database` | `postgres` (healthy) | `GET /health`, `POST /payments`, `POST /payments/:id/authorize`, `POST /payments/:id/capture`, `POST /payments/:id/refund`, `GET /payments/:id`, `POST /webhooks`, `POST /webhooks/trigger` | **None** | **None** | `payments.{payment_records,webhook_subscriptions,webhook_deliveries}` | No (app has `/health`) | `payments/ssrf.test.js` (cannot run without deps) | Platform + training surface |
| `mail` | Synthetic email service | Node 20 / Express 4.18 | `3013` / none | Built `./mail` (`node:20-alpine`) | `backend`, `database` | `postgres` (healthy) | `GET /health`, `POST /send`, `GET /mailbox/:address`, `GET /email/:id`, `DELETE /email/:id` | Cookie forwarded to `identity /auth/me` | `ownsAddress` / `messageBelongsTo` (email or `admin`) | `mail.mail_messages` | No (app has `/health`) | None | Platform infrastructure |
| `internal-api` | Internal org/config/audit API | Node 20 / Express 4.18 | `3014` / none | Built `./internal-api` (`node:20-alpine`) | `internal`, `database` | `postgres` (healthy) | `GET /health`, `GET /api/users`, `GET /api/users/:id`, `GET /api/organizations`, `GET /api/reports`, `GET /api/config`, `GET /api/service-status`, `GET /api/audit-log` | Cookie to `identity:3001` (**unreachable!**); `requireServiceAuth` (**dead code!**) | `requireAdmin` on users/config/audit; `requireAuth` on orgs/reports/status | Reads `public.*` & `lab_events` | No (app has `/health`) | None | Platform infrastructure |

---

## 4. Architecture Diagrams

### 4.1 Current Infrastructure Architecture

```mermaid
flowchart TD
    R["Researcher Browser / CLI (*.lab.local)"] --> N["Nginx Gateway :80"]

    subgraph Apps["Training Applications (Boundary B)"]
        SHOP["shop-api :3002 (React SPA)"]
        CON["connectly-api :3020 (React SPA)"]
        EDU["eduspace-api :3021 (React SPA)"]
        HD["helpdesk-api :3022 (Customer + Agent SPA)"]
    end

    subgraph Infra["Shared Infrastructure"]
        ID["identity :3001"]
        OA["oauth :3010"]
        ST["storage :3011"]
        PAY["payments :3012"]
        MAIL["mail :3013"]
        INT["internal-api :3014"]
    end

    subgraph CP["Control Plane"]
        POR["portal :3004"]
        RES["research :3005"]
        ADM["admin :3006"]
        LE["lab-engine :3007"]
    end

    DB[("PostgreSQL 15 :5432\n(host-bound 0.0.0.0:5432)")]
    VOL[("storage-data\n/data/uploads")]

    N --> SHOP & CON & EDU & HD
    N --> ID & OA & ST & PAY & MAIL & INT
    N --> POR & RES & ADM & LE

    SHOP & CON & EDU & HD & ID & OA & ST & PAY & MAIL & INT & RES & ADM & LE --> DB
    ST --> VOL
```

### 4.2 Docker Network Topology

```mermaid
flowchart LR
    subgraph NET_FE["frontend (bridge)"]
        FE_N[nginx]
        FE_ID[identity]
        FE_SH[shop-api]
        FE_CO[connectly-api]
        FE_ED[eduspace-api]
        FE_HD[helpdesk-api]
        FE_OA[oauth]
        FE_PO[portal]
        FE_RE[research]
        FE_AD[admin]
    end

    subgraph NET_BE["backend (bridge)"]
        BE_N[nginx]
        BE_ID[identity]
        BE_SH[shop-api]
        BE_CO[connectly-api]
        BE_ED[eduspace-api]
        BE_HD[helpdesk-api]
        BE_OA[oauth]
        BE_ST[storage]
        BE_PA[payments]
        BE_MA[mail]
        BE_LE[lab-engine]
    end

    subgraph NET_INT["internal (bridge)"]
        IN_N[nginx]
        IN_API[internal-api]
    end

    subgraph NET_DB["database (bridge)"]
        DB_PG[(postgres)]
        DB_ALL["All 13 DB-backed services\n(excludes nginx, portal)"]
    end

    IN_API -. "BLOCKED: not on backend/frontend" .-> BE_ID
    FE_AD -. "NOTE: probes portal:3004/health (404)" .-> FE_PO
```

### 4.3 Application-to-Service Dependencies

```mermaid
flowchart LR
    SHOP[shop-api] --> ID[identity:3001]
    SHOP --> PAY[payments:3012]
    CON[connectly-api] --> ID
    EDU[eduspace-api] --> ID
    HD[helpdesk-api] --> ID
    HD --> ST[storage:3011]
    ST --> ID
    MAIL[mail] --> ID
    RES[research] --> ID
    ADM[admin] --> ID
    ADM --> ALL["All /health endpoints"]
    LE[lab-engine] --> ID
    INT[internal-api] -. "unreachable on internal net" .-> ID
    INT -. "wrong ports + unreachable" .-> ALL
    PAY -. "webhook POST (SSRF-guarded)" .-> ALLOWED["ALLOWED_WEBHOOK_HOSTS"]
```

### 4.4 Authentication & Authorization Flow

```mermaid
sequenceDiagram
    participant B as Browser
    participant N as Nginx
    participant A as App / Control Plane
    participant I as Identity (:3001)
    participant S as MemoryStore (in-process)

    B->>N: POST /auth/login (shop.lab.local/auth/login)
    N->>I: Proxy /auth/login (NOTE: CSRF blocks without X-CSRF-Token)
    I->>S: session.regenerate() + store req.session.user
    I-->>B: Set-Cookie: connect.sid=... (HttpOnly, SameSite=Lax)

    B->>N: GET /api/orders (Cookie: connect.sid=...)
    N->>A: Proxy request with Cookie
    A->>I: GET http://identity:3001/auth/me (forwards Cookie)
    I->>S: Lookup session
    I-->>A: 200 { user }
    A-->>B: Authorized response (or 401/403)
```

> **Note:** `oauth` and `eduspace-api` maintain their own disconnected `express-session` stores instead of delegating to `identity`'s cookie. Because `identity` uses `MemoryStore`, restarting `identity` invalidates all sessions, and `public.sessions` is completely unused.

### 4.5 Data Flow

```mermaid
flowchart TD
    B[Client] --> N[Nginx Gateway]
    N --> Svc[Express Service]
    Svc --> PG[("PostgreSQL (single db: bugboundaries, single role: bbadmin)")]

    subgraph Schemas["Schemas in bugboundaries"]
        PUB["public: users, sessions(unused), orgs, products, orders, payments, cart, reviews, coupons, tickets, files, lab_*"]
        SH["shop (unused by shop-api!)"]
        CO["connectly: posts, comments, follows, notifications, messages"]
        ED["eduspace: courses, enrollments, assignments, submissions, grades"]
        HD["helpdesk: tickets, messages, attachments, kb_articles, agent_stats"]
        OA["oauth: oauth_clients, oauth_codes, oauth_tokens"]
        ST["storage: storage_objects"]
        PA["payments: payment_records, webhook_subscriptions, webhook_deliveries"]
        MA["mail: mail_messages"]
        RE["research: notes, assets, endpoints, findings"]
    end

    PG --- Schemas
```

### 4.6 Challenge Event & Evaluation Flow (Current vs Target)

```mermaid
flowchart TD
    subgraph Current["Current (Vulnerable to Spoofing)"]
        L1[Learner] -->|POST /attempts status=completed| LE1[lab-engine]
        L1 -->|POST /learners/:id/events challenge.completed| LE1
        LE1 -->|Direct upsert + points| DB1[(lab_learner_progress)]
    end

    subgraph Target["Recommended (Server-Verified)"]
        L2[Learner] -->|Submit evidence ref| LE2[lab-engine]
        LE2 -->|status: pending_review| EV[(lab_evidence)]
        APP[Trusted Service / Evaluator] -->|Signed event / internal token| LE2
        ADM[Admin Review] -->|Approve/Reject evidence| LE2
        LE2 -->|Verified completion + points| DB2[(lab_learner_progress)]
    end
```

---

## 5. Security & Architectural Weaknesses (Prioritized)

### P0 — Critical Security / Data Integrity

| ID | Service | Finding | Impact |
|---|---|---|---|
| P0-1 | `lab-engine` | `POST /attempts` trusts client `status: 'completed'` and awards points; `POST /learners/:id/events` trusts `challenge.completed` | Any learner can trivially spoof full lab completion |
| P0-2 | `internal-api` | `requireServiceAuth` is never attached; `internal-api` is not on `backend`/`frontend` so it cannot reach `identity:3001`; `/api/config` & `/api/service-status` use wrong ports/names | Dead service auth, broken user auth, broken status checks |
| P0-3 | `oauth` | `POST /token` skips `client_secret` check if omitted; `POST /clients` stores plaintext secret while `/token` runs `bcrypt.compare`; non-atomic code redemption | Auth bypass, broken client creation, auth-code replay |
| P0-4 | `payments` | `deliveryId` used before declaration in `POST /webhooks/trigger` catch block; no refund amount bounds or atomic status check; no auth/ownership | Runtime crash, excessive/negative/duplicate refunds, unauthorized payment ops |
| P0-5 | `storage` | Broken MIME regex (`/^\/.../`), rejected files left on disk, no path containment check, unsanitized `Content-Disposition`, inline HTML/SVG preview | File upload bypass, path traversal defense gap, header injection, Stored XSS |
| P0-6 | `docker-compose.yml` | Hardcoded `POSTGRES_PASSWORD: bbadmin_secret_2024` on `postgres` (mismatch with `${POSTGRES_PASSWORD}` on all apps); `5432:5432` exposed on all interfaces | Secret mismatch breaks startup on custom `.env`; DB exposed to LAN |
| P0-7 | `shop`, `research`, `identity`, `admin`, `connectly`, `helpdesk` | Broken routes/SQL: `research` `:tab` shadows `notes`/`export`/`import`; `identity` `:id` shadows `search`; `admin` `listEvents` bad SQL params + missing `updated_at`; `connectly` literal `req.user` in SQL; `helpdesk` `assigned_to` vs `agent_id`; `shop` pooled `BEGIN`/`COMMIT` | Core platform features crash or 400/404 at runtime |

### P1 — High-Impact Security & Reliability

| ID | Service | Finding |
|---|---|---|
| P1-1 | All React apps + auth proxies | Global CSRF middleware blocks all POST/PUT/PATCH/DELETE because frontends and service proxies never send `X-CSRF-Token` |
| P1-2 | `lab-engine` | `GET /events` lacks `requireAdmin`; `POST /learners` lacks authentication |
| P1-3 | `research/static/app.js` | Markdown renderer allows `javascript:` URIs and attribute injection via unescaped `$2` |
| P1-4 | All services | `cors` fails open when `CORS_ALLOWED_ORIGINS` is empty; `rateLimitWindows` Map is shared across global/route limiters and unbounded (memory leak) |
| P1-5 | `identity` | Uses in-memory `MemoryStore` (sessions lost on restart); `/auth/register` does not regenerate session ID; `GET /users/:id` returns `email`/`role` to any logged-in user |
| P1-6 | `admin` | Leaks raw `err.message` in `/api/admin/diagnostics` & `/api/admin/services` and exposes PG `version()` |
| P1-7 | `portal` | Missing `GET /health` endpoint |
| P1-8 | `shop-api` | `POST /api/cart` accepts negative quantities; order total not clamped `>= 0`; inventory update not atomic |
| P1-9 | `docker-compose.yml` | `research` and `admin` missing `depends_on: postgres (healthy)`; `SESSION_COOKIE_SECURE` and `POSTGRES_*` not passed through; no `healthcheck`s, `restart` policies, or resource limits |
| P1-10 | `Makefile` | `clean` runs `docker compose down -v` and `docker system prune -f` without confirmation |

### P2 — Missing Components & Maintainability

- No CI/CD pipeline (`.github/workflows/` absent).
- `postgres/migrations/003_lab_engine_curriculum.sql` not mounted in `docker-compose.yml`; no migration runner; `eduspace` schema uses `INTEGER` user IDs vs `UUID`.
- `connectly`, `eduspace`, `helpdesk`, `shop` Dockerfiles run `rm -f package-lock.json && npm install` instead of `npm ci` with committed lockfiles.
- Only 2 backend unit test files; zero integration/E2E/security regression tests.
- All containers run as `root`; no `read_only` rootfs or `cap_drop`.
- Single shared DB role (`bbadmin`) across all apps and control plane (no schema-level least privilege).
- `oauth` lacks PKCE, `/login` page, token revocation, `client_secret_basic`, and `refresh_token` grant.
- `helpdesk-api` attachment download proxies to `storage` without auth cookie / agent access path.

### P3 — Enhancements & Documentation

- Update `README.md`, `docs/SECURITY-AUDIT.md`, `docs/SERVICE-MAP.md` to match current reality.
- Add Linux/Windows troubleshooting, backup/restore, reset procedures, and explicit Boundary A vs Boundary B challenge catalog.
- Pin Docker base image versions/digests and add resource limits once verified on a Docker host.
- Consider explicit `LAB_SECURITY_MODE=secure|challenge` toggle for services that double as control plane and training surface (`oauth`, `storage`, `payments`).

---

## 6. Recommended Architecture & Migration Risks

### Recommended Changes (Incremental, No Big-Bang Restructure)
1. Keep the existing directory layout and service names to preserve compatibility.
2. Separate **Boundary A (Control Plane)** strictly from **Boundary B (Vulnerable Targets)**:
   - Control plane (`identity`, `lab-engine`, `research`, `admin`, `internal-api`, `portal`, `mail`, `postgres`, `nginx`) enforces fail-closed CORS, strict auth/admin authZ, trusted server-side challenge evaluation, CSRF where cookie-authenticated, and no secret/stack leaks.
   - Dual-role infra (`oauth`, `storage`, `payments`) runs secure defaults (`LAB_SECURITY_MODE=secure`) with documented intentional challenge modes where needed.
   - Vulnerable apps (`shop-api`, `connectly-api`, `eduspace-api`, `helpdesk-api`) preserve their intentional training flaws (e.g., ShopSphere `/api/tickets/:id` IDOR) while fixing accidental crashes and pool transaction bugs.
3. Introduce a migration runner under `postgres/migrations/` and split DB roles per schema in a later dedicated phase.

### Migration Risks
- Changing `eduspace` user ID columns from `INTEGER` to `UUID` requires migrating existing seed/enrollment data and updating `eduspace` queries — requires explicit approval before altering schemas.
- Switching `express-session` to PostgreSQL (`connect-pg-simple`) adds a dependency and changes session storage behavior; requires `npm install` + Docker rebuild + testing.
- Adding authentication to `payments` requires updating `shop-api` to pass a service token or user auth header simultaneously.
- Removing CSRF or fixing frontend CSRF requires rebuilding all 4 Vite SPAs (and checking `shop`/`connectly`/`eduspace`/`helpdesk` flows end-to-end on a Docker host).
