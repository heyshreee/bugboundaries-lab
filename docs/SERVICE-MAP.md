# BugBoundaries Lab — Service Map

Per-service inventory: responsibility, routes, database schema, dependencies, network
placement, and current maturity. This map is the reference for Phases 2–6.

## Legend

* **Boundary A** = Platform control plane (must be secured).
* **Boundary B** = Simulated vulnerable application (intentional, documented flaws).
* **Maturity**: `Stub` / `Skeleton` / `Functional` / `Hardening required`.

---

## 1. PostgreSQL

| Field | Value |
|-------|-------|
| Boundary | A (control plane) |
| Image | `postgres:15-alpine` |
| Port | 5432 (container), 5432 (host mapped) |
| Database | `bugboundaries` |
| User | `bbadmin` |
| Networks | `database` |
| Volumes | `pgdata` |
| Healthcheck | `pg_isready -U bbadmin -d bugboundaries` |
| Maturity | Functional |

### Schemas & tables (see `postgres/init.sql`)
* `public.users`, `public.sessions`, `public.organizations`, `public.organization_members`
* `shop.*`, `connectly.*`, `eduspace.*`, `helpdesk.*`
* `oauth.*`, `storage.*`, `payments.*`, `mail.*`
* `lab_events`, `lab_challenges`, `lab_learners`, `lab_learner_progress`, legacy `lab_progress`

---

## 2. Nginx Gateway

| Field | Value |
|-------|-------|
| Boundary | A (ingress / control plane) |
| Image | `nginx:alpine` |
| Port | 80 (host mapped) |
| Config | `nginx/nginx.conf` + `nginx/conf.d/default.conf` |
| Networks | `frontend`, `backend`, `internal` |
| Maturity | Functional |

### Routes (simulated domain → upstream)
* `portal.lab.local` → `portal:3004`
* `identity.lab.local` → `identity:3001`
* `shop.lab.local`, `seller.shop.lab.local` → `/api/`, `/auth/` → `shop-api:3002`; `/` → `shop-api:3002`
* `api.shop.lab.local` → `shop-api:3002`
* `social.lab.local`, `api.social.lab.local` → `connectly-api:3020`
* `edu.lab.local`, `api.edu.lab.local` → `eduspace-api:3021`
* `support.lab.local`, `api.support.lab.local` → `helpdesk-api:3022`
* `agent.support.lab.local` → `/api/` → `helpdesk-api:3022`; `/` → `/agent/` (agent frontend)
* `oauth.lab.local` → `oauth:3010`
* `storage.lab.local` → `storage:3011` (`client_max_body_size 50M`)
* `payments.lab.local` → `payments:3012`
* `mail.lab.local` → `mail:3013`
* `internal.lab.local` → `internal-api:3014`
* `research.lab.local` → `research:3005`
* `admin.lab.local` → `admin:3006`
* `lab-engine.lab.local`, `engine.lab.local` → `lab-engine:3007`
* default → `return 444`

### Notes
* All proxies forward `Host`, `X-Real-IP`, `X-Forwarded-For`, `X-Forwarded-Proto`.
* `resolver 127.0.0.11` for Docker DNS.
* No security headers, no rate limiting, no WAF in baseline.

---

## 3. Identity Service

| Field | Value |
|-------|-------|
| Boundary | A (control plane) |
| Dir | `identity/` |
| Port | 3001 |
| Networks | `frontend`, `backend`, `database` |
| Depends on | postgres (healthy) |
| Maturity | Functional |

### Routes
* `GET /health`
* `POST /auth/register` — register, creates session
* `POST /auth/login` — login, creates session
* `POST /auth/logout` — destroys session
* `GET /auth/me` (requireAuth) — current user
* `PUT /auth/profile` (requireAuth) — update profile
* `POST /auth/change-password` (requireAuth)
* `GET /auth/users` (requireAuth, admin) — list users

### Auth model
* `express-session` backed by PostgreSQL `sessions` table.
* Cookie `connect.sid`, `httpOnly`, `sameSite=lax`, `secure=false`, 24h maxAge.
* Passwords bcrypt (cost 10).

### Missing integration endpoints (P1)
* `GET /users/:id` — referenced by EduSpace (`/api/users/:id`) but **does not exist**.
* `GET /users/search?q=` — referenced by EduSpace search but **does not exist**.

---

## 4. ShopSphere API (Shop)

