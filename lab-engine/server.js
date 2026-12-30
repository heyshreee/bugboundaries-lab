const express = require('express');
const crypto = require('crypto');
const { Pool } = require('pg');

const app = express();
const PORT = process.env.PORT || 3007;
const INTERNAL_SERVICE_TOKEN = process.env.INTERNAL_SERVICE_TOKEN || '';

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'bugboundaries',
  user: process.env.DB_USER || 'bbadmin',
  password: process.env.DB_PASSWORD,
});

// ---------------------------------------------------------------------------
// Event Types
// ---------------------------------------------------------------------------
const EVENT_TYPES = Object.freeze([
  // Auth
  'auth.login',
  'auth.logout',
  'auth.register',
  'auth.failed',
  // Shop
  'shop.product_view',
  'shop.cart_add',
  'shop.order_create',
  'shop.payment',
  'shop.review',
  // Connectly
  'connectly.post_create',
  'connectly.comment_create',
  'connectly.follow',
  'connectly.message',
  // Eduspace
  'eduspace.course_enroll',
  'eduspace.assignment_submit',
  'eduspace.grade_received',
  // Helpdesk
  'helpdesk.ticket_create',
  'helpdesk.ticket_reply',
  'helpdesk.ticket_resolve',
  // Recon
  'recon.endpoint_discovered',
  'recon.vuln_found',
  'recon.subdomain_found',
  // Challenge
  'challenge.started',
  'challenge.completed',
  'challenge.failed',
]);

const EVENT_TYPES_SET = new Set(EVENT_TYPES);

