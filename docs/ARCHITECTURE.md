# BugBoundaries Lab — Architecture (v0.3 target)

> This document describes the current (v0.2) baseline and the target architecture
> for the security-hardened, curriculum-complete platform. It is a living document
> updated as each implementation phase lands.

## 1. Purpose

BugBoundaries Lab is a **local Internet simulation for bug bounty training**. It is
not a CTF. Learners investigate interconnected applications, discover vulnerabilities,
understand cross-application attack chains, document findings, and verify remediation.

The architecture enforces a strict separation between:

* **Platform control plane** — identity, Lab Engine, progress, Research Workspace,
  Admin Console, lab configuration, internal service communication, platform database
  access. These components MUST be secured.
* **Simulated vulnerable applications** — ShopSphere, Connectly, EduSpace, HelpDesk and
  other designated training targets. These intentionally contain vulnerabilities that are
  documented, reproducible, isolated, and tied to learning objectives.

## 2. Security Boundaries (Two-Boundary Model)

| Boundary | Responsibility | Security posture |
|----------|----------------|------------------|
| **A. Control plane** | Learner accounts, identity, Lab Engine, challenge progress, Research Workspace, Admin Console, lab config, internal service comms, platform DB access | **Hardened.** AuthN/AuthZ required, secrets via env, least privilege, no reflected CORS, no SSRF, security headers, rate limiting. |
| **B. Vulnerable targets** | ShopSphere, Connectly, EduSpace, HelpDesk, OAuth, Storage, Payments, Mail (designated training surfaces) | **Intentionally vulnerable.** Each flaw documented, isolated, reproducible, tied to a learning objective. Never "accidentally" secured. |

Control-plane components must never trust client-provided identities. Vulnerable targets may
expose themselves to the simulated Internet but must not be able to reach control-plane
databases or secrets except through explicit, audited, authenticated service calls.

## 3. Simulated Network Topology

Four Docker bridge networks separate traffic by trust level:

| Network | Members | Purpose |
|---------|---------|---------|
| `frontend` | nginx, all apps, shared infra | External-facing (simulated Internet) traffic via nginx |
| `backend` | all services | Inter-service communication between applications and shared infra |
| `internal` | nginx, internal-api | Restricted path to Internal API only |
| `database` | postgres, all DB-using services | PostgreSQL access only |

Nginx is the single ingress point (port 80) and routes `*.lab.local` to services.
Services communicate over Docker DNS by service name. Direct host access to PostgreSQL
(5432) is exposed in the baseline for local tooling but should be restricted in
hardened deployments.

### Simulated domains

| Domain | Service | Boundary |
|--------|---------|----------|
| portal.lab.local | Portal | Control plane |
| shop.lab.local / api.shop.lab.local / seller.shop.lab.local | ShopSphere API | Vulnerable target |
| social.lab.local / api.social.lab.local | Connectly API | Vulnerable target |
| edu.lab.local / api.edu.lab.local | EduSpace API | Vulnerable target |
| support.lab.local / api.support.lab.local / agent.support.lab.local | HelpDesk API | Vulnerable target |
| identity.lab.local | Identity Service | Control plane |
| oauth.lab.local | OAuth Service | Control plane + training surface |
| storage.lab.local | Storage Service | Control plane + training surface |
| payments.lab.local | Payments Service | Control plane + training surface |
| mail.lab.local | Mail Service | Control plane + training surface |
| internal.lab.local | Internal API | Control plane |
| research.lab.local | Research Workspace | Control plane |
| admin.lab.local | Admin Console | Control plane |
| lab-engine.lab.local | Lab Engine | Control plane |

## 4. Service Inventory

See `docs/SERVICE-MAP.md` for the per-service responsibility, routes, database schema,
dependencies, and network placement.

### Control plane services
1. **PostgreSQL 15** — platform database (`bugboundaries`).
2. **Identity Service** — centralized authN, sessions, user management (port 3001).
3. **OAuth Service** — OAuth 2.0 / OIDC authorization server (port 3010).
4. **Storage Service** — shared object storage (port 3011).
5. **Payments Service** — synthetic payment processing + webhooks (port 3012).
6. **Mail Service** — synthetic email service + mailbox (port 3013).
7. **Internal API** — internal company data/users/config/reports (port 3014).
8. **Lab Engine** — event collection, challenge evaluation, progress (port 3007).
9. **Research Workspace** — learner research notes & findings (port 3005).
10. **Admin Console** — instructor/administration interface (port 3006).
11. **Portal** — landing page (port 3004).
12. **Nginx Gateway** — single ingress, reverse proxy (port 80).

