# BugBoundaries Lab — Architecture

BugBoundaries Lab is a local Internet simulation for bug bounty training. Learners progress from basic HTTP concepts to full cross-application attack chains in a realistic, multi-service environment.

---

## Core Dimensions

Four independent dimensions govern the system:

| Dimension | Controls | Independent of |
|---|---|---|
| **Version** | What the lab becomes | Phase, Level, Application |
| **Phase** | How you build it | Version, Level, Application |
| **Level** | How the learner progresses (0–5) | Version, Phase, Application |
| **Application** | Where vulnerabilities live | Version, Phase, Level |

A fifth component, **Lab Engine**, tracks and evaluates learner progress without coupling to any single application.

---

## Version Architecture

| Version | Goal | Main Result |
|---|---|---|
| **v0.1** | Foundation | Local Internet + core infrastructure |
| **v0.2** | First realistic world | 3–4 applications |
| **v0.3** | Security ecosystem | Auth, APIs, storage, OAuth, internal services |
| **v0.4** | Vulnerability world | Hidden vulnerability corpus |
| **v0.5** | Attack chains | Multi-step exploitation |
| **v0.6** | Researcher workflow | Recon → Finding → PoC → Report |
| **v0.7** | Instructor system | Hints, solutions, telemetry, debugging |
| **v0.8** | Remediation | Fix → retest → regression |
| **v0.9** | Full ecosystem | All major applications/infrastructure |
| **v1.0** | Production-quality lab | Complete Level 0–5 platform |

Each version contains multiple implementation phases.

---

## Phase Architecture

### Phase 0 — Architecture & Foundation

Build the core stack:

```
Docker
   ↓
DNS
   ↓
Nginx Gateway
   ↓
PostgreSQL
   ↓
Identity
   ↓
Lab Engine
```

Initial domains:

```
portal.lab.local
research.lab.local
admin.lab.local
identity.lab.local
```

**Deliverable:** A functioning local Internet.

### Phase 1 — First Application (ShopSphere)

Build ShopSphere completely:

```
shop.lab.local
api.shop.lab.local
seller.shop.lab.local
```

Features:

```
Authentication · Users · Organizations · Products
Search · Cart · Orders · Invoices · Payments
Coupons · Reviews · Support · Files
```

At this stage, don't worry about 116 vulnerabilities. First make the application **realistic**.

### Phase 2 — Multi-Application Internet

Add:

```
ShopSphere
Connectly
EduSpace
HelpDesk
```

The learner can now move between applications:

```
shop.lab.local → support.lab.local → identity.lab.local → social.lab.local
```

This is where BugBoundaries starts feeling like an actual ecosystem rather than a CTF.

### Phase 3 — Shared Infrastructure

Add:

```
identity.lab.local
oauth.lab.local
storage.lab.local
payments.lab.local
mail.lab.local
internal.lab.local
metadata.lab.local
admin.lab.local
```

Applications consume these services:

```
ShopSphere     → payments.lab.local
CloudForge     → storage.lab.local
WorkSuite      → oauth.lab.local
HelpDesk       → mail.lab.local
```

Vulnerabilities can now cross trust boundaries.

### Phase 4 — Vulnerability Embedding

Distribute the vulnerability corpus into applications. Vulnerabilities exist because of **implementation**, not because URLs say `xss`.

```
ShopSphere
 ├── Search
 │    ├── SQL injection
 │    └── Reflected XSS
 ├── Orders
 │    ├── IDOR
 │    ├── Business logic
 │    └── Race condition
 └── Reviews
      └── Stored XSS
```

Instead of:

```
/xss-001
/sqli-001
/idor-001
```

use:

```
/api/orders/{id}
/api/search
/api/customers/{id}
/api/files/{id}
/api/tickets/{id}
```

The learner must discover the vulnerability. The URL doesn't tell them.

### Phase 5 — Recon Ecosystem

The learner starts with `portal.lab.local` and discovers the full attack surface:

```
DNS discovery → Host discovery → HTTP enumeration
robots.txt / security.txt / sitemap.xml
JS inspection → API discovery → Source maps
Old API versions → Subdomain discovery
```

Eventually:

```
portal.lab.local
shop.lab.local
api.shop.lab.local
support.lab.local
api.support.lab.local
identity.lab.local
oauth.lab.local
...
```

This becomes the **real reconnaissance experience**.

### Phase 6 — Researcher Workspace

Build `research.lab.local` with sections:

```
Dashboard · Assets · Endpoints · Requests
Notebook · Hypotheses · Findings · Evidence
PoCs · Reports · Remediation · Retests
```

Workflow:

```
Recon → Asset → Endpoint → Observation
Hypothesis → Finding → Validation → Impact
Evidence → PoC → Report
```

### Phase 7 — Lab Engine

Hidden challenge system. Applications emit events, the engine determines what happened.

Application events:

