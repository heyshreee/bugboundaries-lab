# BugBoundaries Lab

A local Internet simulation for bug bounty training. Learners progress from basic HTTP concepts to full cross-application attack chains in a realistic, multi-service environment.

## What This Is

BugBoundaries Lab is not a CTF. It's a **believable local Internet** with multiple applications, shared infrastructure, and hidden vulnerabilities — designed to teach real bug bounty methodology.

## Architecture

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the complete system design.

## Current Status — v0.1 Foundation

| Component | Status |
|---|---|
| Docker Compose | Done |
| Nginx gateway | Done |
| PostgreSQL schema | Done |
| Identity service | Done |
| ShopSphere API | Done |
| ShopSphere frontend | Done |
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
| Identity | http://identity.lab.local |
| Shop API | http://api.shop.lab.local |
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
E-commerce platform with:
- Products, categories, search
- Cart, checkout, orders
- Reviews, ratings
- Coupons, discounts
- Support tickets
- File uploads

### Portal (`portal.lab.local`)
Landing page linking to all services.

### Research Workspace (`research.lab.local`)
Stub — will track assets, endpoints, findings, PoCs.

### Admin Console (`admin.lab.local`)
Stub — instructor dashboard for monitoring progress.

### Lab Engine (`lab-engine.lab.local`)
Event collection and challenge evaluation skeleton.

## Database

PostgreSQL 15 on `localhost:5432`

```
Database: bugboundaries
User:     bbadmin
Password: bbadmin_secret_2024
```

Connect directly:

```bash
docker compose exec postgres psql -U bbadmin -d bugboundaries
```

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