### Vulnerable-target services
13. **ShopSphere API** — e-commerce (products, cart, orders, coupons, reviews) (port 3002).
14. **Connectly API** — social media (posts, follows, messages) (port 3020).
15. **EduSpace API** — education (courses, enrollments, grades) (port 3021).
16. **HelpDesk API** — support tickets, KB, attachments (port 3022).

## 5. Data Model Overview

PostgreSQL 15, database `bugboundaries`. Schemas:

| Schema | Owner | Contents |
|--------|-------|----------|
| `public` | Control plane | `users`, `sessions`, `organizations`, `organization_members`, lab engine tables |
| `shop` | Vulnerable target | `products`, `orders`, `order_items`, `payments`, `cart_items`, `reviews`, `coupons` |
| `connectly` | Vulnerable target | `posts`, `comments`, `follows`, `notifications`, `messages` |
| `eduspace` | Vulnerable target | `courses`, `enrollments`, `assignments`, `submissions`, `grades` |
| `helpdesk` | Vulnerable target | `tickets`, `messages`, `attachments`, `kb_articles`, `agent_stats` |
| `oauth` | Control plane | `oauth_clients`, `oauth_codes`, `oauth_tokens` |
| `storage` | Control plane | `storage_objects` |
| `payments` | Control plane | `payment_records`, `webhook_subscriptions`, `webhook_deliveries` |
| `mail` | Control plane | `mail_messages` |

Lab engine tables (control plane): `lab_events`, `lab_challenges`, `lab_learners`,
`lab_learner_progress` (note: legacy `lab_progress` table also exists — see migration plan).

## 6. Authentication & Session Model

* Identity Service owns sessions (`express-session`, PostgreSQL-backed `sessions` table).
* All applications delegate authN to Identity via `/auth/me` (shared `connect.sid`-style cookie,
  forwarded through nginx).
* Session cookie: `httpOnly`, `sameSite=lax`, `secure=false` (baseline — to be hardened to
  `secure=true` + `__Host-` prefix behind TLS in Phase 3).
* OAuth Service maintains its own session for the authorization server and issues opaque
  access/refresh tokens stored in `oauth.oauth_tokens`.

## 7. Inter-Service Communication

* Applications → Identity: validate session / resolve current user (`GET /auth/me`).
* ShopSphere → Payments: create payment intent (`POST /payments`).
* HelpDesk → Storage: upload attachments (`POST /objects`).
* Applications → OAuth/OIDC: discovery, authorize, token, userinfo.
* Lab Engine ← Applications: event ingestion (`POST /events`).
* Admin Console → Lab Engine: dashboard, learners, events, challenges.
* Internal API → all services: `/api/service-status` probes `/health` on each service.

## 8. Build & Deployment

* Docker Compose, 16 services.
* Node.js 20 base images (`node:20-alpine` / `node:20-slim`).
* ShopSphere API uses a multi-stage Dockerfile (Vite frontend build → alpine runtime).
* Most services are single-stage `FROM node:20-alpine` with `npm install --production`.
* Nginx: `nginx:alpine`, mounts `nginx.conf` + `conf.d`.
* PostgreSQL: `postgres:15-alpine`, mounts `postgres/init.sql` as initdb script.
* Volumes: `pgdata` (PostgreSQL), `storage-data` (uploads).
* Networks: `frontend`, `backend`, `internal`, `database`.
* Health checks: PostgreSQL (`pg_isready`); other services rely on `depends_on` ordering
  (no app-level health checks in baseline).

## 9. Configuration & Secrets

* `docker-compose.yml` hardcodes `DB_PASSWORD`, `SESSION_SECRET` in plain text.
* `.env.example` documents `POSTGRES_*`, `SESSION_SECRET`, ports.
* No `.env` is committed (gitignored).
* Services fall back to hardcoded defaults when env vars are absent (a P0 finding).

## 10. Frontend

* ShopSphere, Connectly, EduSpace, HelpDesk customer/agent frontends: React + Vite, built
  at image build time and served by the API server via `express.static`.
* Portal, Research Workspace, Admin Console: vanilla HTML/CSS/JS static files served by a
  thin Express wrapper.

## 11. Known Gaps Requiring Architecture Changes

1. **No database migration system.** Schema is a single `init.sql` executed on container
   first-start. No versioned migrations, no rollback path.
2. **Research Workspace / Admin Console / Lab Engine are stubs/skeletons** with no
   persistence, auth, or real evaluation (Phases 4–6).
3. **No secrets management** — all secrets in compose/env.
4. **No rate limiting, CSRF, or security headers** anywhere (Phase 3).
5. **Control plane services (Internal API, OAuth, Storage, Payments, Mail, Lab Engine)
   lack authentication/authorization** (Phase 2).
6. **No CI/CD pipeline** (Phase 10).