```
request.received · object.read · object.updated
auth.login · authz.allow · authz.deny
file.upload · internal.request · oauth.callback
template.render
```

Architecture:

```
Applications → Telemetry → Event Collector → Lab Engine
Lab Engine → Challenge Evaluator → Progress
```

The application doesn't need to know "this is Challenge XSS-047." The engine determines challenge completion from behavior.

### Phase 8 — Attack Chains

Multi-step exploitation chains:

```
IDOR → Access another user's object → Stored XSS
→ Admin views object → Session/token exposure → Account takeover

SSRF → Metadata service → Credential/token
→ Cloud API → Privilege escalation

Open Redirect → OAuth → Authorization-code theft → Account takeover
```

This is where the lab becomes **advanced bug bounty training**.

### Phase 9 — Instructor Console

Build `admin.lab.local` with instructor views:

```
Challenges · Chains · Learner Progress
Request Inspector · AuthZ Decisions
Database Logs · Internal Service Logs
Hints · Root Cause · Expected Behavior
Secure Implementation
```

Learner sees: *"I discovered something interesting."*

Instructor sees: *"Challenge condition satisfied: BOLA → object ID changed from 1042 → 1041, authorization check failed."*

### Phase 10 — Remediation & Retest

Every vulnerability supports the full lifecycle:

```
Vulnerable → Finding → PoC → Report
→ Fix → Retest → Regression → Closed
```

Teaches the complete security lifecycle, not just exploitation.

---

## Level Architecture

Independent from versions and phases.

### Level 0 — NOOB

```
HTTP · Cookies · Sessions · Basic recon
Basic authentication · Basic XSS · Basic IDOR
```

Target: **ShopSphere**

### Level 1 — BEGINNER

```
XSS · SQLi · IDOR/BOLA · CSRF
Authentication · Authorization · API testing
```

Targets: **ShopSphere, Connectly, EduSpace**

### Level 2 — HUNTER

```
SSRF · XXE · SSTI · File upload
JWT · OAuth basics · NoSQLi
Business logic · Mass assignment
```

Targets: **HelpDesk, TravelGo, MediaBox, FleetFlow**

### Level 3 — ADVANCED

```
GraphQL · WebSockets · Race conditions
API versioning · JWT/OAuth weaknesses
Cloud/IAM · CI/CD · Complex authorization
```

Targets: **FinBank, CloudForge, DevForge, WorkSuite**

### Level 4 — EXPERT

Cross-application attacks:

```
Application → Identity → OAuth → Internal service → Cloud → Admin
```

The learner must understand **trust boundaries**.

### Level 5 — PRO

Full workflow, no hints:

```
LOCAL INTERNET → RECON → ATTACK SURFACE
→ HYPOTHESIS → EXPLOIT → CHAIN
→ IMPACT → REPORT → FIX → RETEST
```

No "Challenge #51" or "Click here." The learner operates as a real bug bounty researcher.

---

## Recommended Build Order

```
v0.1
 ├─ Phase 0 Foundation
 └─ Phase 1 ShopSphere

v0.2
 ├─ Phase 2 Multi-App
 └─ Phase 3 Shared Infrastructure

v0.3
 ├─ Phase 4 Vulnerabilities
 └─ Phase 5 Recon

v0.4
 ├─ Phase 6 Researcher
 └─ Phase 7 Lab Engine

v0.5
 └─ Phase 8 Attack Chains

v0.6
 └─ Phase 9 Instructor

v0.7
 └─ Phase 10 Remediation

v0.8
 └─ Scale to all applications

v0.9
 └─ Full Level 0–5 curriculum

v1.0
 └─ Complete BugBoundaries ecosystem
```

---

## System Overview

```
                    BUGBOUNDARIES LAB
                           │
              ┌────────────┴────────────┐
              │                         │
          LOCAL INTERNET            CONTROL PLANE
              │                         │
       ┌──────┴──────┐            ┌─────┴─────┐
       │             │            │           │
   Applications  Infrastructure Researcher  Instructor
       │             │            │           │
       └──────┬──────┘            └─────┬─────┘
              │                         │
              └──────────┬──────────────┘
                         ↓
                   TELEMETRY
                         ↓
                  LAB ENGINE
                  /    |     \
            Challenges Chains  Scoring
                         │
                         ↓
               Findings / PoCs / Reports
                         │
                         ↓
                 Remediation / Retest
```

---

## Design Principles

1. **Realism over CTF.** Applications are believable products, not vulnerability showcases.
2. **Vulnerabilities are hidden.** URLs don't reveal what's vulnerable. The learner must find it.
3. **Cross-boundary by default.** The multi-application architecture naturally creates trust boundaries for chaining.
4. **Engine-driven, not app-driven.** Applications emit events. The Lab Engine determines challenge completion.
5. **Full lifecycle.** Recon → Discovery → Exploitation → Reporting → Remediation → Retest.
6. **Four dimensions stay independent.** Version, Phase, Level, and Application are orthogonal concerns.