| Field | Value |
|-------|-------|
| Boundary | B (vulnerable target) |
| Dir | `shop/` (api + frontend) |
| Port | 3002 |
| Networks | `frontend`, `backend`, `database` |
| Depends on | postgres (healthy), identity (started) |
| Maturity | Functional |

### Routes
* `GET /api/products` (optionalAuth) — list, search, sort, paginate
* `GET /api/products/:slug`
* `POST /api/products` (requireAuth) — create (seller_id = session user)
* `GET /api/categories`
* `GET /api/cart`, `POST /api/cart`, `PUT /api/cart/:itemId`, `DELETE /api/cart/:itemId` (requireAuth)
* `GET /api/orders`, `GET /api/orders/:id` (requireAuth, owner check)
* `POST /api/orders` (requireAuth) — checkout, calls Payments, coupon applied
* `POST /api/orders/:id/pay` (requireAuth)
* `GET /api/orders/:id/payment` (requireAuth)
* `GET /api/products/:slug/reviews`, `POST /api/products/:slug/reviews` (requireAuth)
* `POST /api/coupons/validate` (requireAuth) — coupon validation
* `GET /api/tickets`, `POST /api/tickets`, `GET /api/tickets/:id`, `POST /api/tickets/:id/messages` (requireAuth)
* `GET /api/files` (requireAuth)
* Auth proxy: `/auth/register`, `/auth/login`, `/auth/logout`, `/auth/me`
* SPA catch-all serving `frontend/build`

### Schema
`shop.products`, `shop.orders`, `shop.order_items`, `shop.payments`, `shop.cart_items`,
`shop.reviews`, `shop.coupons`, `public.categories`.

### Notable (intentional training surface)
* Coupon `used_count` incremented non-atomically → race condition (P1).
* Order total computed server-side but coupon applied before payment; no re-validation.

---

## 5. Connectly API (Social)

| Field | Value |
|-------|-------|
| Boundary | B (vulnerable target) |
| Dir | `connectly/` (api + frontend) |
| Port | 3020 |
| Networks | `frontend`, `backend`, `database` |
| Maturity | Functional |

### Routes
* Auth proxy to Identity: `/auth/register`, `/auth/login`, `/auth/logout`, `/auth/me`
* `GET /api/posts` (authOptional), `POST /api/posts` (authRequired)
* `GET /api/posts/:id` (authOptional), `PUT /api/posts/:id` (authRequired, owner check)
* `DELETE /api/posts/:id` (authRequired, owner check)
* `GET /api/posts/:id/comments`, `POST /api/posts/:id/comments` (authRequired)
* `POST /api/users/:id/follow`, `DELETE /api/users/:id/follow` (authRequired)
* `GET /api/users/:id`, `GET /api/users/:id/posts` (authOptional)
* `GET /api/search` (authOptional)
* `POST /api/messages`, `GET /api/messages`, `GET /api/messages/:userId` (authRequired)
* `GET /api/notifications` (authRequired)
* SPA catch-all serving `frontend/build`

### Schema
`connectly.posts`, `connectly.comments`, `connectly.follows`, `connectly.notifications`,
`connectly.messages`.

---

## 6. EduSpace API (Education)

| Field | Value |
|-------|-------|
| Boundary | B (vulnerable target) |
| Dir | `eduspace/` (api + frontend) |
| Port | 3021 |
| Networks | `frontend`, `backend`, `database` |
| Maturity | Functional |

### Routes
* Auth proxy to Identity: `/auth/register`, `/auth/login`, `/auth/logout`, `/auth/me`
* `GET /api/courses`, `POST /api/courses` (requireAuth + teacher/admin)
* `GET /api/courses/:id`, `PUT /api/courses/:id` (owner check)
* `GET /api/courses/:id/enrollments` (requireAuth)
* `POST /api/courses/:id/enroll` (requireAuth + student)
* `GET /api/courses/:id/assignments`, `POST /api/courses/:id/assignments` (teacher/admin)
* `GET /api/assignments/:id`, `POST /api/assignments/:id/submit` (student)
* `GET /api/assignments/:id/submissions` (teacher/admin)
* `POST /api/submissions/:id/grade` (teacher/admin)
* `GET /api/grades` (requireAuth)
* `GET /api/users/:id` (proxy to Identity `/users/:id` — **missing endpoint**)
* `GET /api/search` (courses + Identity `/users/search` — **missing endpoint**)

### Schema
`eduspace.courses`, `eduspace.enrollments`, `eduspace.assignments`, `eduspace.submissions`,
`eduspace.grades`.