// ---------------------------------------------------------------------------
// Seed data
// ---------------------------------------------------------------------------
const CHALLENGES = [
  {
    name: 'Find all subdomains',
    slug: 'find-all-subdomains',
    description: 'Enumerate every subdomain for the target domain using passive and active techniques.',
    category: 'Recon',
    difficulty: 1,
    points: 50,
    level: 0,
    module_slug: 'recon-fundamentals',
    objective: 'Build a complete inventory of hosts under *.lab.local.',
    target: 'portal.lab.local / *.lab.local',
    evidence_requirements: 'List of discovered subdomains with method (DNS enumeration, certificate transparency, etc.).',
    remediation_guidance: 'Remove unused DNS records; avoid exposing internal hostnames publicly.',
    retesting_requirements: 'Re-run enumeration and confirm no new sensitive subdomains are exposed.',
  },
  {
    name: 'Discover hidden API endpoints',
    slug: 'discover-hidden-api-endpoints',
    description: 'Use JS analysis, fuzzing, and wordlists to uncover undocumented API routes.',
    category: 'Recon',
    difficulty: 2,
    points: 100,
    level: 0,
    module_slug: 'recon-fundamentals',
    objective: 'Locate undocumented API routes on a target application.',
    target: 'shop.lab.local / api endpoints',
    evidence_requirements: 'Request/response pairs for each discovered endpoint and the discovery technique used.',
    remediation_guidance: 'Remove or secure unused endpoints; do not rely on obscurity.',
    retesting_requirements: 'Re-fuzz and confirm previously discovered routes are removed or protected.',
  },
  {
    name: 'Map the full attack surface',
    slug: 'map-the-full-attack-surface',
    description: 'Combine subdomain, port, and service enumeration into a complete asset map.',
    category: 'Recon',
    difficulty: 2,
    points: 150,
    level: 0,
    module_slug: 'recon-fundamentals',
    objective: 'Produce a complete asset map of the lab environment.',
    target: 'All *.lab.local services',
    evidence_requirements: 'Asset map: host, service, port, technology for each discovered asset.',
    remediation_guidance: 'Maintain an accurate asset inventory; decommission unused services.',
    retesting_requirements: 'Re-run enumeration and diff against the previous asset map.',
  },
  {
    name: 'Find a reflected XSS',
    slug: 'find-a-reflected-xss',
    description: 'Locate a reflected cross-site scripting vulnerability and craft a working payload.',
    category: 'Web',
    difficulty: 2,
    points: 150,
    level: 1,
    module_slug: 'web-api-security',
    objective: 'Demonstrate reflected XSS by executing JavaScript in the victim context.',
    target: 'ShopSphere search',
    evidence_requirements: 'The vulnerable request and a screenshot/log showing script execution.',
    remediation_guidance: 'Contextually encode output; apply a Content-Security-Policy.',
    retesting_requirements: 'Resubmit the payload and confirm it is encoded, not executed.',
  },
  {
    name: 'Exploit SQL injection',
    slug: 'exploit-sql-injection',
    description: 'Identify and exploit a SQL injection to extract sensitive data from the database.',
    category: 'Web',
    difficulty: 3,
    points: 250,
    level: 1,
    module_slug: 'web-api-security',
    objective: 'Extract data the current user should not access via SQL injection.',
    target: 'ShopSphere product search',
    evidence_requirements: 'The injection payload and the extracted data rows.',
    remediation_guidance: 'Use parameterized queries; never concatenate user input into SQL.',
    retesting_requirements: 'Re-run the injection and confirm it is neutralized.',
  },
  {
    name: 'Bypass authentication',
    slug: 'bypass-authentication',
    description: 'Bypass an authentication mechanism to access a protected resource.',
    category: 'Web',
    difficulty: 3,
    points: 300,
    level: 1,
    module_slug: 'web-api-security',
    objective: 'Access a protected resource without valid credentials.',
    target: 'Protected shop/order endpoint',
    evidence_requirements: 'Request showing access to a protected resource without authentication.',
    remediation_guidance: 'Enforce authentication middleware on every protected route.',
    retesting_requirements: 'Confirm the protected resource returns 401 without a valid session.',
  },
  {
    name: 'IDOR via API endpoints',
    slug: 'idor-via-api-endpoints',
    description: 'Perform an Insecure Direct Object Reference to access another user\'s data through API parameter tampering.',
    category: 'API',
    difficulty: 3,
    points: 300,
    level: 2,
    module_slug: 'session-identity',
    objective: 'Read another user\'s data by tampering with an object identifier.',
    target: 'ShopSphere /api/orders/:id',
    evidence_requirements: 'Two requests (own object vs. another user\'s object) and the differing responses.',
    remediation_guidance: 'Enforce object-level authorization; verify the acting user owns the object.',
    retesting_requirements: 'Confirm the tampered identifier is rejected (403/404).',
  },
  {
    name: 'GraphQL introspection leak',
    slug: 'graphql-introspection-leak',
    description: 'Leverage GraphQL introspection to discover hidden queries and extract sensitive data.',
    category: 'API',
    difficulty: 3,
    points: 250,
    level: 2,
    module_slug: 'web-api-security',
    objective: 'Use GraphQL introspection to discover hidden fields/queries.',
    target: 'GraphQL endpoint',
    evidence_requirements: 'Introspection query result exposing hidden fields.',
    remediation_guidance: 'Disable introspection in production or restrict it to authenticated admins.',
    retesting_requirements: 'Confirm introspection returns an error or limited schema.',
  },
  {
    name: 'JWT signature bypass',
    slug: 'jwt-signature-bypass',
    description: 'Forge or manipulate a JSON Web Token to escalate privileges or impersonate another user.',
    category: 'API',
    difficulty: 4,
    points: 400,
    level: 2,
    module_slug: 'session-identity',
    objective: 'Forge a JWT to impersonate another identity or escalate privileges.',
    target: 'OAuth / JWT-protected endpoint',
    evidence_requirements: 'The forged token and the protected resource accessed with it.',
    remediation_guidance: 'Verify signatures strictly; reject alg:none; use RS256 with key rotation.',
    retesting_requirements: 'Confirm forged/modified tokens are rejected (401).',
  },
  {
    name: 'SSRF to cloud metadata',
    slug: 'ssrf-to-cloud-metadata',
    description: 'Chain a Server-Side Request Forgery to reach cloud instance metadata and extract credentials.',
    category: 'Chain',
    difficulty: 4,
    points: 500,
    level: 3,
    module_slug: 'ssrf-file-business',
    objective: 'Use SSRF to reach an internal-only destination and retrieve data.',
    target: 'Payments webhook trigger',
    evidence_requirements: 'The SSRF request and the internal response retrieved.',
    remediation_guidance: 'Allowlist outbound destinations; block loopback/private/link-local; disable redirects.',
    retesting_requirements: 'Confirm requests to blocked destinations are rejected.',
  },
  {
    name: 'OAuth token theft → ATO',
    slug: 'oauth-token-theft-ato',
    description: 'Exploit a flaw in an OAuth flow to steal a token and achieve full account takeover.',
    category: 'Chain',
    difficulty: 5,
    points: 600,
    level: 4,
    module_slug: 'cross-app-chains',
    objective: 'Steal an OAuth authorization code/token and use it to take over an account.',
    target: 'OAuth authorize endpoint',
    evidence_requirements: 'The stolen code/token and the account accessed with it.',
    remediation_guidance: 'Validate redirect_uri exactly; bind codes to client+user; short expiry; one-time use.',
    retesting_requirements: 'Confirm an unregistered redirect_uri is rejected.',
  },
  {
    name: 'Multi-app privilege escalation',
    slug: 'multi-app-privilege-escalation',
    description: 'Chain vulnerabilities across multiple microservices to escalate from low-privilege to admin.',
    category: 'Chain',
    difficulty: 5,
    points: 750,
    level: 4,
    module_slug: 'cross-app-chains',
    objective: 'Chain flaws across applications to reach admin-level access.',
    target: 'ShopSphere → Internal API → Admin',
    evidence_requirements: 'Documented chain: each hop, the vulnerability exploited, and final admin access.',
    remediation_guidance: 'Harden each trust boundary; least-privilege service-to-service auth; no client-trusted identities.',
    retesting_requirements: 'Re-run the chain and confirm at least one hop is blocked.',
  },
];

