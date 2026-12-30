# BugBoundaries Lab — Baseline Validation Report

**Baseline commit:** `f46f992` (`development` branch)  
**Validation date:** 2026-12-30  
**Environment:** Windows (PowerShell 5.1), Node.js `v24.19.0`, Python 3.13 (no PyYAML). **Docker / Docker Compose / Nginx / yamllint are NOT installed or available in this environment.**

> **Honesty notice:** Only static checks and syntax validation were executed locally. No runtime container startup, database connectivity, health endpoint probing, or full integration testing was performed because Docker is unavailable.

---

## 1. Summary Table

| Check | Status | Notes |
|---|---|---|
| Git status & worktree check | **PASS** | Clean working tree at `f46f992` on `development`; separate worktree `dev-work` at `0108d92`. |
| Tracked secrets / key files scan | **PASS** | No `.env`, `*.pem`, `*.key`, `*.crt`, `*.p12`, or `secrets/*` in git history. |
| JS syntax check (`node --check`) | **PASS** | All 16 `server.js` and `*.test.js` files parse without syntax errors. |
| Nginx brace balance & upstream names | **PASS** (static) | `nginx/nginx.conf` (2/2) and `nginx/conf.d/default.conf` (48/48) balanced; all 14 upstream host:port pairs match `docker-compose.yml` service names/ports. |
| Hardcoded dev credential scan | **FAIL** | `docker-compose.yml:11` hardcodes `POSTGRES_PASSWORD: bbadmin_secret_2024`; `start.bat:17` and `README.md:130` display it; `postgres/init.sql:435` has placeholder OAuth secret. |
| Environment variable cross-check | **FAIL** | `.env.example` defines `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PORT`, `NGINX_PORT`, `SESSION_COOKIE_SECURE` — none are passed through in `docker-compose.yml`. |
| Existing unit tests (`node --test`) | **FAIL** (blocked) | `node_modules` are not installed anywhere in the repo; both `oauth/redirect.test.js` and `payments/ssrf.test.js` fail with `MODULE_NOT_FOUND: Cannot find module 'express'`. |
| Lockfile / reproducibility check | **WARN** | Only 3 frontend lockfiles exist (`connectly/frontend`, `helpdesk/agent`, `helpdesk/frontend`); zero backend lockfiles. Frontend Dockerfiles run `rm -f package-lock.json && npm install`. |
| CI/CD workflow check | **FAIL** | `.github/workflows/` does not exist. |
| `docker compose config` | **NOT RUN** | `docker` binary unavailable (`CommandNotFoundException`). |
| Python YAML parse of `docker-compose.yml` | **NOT RUN** | `ModuleNotFoundError: No module named 'yaml'`. |
| `nginx -t` | **NOT RUN** | `nginx` binary unavailable. |
| Container builds & startup | **NOT RUN** | Docker unavailable. |
| Health endpoints & service-to-service | **NOT RUN** | Docker unavailable. |
| DB initialization & schema check | **NOT RUN** | PostgreSQL / Docker unavailable. |
| `npm audit` | **NOT RUN** | No `node_modules` or backend lockfiles installed. |

---

## 2. Exact Command Results

### 2.1 JavaScript Syntax Check (`node --check`)
All 16 files passed:
- `admin\server.js` — OK
- `connectly\api\server.js` — OK
- `eduspace\api\server.js` — OK
- `helpdesk\api\server.js` — OK
- `identity\server.js` — OK
- `internal-api\server.js` — OK
- `lab-engine\server.js` — OK
- `mail\server.js` — OK
- `oauth\redirect.test.js` — OK
- `oauth\server.js` — OK
- `payments\server.js` — OK
- `payments\ssrf.test.js` — OK
- `portal\server.js` — OK
- `research\server.js` — OK
- `shop\api\server.js` — OK
- `storage\server.js` — OK

### 2.2 Existing Unit Tests (`node --test`)
```
$ node --test oauth/redirect.test.js
Error: Cannot find module 'express'
Require stack:
- F:\Bugbounty\lab\bugboundaries-lab\oauth\server.js
- F:\Bugbounty\lab\bugboundaries-lab\oauth\redirect.test.js
✖ oauth\redirect.test.js (104.5592ms)

$ node --test payments/ssrf.test.js
Error: Cannot find module 'express'
Require stack:
- F:\Bugbounty\lab\bugboundaries-lab\payments\server.js
- F:\Bugbounty\lab\bugboundaries-lab\payments\ssrf.test.js
✖ payments\ssrf.test.js (80.5626ms)
```

### 2.3 Nginx Static Validation
```
nginx/nginx.conf: braces 2/2 balanced=True
nginx/conf.d/default.conf: braces 48/48 balanced=True
  upstreams: ['admin:3006', 'connectly-api:3020', 'eduspace-api:3021', 'helpdesk-api:3022',
              'identity:3001', 'internal-api:3014', 'lab-engine:3007', 'mail:3013',
              'oauth:3010', 'payments:3012', 'portal:3004', 'research:3005',
              'shop-api:3002', 'storage:3011']
  server_names: 20 entries
```

### 2.4 Environment Variable Cross-Check
- Referenced via `process.env.*` in code: `ALLOWED_WEBHOOK_HOSTS`, `CORS_ALLOWED_ORIGINS`, `DB_HOST`, `DB_NAME`, `DB_PASSWORD`, `DB_PORT`, `DB_USER`, `IDENTITY_SERVICE`, `IDENTITY_URL`, `INTERNAL_LAB_HOSTS`, `INTERNAL_SERVICE_TOKEN`, `NODE_ENV`, `PAYMENTS_SERVICE_URL`, `PORT`, `SESSION_COOKIE_SECURE`, `SESSION_SECRET`, `STORAGE_URL`, `UPLOAD_DIR`.
- Referenced via `${...}` in `docker-compose.yml`: `ALLOWED_WEBHOOK_HOSTS`, `CORS_ALLOWED_ORIGINS`, `INTERNAL_LAB_HOSTS`, `INTERNAL_SERVICE_TOKEN`, `POSTGRES_PASSWORD`, `SESSION_SECRET`.
- Missing pass-throughs from `.env.example` into `docker-compose.yml`: `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PORT`, `NGINX_PORT`, `SESSION_COOKIE_SECURE`.

### 2.5 Tool Availability
- `node`: `v24.19.0`
- `python` / `python3`: available (no `yaml` module)
- `wsl`: installed (not invoked)
- `docker`: unavailable
- `nginx`: unavailable
- `yamllint`: unavailable

---

## 3. Reproduction Instructions (On a Docker Host)

```bash
# 1. Copy environment template and set strong local secrets
cp .env.example .env

# 2. Validate compose configuration
docker compose config

# 3. Validate Nginx configuration
docker compose exec nginx nginx -t

# 4. Run unit tests (after installing dependencies)
cd oauth && npm install && node --test redirect.test.js
cd ../payments && npm install && node --test ssrf.test.js

# 5. Start services (non-destructive)
docker compose up --build -d

# 6. Check health endpoints
docker compose ps
```