### Notable bug (P1)
* `GET /api/courses/:id` enrollment count query: `WHERE course_id = $1 AND status = $1`
  with params `[courseId, 'active']` — `$1` bound twice, so `status = courseId` (integer),
  never `'active'`. Enrollment count always 0; "course is full" check never triggers.

---

## 7. HelpDesk API (Support)

| Field | Value |
|-------|-------|
| Boundary | B (vulnerable target) |
| Dir | `helpdesk/` (api + frontend + agent) |
| Port | 3022 |
| Networks | `frontend`, `backend`, `database` |
| Depends on | postgres, identity, storage |
| Maturity | Functional |

### Routes
* Auth proxy to Identity
* `GET /api/tickets` (authOptional — customer sees own; agent sees all)
* `POST /api/tickets` (authRequired)
* `GET /api/tickets/:id` (authRequired, owner/agent check)
* `PUT /api/tickets/:id` (agentRequired)
* `GET /api/tickets/:id/messages`, `POST /api/tickets/:id/messages` (authRequired)
* `POST /api/attachments` (legacy multipart), `POST /api/tickets/:id/attachments`
* `GET /api/tickets/:id/attachments`, `GET /api/attachments/:id/download` (proxy to Storage)
* `GET /api/kb`, `GET /api/kb/:slug`, `POST /api/kb` (agentRequired)
* `GET /api/agents`, `GET /api/dashboard` (agentRequired)
* Agent frontend served at `/agent/*`

### Schema
`helpdesk.tickets`, `helpdesk.messages`, `helpdesk.attachments`, `helpdesk.kb_articles`,
`helpdesk.agent_stats`.

---

## 8. OAuth Service

| Field | Value |
|-------|-------|
| Boundary | A (control plane) + training surface |
| Dir | `oauth/` |
| Port | 3010 |
| Networks | `frontend`, `backend`, `database` |
| Depends on | postgres (healthy) |
| Maturity | Functional |

### Routes
* `GET /.well-known/openid-configuration` (OIDC discovery)
* `GET /clients`, `POST /clients` (requireAuth, admin)
* `GET /authorize`, `POST /authorize` (requireAuth on POST)
* `POST /token` (client_credentials + authorization_code)
* `GET /userinfo` (Bearer token)
* `GET /health`

### Schema
`oauth.oauth_clients`, `oauth.oauth_codes`, `oauth.oauth_tokens`.

### Critical flaw (P0 — Phase 2)
* `/authorize` never validates `redirect_uri` against the client's registered
  `redirect_uris` → open redirect / authorization-code theft.

---

## 9. Storage Service

| Field | Value |
|-------|-------|
| Boundary | A (control plane) + training surface |
| Dir | `storage/` |
| Port | 3011 |
| Networks | `backend`, `database` |
| Depends on | postgres (healthy) |
| Volume | `storage-data` → `/data/uploads` |
| Maturity | Functional |

### Routes
* `GET /health`
* `POST /objects` (upload, `multer`, 50MB limit) — stores `req.body.user_id || null`
* `GET /objects/:id` (metadata) — **no ownership check**
* `GET /download/:id` — **no ownership check**
* `GET /preview/:id` — **no ownership check**
* `DELETE /objects/:id` — **no ownership check**

### Schema
`storage.storage_objects`.

### Critical flaw (P0 — Phase 2)
* Client-provided `user_id` trusted; no ownership/authorization on any object operation.

---

## 10. Payments Service

| Field | Value |
|-------|-------|
| Boundary | A (control plane) + training surface |
| Dir | `payments/` |
| Port | 3012 |
| Networks | `backend`, `database` |
| Depends on | postgres (healthy) |
| Maturity | Functional |

### Routes
* `POST /payments`, `POST /payments/:id/authorize`, `POST /payments/:id/capture`,
  `POST /payments/:id/refund`, `GET /payments/:id`
* `POST /webhooks` — create subscription (any URL)
* `POST /webhooks/trigger` — **SSRF**: `fetch(webhook.url)` with no URL validation,
  follows redirects, no destination allowlist
* `GET /health`

### Schema
`payments.payment_records`, `payments.webhook_subscriptions`, `payments.webhook_deliveries`.

### Critical flaw (P0 — Phase 2)
* Unvalidated outbound fetch → SSRF to loopback/private/link-local/metadata.

---

## 11. Mail Service

| Field | Value |
|-------|-------|
| Boundary | A (control plane) |
| Dir | `mail/` |
| Port | 3013 |
| Networks | `backend`, `database` |
| Depends on | postgres (healthy) |
| Maturity | Functional |

