# BugBoundaries Lab

A local Internet simulation for bug bounty training. Learners progress from basic HTTP concepts to full cross-application attack chains in a realistic, multi-service environment.

## What This Is

BugBoundaries Lab is not a CTF. It's a **believable local Internet** with multiple applications, shared infrastructure, and hidden vulnerabilities — designed to teach real bug bounty methodology.

## Architecture

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the complete system design.

## Current Status — v0.2 Multi-Application Ecosystem

| Component | Status |
|---|---|
| Docker Compose (16 containers) | Done |
| Nginx gateway (4 networks) | Done |
| PostgreSQL schema | Done |
| Identity service | Done |
| ShopSphere | Done |
| Connectly (social) | Done |
| EduSpace (education) | Done |
| HelpDesk (support) | Done |
| OAuth provider | Done |
| Object storage | Done |
| Payments | Done |
| Mail service | Done |
| Internal API | Done |
| Portal | Done |
| Research workspace | Stub |
| Admin console | Stub |
| Lab Engine | Skeleton |

## Quick Start

### 1. Setup DNS (Windows, run as Admin)

```bat
setup-dns.bat
```

This adds `*.lab.local` entries to your hosts file.

### 2. Start services

```bat
start.bat
```

Or with Docker Compose directly:

```bash
docker compose up --build -d
```

### 3. Access the lab

| Service | URL |
|---|---|
| Portal | http://portal.lab.local |
| ShopSphere | http://shop.lab.local |
| Connectly | http://social.lab.local |
| EduSpace | http://edu.lab.local |
| HelpDesk | http://support.lab.local |
| Agent Dashboard | http://agent.support.lab.local |
| Identity | http://identity.lab.local |
| OAuth | http://oauth.lab.local |
| Storage | http://storage.lab.local |
| Payments | http://payments.lab.local |
| Mail | http://mail.lab.local |
| Internal API | http://internal.lab.local |
| Research | http://research.lab.local |
| Admin | http://admin.lab.local |
| Lab Engine | http://lab-engine.lab.local |

### 4. Test accounts

| Email | Username | Password | Role |
|---|---|---|---|
| admin@lab.local | admin | admin123 | admin |
| user@lab.local | testuser | user123 | user |
| seller@lab.local | seller | seller123 | seller |

### 5. Stop services

```bat
stop.bat
```

## Services

### Identity Service (`identity.lab.local`)
Centralized authentication, user management, sessions. All apps consume this.

### ShopSphere (`shop.lab.local`)
E-commerce platform with products, cart, checkout, orders, reviews, coupons, and support tickets.

### Connectly (`social.lab.local`)
Social media platform with posts, comments, follows, notifications, and direct messages.

### EduSpace (`edu.lab.local`)
Learning platform with courses, enrollments, assignments, submissions, and grades.

### HelpDesk (`support.lab.local`)
Support ticketing system with customer dashboard, knowledge base, and agent dashboard.

### Shared Infrastructure

- **OAuth** (`oauth.lab.local`) — OAuth 2.0 / OIDC authorization server
- **Storage** (`storage.lab.local`) — Shared object storage
- **Payments** (`payments.lab.local`) — Synthetic payment processing
- **Mail** (`mail.lab.local`) — Synthetic email service
- **Internal API** (`internal.lab.local`) — Internal company data (users, orgs, config, reports)

### Control Plane

- **Portal** (`portal.lab.local`) — Landing page
- **Research Workspace** (`research.lab.local`) — Stub
- **Admin Console** (`admin.lab.local`) — Stub
- **Lab Engine** (`lab-engine.lab.local`) — Event collection skeleton

## Database

PostgreSQL 15 on `localhost:5432`

```
Database: bugboundaries
User:     bbadmin
Password: bbadmin_secret_2024
```

Schemas: `public` (users/organizations), `shop`, `connectly`, `eduspace`, `helpdesk`, `oauth`, `storage`, `payments`, `mail`

Connect directly:

```bash
docker compose exec postgres psql -U bbadmin -d bugboundaries
```

## Docker Networks

| Network | Purpose |
|---|---|
| `frontend` | Nginx, apps, shared infra |
| `backend` | Inter-service communication |
| `internal` | Internal API only |
| `database` | PostgreSQL access |

## Development

```bash
# View logs
docker compose logs -f

# Restart a single service
docker compose restart identity

# Rebuild after changes
docker compose up --build identity

# Access a container shell
docker compose exec identity sh
```

## Tech Stack

- **Backend:** Node.js 20 + Express
- **Database:** PostgreSQL 15
- **Proxy:** Nginx
- **Frontend:** Vanilla HTML/CSS/JS
- **Orchestration:** Docker Compose

## License

TBD
