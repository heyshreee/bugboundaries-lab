const express = require('express');
const { Pool } = require('pg');

const app = express();
const PORT = process.env.PORT || 3007;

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
  { name: 'Find all subdomains',                   slug: 'find-all-subdomains',                    description: 'Enumerate every subdomain for the target domain using passive and active techniques.',                    category: 'Recon',  difficulty: 1, points: 50  },
  { name: 'Discover hidden API endpoints',          slug: 'discover-hidden-api-endpoints',           description: 'Use JS analysis, fuzzing, and wordlists to uncover undocumented API routes.',                            category: 'Recon',  difficulty: 2, points: 100 },
  { name: 'Map the full attack surface',            slug: 'map-the-full-attack-surface',             description: 'Combine subdomain, port, and service enumeration into a complete asset map.',                             category: 'Recon',  difficulty: 2, points: 150 },
  { name: 'Find a reflected XSS',                   slug: 'find-a-reflected-xss',                    description: 'Locate a reflected cross-site scripting vulnerability and craft a working payload.',                     category: 'Web',    difficulty: 2, points: 150 },
  { name: 'Exploit SQL injection',                  slug: 'exploit-sql-injection',                   description: 'Identify and exploit a SQL injection to extract sensitive data from the database.',                       category: 'Web',    difficulty: 3, points: 250 },
  { name: 'Bypass authentication',                  slug: 'bypass-authentication',                   description: 'Bypass an authentication mechanism to access a protected resource.',                                     category: 'Web',    difficulty: 3, points: 300 },
  { name: 'IDOR via API endpoints',                 slug: 'idor-via-api-endpoints',                  description: 'Perform an Insecure Direct Object Reference to access another user\'s data through API parameter tampering.', category: 'API',    difficulty: 3, points: 300 },
  { name: 'GraphQL introspection leak',             slug: 'graphql-introspection-leak',              description: 'Leverage GraphQL introspection to discover hidden queries and extract sensitive data.',                   category: 'API',    difficulty: 3, points: 250 },
  { name: 'JWT signature bypass',                   slug: 'jwt-signature-bypass',                    description: 'Forge or manipulate a JSON Web Token to escalate privileges or impersonate another user.',               category: 'API',    difficulty: 4, points: 400 },
  { name: 'SSRF to cloud metadata',                 slug: 'ssrf-to-cloud-metadata',                  description: 'Chain a Server-Side Request Forgery to reach cloud instance metadata and extract credentials.',          category: 'Chain',  difficulty: 4, points: 500 },
  { name: 'OAuth token theft → ATO',                slug: 'oauth-token-theft-ato',                   description: 'Exploit a flaw in an OAuth flow to steal a token and achieve full account takeover.',                    category: 'Chain',  difficulty: 5, points: 600 },
  { name: 'Multi-app privilege escalation',          slug: 'multi-app-privilege-escalation',           description: 'Chain vulnerabilities across multiple microservices to escalate from low-privilege to admin.',           category: 'Chain',  difficulty: 5, points: 750 },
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

    // Additive migration for tables that pre-date this version
    await client.query(`ALTER TABLE lab_challenges ADD COLUMN IF NOT EXISTS points INT NOT NULL DEFAULT 0`);
    await client.query(`ALTER TABLE lab_challenges ALTER COLUMN id SET DEFAULT uuid_generate_v4()`);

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

    // Seed challenges (upsert so idempotent on restart)
    for (const c of CHALLENGES) {
      await client.query(
        `INSERT INTO lab_challenges (name, slug, description, category, difficulty, points)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (slug) DO UPDATE SET
           name        = EXCLUDED.name,
           description = EXCLUDED.description,
           category    = EXCLUDED.category,
           difficulty  = EXCLUDED.difficulty,
           points      = EXCLUDED.points`,
        [c.name, c.slug, c.description, c.category, c.difficulty, c.points]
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

// CORS — explicit origin allowlist (replaces wildcard)
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
    if (origin) {
      res.header('Access-Control-Allow-Origin', origin);
    }
    res.header('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.header('Access-Control-Allow-Credentials', 'true');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    return next();
  }
  return res.status(403).json({ error: 'Not allowed by CORS' });
});

const IDENTITY_URL = process.env.IDENTITY_URL || 'http://identity:3001';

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
  const user = await getUserFromSession(req);
  if (!user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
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

const rateLimitWindows = new Map();
function rateLimiter(windowMs = 60 * 1000, max = 100) {
  return (req, res, next) => {
    const key = (req.headers['x-forwarded-for'] || req.ip || 'unknown')
      .split(',')[0]
      .trim();
    const now = Date.now();
    let record = rateLimitWindows.get(key);
    if (!record || now - record.start > windowMs) {
      record = { count: 0, start: now };
      rateLimitWindows.set(key, record);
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

    // Identity is derived from the verified session; client-provided user_id is ignored.
    const user_id = req.user.id;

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

app.get('/events', requireAuth, async (req, res) => {
  try {
    const { type, limit = 50, offset = 0 } = req.query;

    let query = 'SELECT * FROM lab_events';
    const params = [];

    if (type) {
      query += ' WHERE event_type = $1';
      params.push(type);
    }

    query += ' ORDER BY created_at DESC';

    const lim = parseInt(limit, 10);
    const off = parseInt(offset, 10);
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

// ---------------------------------------------------------------------------
// Routes — Learners
// ---------------------------------------------------------------------------
app.post('/learners', async (req, res) => {
  try {
    const { name, email } = req.body;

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

    const lim = parseInt(limit, 10);
    const off = parseInt(offset, 10);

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

    res.json({ learner_id: id, progress: result.rows });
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
    const learnerId = await getLearnerIdForUser(req.user);
    if (id !== learnerId && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Cannot record events for another learner' });
    }

    const result = await pool.query(
      `INSERT INTO lab_events (event_type, source_service, user_id, payload)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [event_type, source_service || null, req.user.id, payload ? JSON.stringify(payload) : null]
    );

    // Auto-track challenge progress from challenge.* events
    if (event_type === 'challenge.started' || event_type === 'challenge.completed' || event_type === 'challenge.failed') {
      const challengeId = payload && (payload.challenge_id || payload.challengeId);
      if (challengeId) {
        const status = event_type === 'challenge.started' ? 'started'
          : event_type === 'challenge.completed' ? 'completed'
          : 'failed';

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
               status       = EXCLUDED.status,
               completed_at = NULL`,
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