### Routes
* `POST /send` — simulated send, stores to `mail.mail_messages`
* `GET /mailbox/:address` — **no authorization**, any address
* `GET /email/:id` — **no authorization**, any message
* `DELETE /email/:id` — **no authorization**, any message
* `GET /health`

### Schema
`mail.mail_messages`.

### Flaw (P1 — Phase 3)
* Mailbox authorization missing: anyone can read/delete any mailbox.

---

## 12. Internal API

| Field | Value |
|-------|-------|
| Boundary | A (control plane) |
| Dir | `internal-api/` |
| Port | 3014 |
| Networks | `internal`, `database` |
| Depends on | postgres (healthy) |
| Maturity | Functional |

### Routes
* `GET /health`
* `GET /api/users` — list all users, **no auth**
* `GET /api/users/:id` — **no auth**
* `GET /api/organizations` — **no auth**
* `GET /api/reports` — aggregate counts, **no auth**
* `GET /api/config` — exposes DB host/port/name/user + all internal service URLs, **no auth**
* `GET /api/service-status` — probes `/health` on all services, **no auth**
* `GET /api/audit-log` — reads `lab_events`, **no auth**

### Critical flaw (P0 — Phase 2)
* No authentication or authorization on any endpoint; exposes config, users, audit log.

---

## 13. Lab Engine

| Field | Value |
|-------|-------|
| Boundary | A (control plane) |
| Dir | `lab-engine/` |
| Port | 3007 |
| Networks | `backend`, `database` |
| Depends on | postgres (healthy) |
| Maturity | Skeleton |

### Routes
* `GET /health`, `GET /event-types`
* `POST /events`, `GET /events` — **no auth**, trusts client `user_id`
* `GET /challenges`
* `POST /learners`, `GET /learners`, `GET /learners/:id`, `GET /learners/:id/progress`
* `POST /learners/:id/events` — **no auth**, auto-tracks `challenge.*` progress
* `GET /dashboard`

### Schema
`lab_events`, `lab_challenges`, `lab_learners`, `lab_learner_progress`.

### Critical flaw (P0 — Phase 2)
* No authentication; client-provided `user_id` trusted → progress manipulation.

### Planned (Phase 6)
* Challenge definitions, progress persistence, attempt history, evidence references,
  scoring rules, learning progression, instructor visibility.

---

## 14. Research Workspace

| Field | Value |
|-------|-------|
| Boundary | A (control plane) |
| Dir | `research/` |
| Port | 3005 |
| Networks | `frontend` |
| Maturity | Stub |

### Current
* Vanilla HTML/CSS/JS, `localStorage`-only (`bb-research` key).
* Tabs: Assets, Endpoints, Findings, Notes.
* Export/Import JSON per tab and all.
* No server, no persistence, no auth, no ownership.

### Planned (Phase 4)
* Persistent DB storage, ownership/authorization, search/filtering, endpoint inventory,
  HTTP observations, vulnerability hypotheses, evidence references, finding drafts.

---

## 15. Admin Console

| Field | Value |
|-------|-------|
| Boundary | A (control plane) |
| Dir | `admin/` |
| Port | 3006 |
| Networks | `frontend` |
| Maturity | Stub |

### Current
* Vanilla HTML/CSS/JS dashboard calling `lab-engine.lab.local` (`/dashboard`, `/learners`,
  `/events`, `/challenges`, `/event-types`, `/services` health via `no-cors`).
* **No authentication** — anyone can view learner data and events.
* No learner management, lab config, seed management, diagnostics.

### Planned (Phase 5)
* Full admin interface with verified admin authorization; no secrets in browser.

---

## 16. Portal

| Field | Value |
|-------|-------|
| Boundary | A (control plane) |
| Dir | `portal/` |
| Port | 3004 |
| Networks | `frontend` |
| Maturity | Functional |

Static landing page linking to applications, shared infrastructure, and control plane.

---

## Dependency Summary (service → service)

| Service | Depends on |
|---------|------------|
| nginx | all app backends |
| identity | postgres |
| shop-api | postgres, identity |
| connectly-api | postgres (via pool default), identity |
| eduspace-api | postgres (hardcoded), identity |
| helpdesk-api | postgres, identity, storage |
| oauth | postgres |
| storage | postgres |
| payments | postgres |
| mail | postgres |
| internal-api | postgres |
| lab-engine | postgres |
| research | none |
| admin | none (calls lab-engine at runtime) |
| portal | none |