// ---------------------------------------------------------------------------
// Database initialisation
// ---------------------------------------------------------------------------
async function initDB() {
  const client = await pool.connect();
  try {
    await client.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"');

    await client.query(`
      CREATE TABLE IF NOT EXISTS lab_events (
        id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        event_type    TEXT NOT NULL,
        source_service TEXT,
        user_id       TEXT,
        payload       JSONB,
        created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS lab_challenges (
        id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        name        TEXT NOT NULL,
        slug        TEXT NOT NULL UNIQUE,
        description TEXT,
        category    TEXT NOT NULL,
        difficulty  INT NOT NULL CHECK (difficulty BETWEEN 1 AND 5),
        points      INT NOT NULL DEFAULT 0,
        is_active   BOOLEAN NOT NULL DEFAULT true,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    // Additive migrations for tables that pre-date this version
    await client.query(`ALTER TABLE lab_challenges ADD COLUMN IF NOT EXISTS points INT NOT NULL DEFAULT 0`);
    await client.query(`ALTER TABLE lab_challenges ALTER COLUMN id SET DEFAULT uuid_generate_v4()`);
    await client.query(`ALTER TABLE lab_challenges ADD COLUMN IF NOT EXISTS objective TEXT`);
    await client.query(`ALTER TABLE lab_challenges ADD COLUMN IF NOT EXISTS target VARCHAR(200)`);
    await client.query(`ALTER TABLE lab_challenges ADD COLUMN IF NOT EXISTS level INT DEFAULT 1`);
    await client.query(`ALTER TABLE lab_challenges ADD COLUMN IF NOT EXISTS evidence_requirements TEXT`);
    await client.query(`ALTER TABLE lab_challenges ADD COLUMN IF NOT EXISTS remediation_guidance TEXT`);
    await client.query(`ALTER TABLE lab_challenges ADD COLUMN IF NOT EXISTS retesting_requirements TEXT`);
    await client.query(`ALTER TABLE lab_challenges ADD COLUMN IF NOT EXISTS module_slug VARCHAR(100)`);

    await client.query(`
      CREATE TABLE IF NOT EXISTS lab_learners (
        id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        name       TEXT NOT NULL,
        email      TEXT NOT NULL UNIQUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS lab_learner_progress (
        id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        learner_id   UUID NOT NULL REFERENCES lab_learners(id) ON DELETE CASCADE,
        challenge_id UUID NOT NULL REFERENCES lab_challenges(id) ON DELETE CASCADE,
        status       TEXT NOT NULL CHECK (status IN ('started','completed','failed')),
        completed_at TIMESTAMPTZ,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(learner_id, challenge_id)
      )
    `);

    // Evidence submissions (learner-submitted proof)
    await client.query(`
      CREATE TABLE IF NOT EXISTS lab_evidence (
        id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        learner_id    UUID NOT NULL REFERENCES lab_learners(id) ON DELETE CASCADE,
        challenge_id  UUID REFERENCES lab_challenges(id) ON DELETE CASCADE,
        title         TEXT NOT NULL,
        description   TEXT,
        evidence_type VARCHAR(50),
        evidence_ref  TEXT,
        status        VARCHAR(50) NOT NULL DEFAULT 'pending',
        submitted_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        reviewed_at   TIMESTAMPTZ,
        reviewed_by   UUID REFERENCES public.users(id),
        review_notes  TEXT
      )
    `);

    // Attempt history
    await client.query(`
      CREATE TABLE IF NOT EXISTS lab_attempts (
        id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        learner_id    UUID NOT NULL REFERENCES lab_learners(id) ON DELETE CASCADE,
        challenge_id  UUID REFERENCES lab_challenges(id) ON DELETE CASCADE,
        evidence_ref  TEXT,
        status        VARCHAR(50) NOT NULL DEFAULT 'submitted',
        points_awarded INT DEFAULT 0,
        attempted_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    // Learning modules (levels / progression)
    await client.query(`
      CREATE TABLE IF NOT EXISTS lab_modules (
        slug        VARCHAR(100) PRIMARY KEY,
        name        TEXT NOT NULL,
        level       INT NOT NULL,
        description TEXT,
        unlocks     VARCHAR(100) REFERENCES lab_modules(slug)
      )
    `);

    // Seed modules (idempotent)
    const MODULES = [
      { slug: 'recon-fundamentals', name: 'Recon & HTTP Fundamentals', level: 0, description: 'HTTP, cookies, sessions, basic reconnaissance', unlocks: null },
      { slug: 'web-api-security', name: 'Web & API Security', level: 1, description: 'XSS, SQLi, IDOR/BOLA, authentication, authorization', unlocks: 'recon-fundamentals' },
      { slug: 'session-identity', name: 'Session & Identity Boundaries', level: 2, description: 'Session management, JWT, OAuth, SSO', unlocks: 'web-api-security' },
      { slug: 'ssrf-file-business', name: 'SSRF, File Handling & Business Logic', level: 3, description: 'SSRF, file upload, XXE, coupon races, business logic', unlocks: 'session-identity' },
      { slug: 'cross-app-chains', name: 'Cross-Application Attack Chains', level: 4, description: 'Chained exploitation across applications and trust boundaries', unlocks: 'ssrf-file-business' },
      { slug: 'reporting-remediation', name: 'Reporting, Remediation & Retest', level: 5, description: 'Vulnerability reporting, fix verification, regression testing', unlocks: 'cross-app-chains' },
    ];
    for (const m of MODULES) {
      await client.query(
        `INSERT INTO lab_modules (slug, name, level, description, unlocks)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (slug) DO UPDATE SET
           name        = EXCLUDED.name,
           level       = EXCLUDED.level,
           description = EXCLUDED.description,
           unlocks     = EXCLUDED.unlocks`,
        [m.slug, m.name, m.level, m.description, m.unlocks]
      );
    }

    // Seed challenges (upsert so idempotent on restart)
    for (const c of CHALLENGES) {
      await client.query(
        `INSERT INTO lab_challenges (name, slug, description, category, difficulty, points, level, module_slug,
                 objective, target, evidence_requirements, remediation_guidance, retesting_requirements)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         ON CONFLICT (slug) DO UPDATE SET
           name                = EXCLUDED.name,
           description         = EXCLUDED.description,
           category            = EXCLUDED.category,
           difficulty          = EXCLUDED.difficulty,
           points              = EXCLUDED.points,
           level               = EXCLUDED.level,
           module_slug         = EXCLUDED.module_slug,
           objective           = EXCLUDED.objective,
           target              = EXCLUDED.target,
           evidence_requirements = EXCLUDED.evidence_requirements,
           remediation_guidance= EXCLUDED.remediation_guidance,
           retesting_requirements = EXCLUDED.retesting_requirements`,
        [c.name, c.slug, c.description, c.category, c.difficulty, c.points,
         c.level, c.module_slug, c.objective, c.target, c.evidence_requirements,
         c.remediation_guidance, c.retesting_requirements]
      );
    }

    console.log('Database initialised — tables created, challenges seeded');
  } finally {
    client.release();
  }
}

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------
app.use(express.json());

const allowedOrigins = (process.env.CORS_ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// CORS — explicit origin allowlist (fail-closed for cross-origin browsers)
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (!origin || allowedOrigins.includes(origin)) {
    if (origin) {
      res.header('Access-Control-Allow-Origin', origin);
    }
    res.header('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Internal-Token');
    res.header('Access-Control-Allow-Credentials', 'true');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    return next();
  }
  return res.status(403).json({ error: 'Not allowed by CORS' });
});

const IDENTITY_URL = process.env.IDENTITY_URL || 'http://identity:3001';

function hasValidServiceToken(req) {
  if (!INTERNAL_SERVICE_TOKEN) return false;
  const auth = req.headers.authorization || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  const token = (match ? match[1] : null) || req.headers['x-internal-token'] || '';
  const expectedBuf = Buffer.from(INTERNAL_SERVICE_TOKEN, 'utf8');
  const actualBuf = Buffer.from(String(token), 'utf8');
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

async function getUserFromSession(req) {
  const cookie = req.headers.cookie;
  if (!cookie) return null;
  try {
    const resp = await fetch(`${IDENTITY_URL}/auth/me`, {
      method: 'GET',
      headers: { Cookie: cookie },
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    return data.user || null;
  } catch {
    return null;
  }
}

async function requireAuth(req, res, next) {
  if (hasValidServiceToken(req)) {
    req.serviceAuth = true;
    return next();
  }
  const user = await getUserFromSession(req);
  if (!user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  if (req.serviceAuth) return next();
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

async function getLearnerIdForUser(user) {
  let result = await pool.query('SELECT id FROM lab_learners WHERE email = $1', [
    user.email,
  ]);
  if (result.rows.length > 0) {
    return result.rows[0].id;
  }
  const created = await pool.query(
    'INSERT INTO lab_learners (name, email) VALUES ($1, $2) RETURNING id',
    [user.username || user.email, user.email]
  );
  return created.rows[0].id;
}

// ──────────────────────────────────────────────
// Rate limiting (fixed-window, in-memory, per IP)
// ──────────────────────────────────────────────

function rateLimiter(windowMs = 60 * 1000, max = 100) {
  const windows = new Map();
  const MAX_KEYS = 10000;
  return (req, res, next) => {
    const key = (req.headers['x-forwarded-for'] || req.ip || 'unknown')
      .split(',')[0]
      .trim();
    const now = Date.now();
    if (windows.size >= MAX_KEYS) {
      for (const [k, v] of windows) {
        if (now - v.start > windowMs) windows.delete(k);
      }
      if (windows.size >= MAX_KEYS) windows.clear();
    }
    let record = windows.get(key);
    if (!record || now - record.start > windowMs) {
      record = { count: 0, start: now };
      windows.set(key, record);
    }
    record.count++;
    res.set('RateLimit-Limit', max);
    res.set('RateLimit-Remaining', Math.max(0, max - record.count));
    res.set('RateLimit-Reset', new Date(record.start + windowMs).toISOString());
    if (record.count > max) {
      return res.status(429).json({ error: 'Too many requests, please try again later' });
    }
    next();
  };
}

app.use(rateLimiter()); // global: 100 requests/minute per IP

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function validateEventType(type) {
  return EVENT_TYPES_SET.has(type);
}

// ---------------------------------------------------------------------------
// Routes — Health
// ---------------------------------------------------------------------------
app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', service: 'lab-engine', database: 'connected' });
  } catch (err) {
    res.status(503).json({ status: 'error', service: 'lab-engine', database: 'disconnected' });
  }
});

// ---------------------------------------------------------------------------
// Routes — Event Types (metadata)
// ---------------------------------------------------------------------------
app.get('/event-types', (_req, res) => {
  res.json({ event_types: EVENT_TYPES });
});

// ---------------------------------------------------------------------------
// Routes — Events
// ---------------------------------------------------------------------------
app.post('/events', requireAuth, async (req, res) => {
  try {
    const { event_type, source_service, payload } = req.body;

    if (!event_type) {
      return res.status(400).json({ error: 'event_type is required' });
    }
    if (!validateEventType(event_type)) {
      return res.status(400).json({ error: `Invalid event_type. Valid types: ${EVENT_TYPES.join(', ')}` });
    }

    // Identity is derived from the verified session unless submitted by a trusted service.
    const user_id = req.serviceAuth ? (req.body.user_id || null) : req.user.id;

    const result = await pool.query(
      `INSERT INTO lab_events (event_type, source_service, user_id, payload)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [event_type, source_service || null, user_id, payload ? JSON.stringify(payload) : null]
    );

    res.status(201).json({ event: result.rows[0] });
  } catch (err) {
    console.error('Event ingestion error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/events', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { type, limit = 50, offset = 0 } = req.query;

    let query = 'SELECT * FROM lab_events';
    const params = [];

    if (type) {
      query += ' WHERE event_type = $1';
      params.push(type);
    }

    query += ' ORDER BY created_at DESC';

    const lim = Math.max(1, Math.min(parseInt(limit, 10) || 50, 500));
    const off = Math.max(0, parseInt(offset, 10) || 0);
    params.push(lim);
    query += ` LIMIT $${params.length}`;
    params.push(off);
    query += ` OFFSET $${params.length}`;

    const result = await pool.query(query, params);
    res.json({ events: result.rows });
  } catch (err) {
    console.error('List events error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ---------------------------------------------------------------------------
// Routes — Challenges
// ---------------------------------------------------------------------------
app.get('/challenges', async (req, res) => {
  try {
    const { category, difficulty } = req.query;

    let query = 'SELECT * FROM lab_challenges WHERE is_active = true';
    const params = [];

    if (category) {
      params.push(category);
      query += ` AND category = $${params.length}`;
    }
    if (difficulty) {
      params.push(parseInt(difficulty, 10));
      query += ` AND difficulty = $${params.length}`;
    }

    query += ' ORDER BY difficulty, name';

    const result = await pool.query(query, params);
    res.json({ challenges: result.rows });
  } catch (err) {
    console.error('List challenges error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/challenges/:id', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM lab_challenges WHERE id = $1', [req.params.id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Challenge not found' });
    }
    res.json({ challenge: result.rows[0] });
  } catch (err) {
    console.error('Get challenge error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ---------------------------------------------------------------------------
// Routes — Evidence & Attempts (learner-submitted proof)
// ---------------------------------------------------------------------------

app.post('/evidence', requireAuth, async (req, res) => {
  try {
    const { challenge_id, title, description, evidence_type, evidence_ref } = req.body;

    if (!challenge_id || !title) {
      return res.status(400).json({ error: 'challenge_id and title are required' });
    }

    const challenge = await pool.query('SELECT id FROM lab_challenges WHERE id = $1', [challenge_id]);
    if (challenge.rows.length === 0) {
      return res.status(404).json({ error: 'Challenge not found' });
    }

    const learnerId = await getLearnerIdForUser(req.user);

    const result = await pool.query(
      `INSERT INTO lab_evidence (learner_id, challenge_id, title, description, evidence_type, evidence_ref)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [learnerId, challenge_id, title, description || null, evidence_type || null, evidence_ref || null]
    );

    res.status(201).json({ evidence: result.rows[0] });
  } catch (err) {
    console.error('Create evidence error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/evidence', requireAuth, async (req, res) => {
  try {
    const learnerId = await getLearnerIdForUser(req.user);
    const { challenge_id, status } = req.query;
    let query = 'SELECT * FROM lab_evidence WHERE learner_id = $1';
    const params = [learnerId];
    if (challenge_id) {
      params.push(challenge_id);
      query += ` AND challenge_id = $${params.length}`;
    }
    if (status) {
      params.push(status);
      query += ` AND status = $${params.length}`;
    }
    query += ' ORDER BY submitted_at DESC';
    const result = await pool.query(query, params);
    res.json({ evidence: result.rows });
  } catch (err) {
    console.error('List evidence error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/evidence/:id/review', requireAuth, requireAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    const { status, review_notes } = req.body;
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'status must be approved or rejected' });
    }

    await client.query('BEGIN');
    const evResult = await client.query(
      `UPDATE lab_evidence
       SET status = $1, reviewed_at = NOW(), reviewed_by = $2, review_notes = $3
       WHERE id = $4
       RETURNING *`,
      [status, req.serviceAuth ? null : req.user.id, review_notes || null, req.params.id]
    );

    if (evResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Evidence not found' });
    }

    const ev = evResult.rows[0];
    let pointsAwarded = 0;

    if (status === 'approved' && ev.challenge_id) {
      const chResult = await client.query('SELECT points FROM lab_challenges WHERE id = $1', [ev.challenge_id]);
      pointsAwarded = chResult.rows.length > 0 ? (chResult.rows[0].points || 0) : 0;

      await client.query(
        `INSERT INTO lab_learner_progress (learner_id, challenge_id, status, completed_at)
         VALUES ($1, $2, 'completed', NOW())
         ON CONFLICT (learner_id, challenge_id) DO UPDATE SET
           status = 'completed',
           completed_at = NOW()`,
        [ev.learner_id, ev.challenge_id]
      );

      await client.query(
        `INSERT INTO lab_attempts (learner_id, challenge_id, evidence_ref, status, points_awarded)
         VALUES ($1, $2, $3, 'completed', $4)`,
        [ev.learner_id, ev.challenge_id, ev.evidence_ref || ev.id, pointsAwarded]
      );
    } else if (status === 'rejected' && ev.challenge_id) {
      await client.query(
        `INSERT INTO lab_attempts (learner_id, challenge_id, evidence_ref, status, points_awarded)
         VALUES ($1, $2, $3, 'failed', 0)`,
        [ev.learner_id, ev.challenge_id, ev.evidence_ref || ev.id]
      );
    }

    await client.query('COMMIT');
    res.json({ evidence: ev, points_awarded: pointsAwarded });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Review evidence error:', err);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

app.post('/attempts', requireAuth, async (req, res) => {
  try {
    const { challenge_id, evidence_ref } = req.body;

    if (!challenge_id) {
      return res.status(400).json({ error: 'challenge_id is required' });
    }

    const learnerId = await getLearnerIdForUser(req.user);

    const challenge = await pool.query('SELECT id, points, difficulty FROM lab_challenges WHERE id = $1', [challenge_id]);
    if (challenge.rows.length === 0) {
      return res.status(404).json({ error: 'Challenge not found' });
    }

    // Never trust learner-submitted completion status. Learners submit attempts
    // as pending review; completion & points are awarded only by trusted
    // server-side evaluation or instructor review (/evidence/:id/review).
    const status = 'submitted';
    const pointsAwarded = 0;

    const result = await pool.query(
      `INSERT INTO lab_attempts (learner_id, challenge_id, evidence_ref, status, points_awarded)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [learnerId, challenge_id, evidence_ref || null, status, pointsAwarded]
    );

    await pool.query(
      `INSERT INTO lab_learner_progress (learner_id, challenge_id, status)
       VALUES ($1, $2, 'started')
       ON CONFLICT (learner_id, challenge_id) DO NOTHING`,
      [learnerId, challenge_id]
    );

    res.status(201).json({ attempt: result.rows[0], points_awarded: pointsAwarded });
  } catch (err) {
    console.error('Create attempt error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/attempts', requireAuth, async (req, res) => {
  try {
    const learnerId = await getLearnerIdForUser(req.user);
    const { challenge_id, status } = req.query;
    let query = 'SELECT * FROM lab_attempts WHERE learner_id = $1';
    const params = [learnerId];
    if (challenge_id) {
      params.push(challenge_id);
      query += ` AND challenge_id = $${params.length}`;
    }
    if (status) {
      params.push(status);
      query += ` AND status = $${params.length}`;
    }
    query += ' ORDER BY attempted_at DESC';
    const result = await pool.query(query, params);
    res.json({ attempts: result.rows });
  } catch (err) {
    console.error('List attempts error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ---------------------------------------------------------------------------
// Routes — Learners
// ---------------------------------------------------------------------------
app.post('/learners', requireAuth, async (req, res) => {
  try {
    const isPrivileged = req.serviceAuth || (req.user && req.user.role === 'admin');
    const name = isPrivileged ? (req.body.name || req.user?.username) : (req.body.name || req.user.username || req.user.email);
    const email = isPrivileged ? req.body.email : req.user.email;

    if (!name || !email) {
      return res.status(400).json({ error: 'name and email are required' });
    }

    const result = await pool.query(
      `INSERT INTO lab_learners (name, email)
       VALUES ($1, $2)
       RETURNING *`,
      [name, email.toLowerCase().trim()]
    );

    res.status(201).json({ learner: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A learner with that email already exists' });
    }
    console.error('Create learner error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/learners', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { limit = 50, offset = 0 } = req.query;

    const lim = Math.max(1, Math.min(parseInt(limit, 10) || 50, 500));
    const off = Math.max(0, parseInt(offset, 10) || 0);

    const result = await pool.query(
      `SELECT l.*,
              (SELECT COUNT(*) FROM lab_learner_progress lp WHERE lp.learner_id = l.id) AS total_attempts,
              (SELECT COUNT(*) FROM lab_learner_progress lp WHERE lp.learner_id = l.id AND lp.status = 'completed') AS completed
       FROM lab_learners l
       ORDER BY l.created_at DESC
       LIMIT $1 OFFSET $2`,
      [lim, off]
    );

    const countResult = await pool.query('SELECT COUNT(*) AS total FROM lab_learners');
    res.json({ learners: result.rows, total: parseInt(countResult.rows[0].total, 10) });
  } catch (err) {
    console.error('List learners error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/learners/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;

    const learnerId = await getLearnerIdForUser(req.user);
    if (id !== learnerId && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Access denied' });
    }

    const learnerResult = await pool.query('SELECT * FROM lab_learners WHERE id = $1', [id]);
    if (learnerResult.rows.length === 0) {
      return res.status(404).json({ error: 'Learner not found' });
    }

    const statsResult = await pool.query(
      `SELECT
         COUNT(*)::int                                                        AS total_attempts,
         COUNT(*) FILTER (WHERE status = 'completed')::int                   AS completed,
         COUNT(*) FILTER (WHERE status = 'failed')::int                      AS failed,
         COUNT(*) FILTER (WHERE status = 'started')::int                     AS in_progress,
         COALESCE(SUM(CASE WHEN lp.status = 'completed' THEN c.points ELSE 0 END), 0)::int AS total_points
       FROM lab_learner_progress lp
       JOIN lab_challenges c ON c.id = lp.challenge_id
       WHERE lp.learner_id = $1`,
      [id]
    );

    res.json({
      learner: learnerResult.rows[0],
      stats: statsResult.rows[0],
    });
  } catch (err) {
    console.error('Get learner error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/learners/:id/progress', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;

    const learnerId = await getLearnerIdForUser(req.user);
    if (id !== learnerId && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Access denied' });
    }

    const learnerCheck = await pool.query('SELECT id FROM lab_learners WHERE id = $1', [id]);
    if (learnerCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Learner not found' });
    }

    const result = await pool.query(
      `SELECT lp.id, lp.status, lp.completed_at, lp.created_at,
              c.id AS challenge_id, c.name, c.slug, c.category, c.difficulty, c.points
       FROM lab_learner_progress lp
       JOIN lab_challenges c ON c.id = lp.challenge_id
       WHERE lp.learner_id = $1
       ORDER BY c.difficulty, c.name`,
      [id]
    );

    const totalPoints = result.rows
      .filter((r) => r.status === 'completed')
      .reduce((sum, r) => sum + (r.points || 0), 0);
    const completedCount = result.rows.filter((r) => r.status === 'completed').length;
    const startedCount = result.rows.filter((r) => r.status === 'started').length;

    const allChallenges = await pool.query('SELECT id, points FROM lab_challenges WHERE is_active = true');
    const totalPossible = allChallenges.rows.reduce((sum, r) => sum + (r.points || 0), 0);

    res.json({
      learner_id: id,
      total_points: totalPoints,
      total_possible_points: totalPossible,
      completed: completedCount,
      started: startedCount,
      completion_rate: allChallenges.rows.length > 0 ? Math.round((completedCount / allChallenges.rows.length) * 100) : 0,
      progress: result.rows,
    });
  } catch (err) {
    console.error('Get progress error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ---------------------------------------------------------------------------
// Routes — Learner-bound event ingestion
// ---------------------------------------------------------------------------
app.post('/learners/:id/events', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const { event_type, source_service, payload } = req.body;

    if (!event_type) {
      return res.status(400).json({ error: 'event_type is required' });
    }
    if (!validateEventType(event_type)) {
      return res.status(400).json({ error: `Invalid event_type. Valid types: ${EVENT_TYPES.join(', ')}` });
    }

    // Derive learner identity from the verified session; never trust a
    // client-provided learner id for another user's progress.
    const isPrivileged = req.serviceAuth || (req.user && req.user.role === 'admin');
    let learnerId = id;
    if (!isPrivileged) {
      learnerId = await getLearnerIdForUser(req.user);
      if (id !== learnerId) {
        return res.status(403).json({ error: 'Cannot record events for another learner' });
      }
    }

    const result = await pool.query(
      `INSERT INTO lab_events (event_type, source_service, user_id, payload)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [event_type, source_service || null, req.serviceAuth ? (req.body.user_id || null) : req.user.id, payload ? JSON.stringify(payload) : null]
    );

    // Track challenge progress: learners may only mark challenges 'started'.
    // 'completed' and 'failed' transitions require a verified service token or admin.
    if (event_type === 'challenge.started' || event_type === 'challenge.completed' || event_type === 'challenge.failed') {
      const challengeId = payload && (payload.challenge_id || payload.challengeId);
      if (challengeId) {
        const status = event_type === 'challenge.started' ? 'started'
          : event_type === 'challenge.completed' ? 'completed'
          : 'failed';

        if ((status === 'completed' || status === 'failed') && !isPrivileged) {
          return res.status(202).json({
            event: result.rows[0],
            progress_updated: false,
            message: 'Completion requires server-side verification or instructor review',
          });
        }

        if (status === 'completed') {
          await pool.query(
            `INSERT INTO lab_learner_progress (learner_id, challenge_id, status, completed_at)
             VALUES ($1, $2, $3, NOW())
             ON CONFLICT (learner_id, challenge_id) DO UPDATE SET
               status       = EXCLUDED.status,
               completed_at = NOW()`,
            [learnerId, challengeId, status]
          );
        } else {
          await pool.query(
            `INSERT INTO lab_learner_progress (learner_id, challenge_id, status)
             VALUES ($1, $2, $3)
             ON CONFLICT (learner_id, challenge_id) DO UPDATE SET
               status       = CASE WHEN lab_learner_progress.status = 'completed' THEN 'completed' ELSE EXCLUDED.status END,
               completed_at = CASE WHEN lab_learner_progress.status = 'completed' THEN lab_learner_progress.completed_at ELSE NULL END`,
            [learnerId, challengeId, status]
          );
        }
      }
    }

    res.status(201).json({ event: result.rows[0] });
  } catch (err) {
    console.error('Learner event ingestion error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ---------------------------------------------------------------------------
// Routes — Dashboard
// ---------------------------------------------------------------------------
app.get('/dashboard', requireAuth, requireAdmin, async (req, res) => {
  try {
    const [totalEvents, byType, activeLearners, challengeCompletions] = await Promise.all([
      pool.query('SELECT COUNT(*)::int AS total FROM lab_events'),
      pool.query(
        `SELECT event_type, COUNT(*)::int AS count
         FROM lab_events
         GROUP BY event_type
         ORDER BY count DESC`
      ),
      pool.query('SELECT COUNT(*)::int AS total FROM lab_learners'),
      pool.query(
        `SELECT
           c.id,
           c.name,
           c.slug,
           c.category,
           c.difficulty,
           c.points,
           COUNT(lp.id) FILTER (WHERE lp.status = 'started')::int    AS started,
           COUNT(lp.id) FILTER (WHERE lp.status = 'completed')::int  AS completed,
           COUNT(lp.id) FILTER (WHERE lp.status = 'failed')::int     AS failed
         FROM lab_challenges c
         LEFT JOIN lab_learner_progress lp ON lp.challenge_id = c.id
         WHERE c.is_active = true
         GROUP BY c.id
         ORDER BY c.difficulty, c.name`
      ),
    ]);

    res.json({
      total_events: totalEvents.rows[0].total,
      events_by_type: byType.rows,
      active_learners: activeLearners.rows[0].total,
      challenges: challengeCompletions.rows,
    });
  } catch (err) {
    console.error('Dashboard error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
initDB()
  .then(() => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Lab Engine running on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to initialise database:', err);
    process.exit(1);
  });
