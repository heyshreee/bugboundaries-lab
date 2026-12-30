const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3006;
const IDENTITY_URL = process.env.IDENTITY_URL || 'http://identity:3001';

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'bugboundaries',
  user: process.env.DB_USER || 'bbadmin',
  password: process.env.DB_PASSWORD,
});

const allowedOrigins = (process.env.CORS_ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Not allowed by CORS: ${origin}`));
    },
    credentials: true,
  })
);
app.use(express.json());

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

app.use(rateLimiter());

// ──────────────────────────────────────────────
// Auth (verified admin via Identity session)
// ──────────────────────────────────────────────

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
    return res.status(403).json({ error: 'Administrator authorization required' });
  }
  next();
}

// ──────────────────────────────────────────────
// Health
// ──────────────────────────────────────────────

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', service: 'admin', database: 'connected' });
  } catch (err) {
    res.status(503).json({ status: 'error', service: 'admin', database: 'disconnected' });
  }
});

// ──────────────────────────────────────────────
// Learners
// ──────────────────────────────────────────────

app.get('/api/admin/learners', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { limit = 50, offset = 0 } = req.query;
    const lim = Math.max(1, Math.min(parseInt(limit, 10) || 50, 500));
    const off = Math.max(0, parseInt(offset, 10) || 0);
    const params = [lim, off];

    const result = await pool.query(
      `SELECT l.id, l.name, l.email, l.created_at,
              COUNT(lp.id) FILTER (WHERE lp.status = 'completed')::int AS completed,
              COUNT(lp.id) FILTER (WHERE lp.status = 'started')::int AS started,
              COUNT(lp.id) FILTER (WHERE lp.status = 'failed')::int AS failed,
              COALESCE(SUM(CASE WHEN lp.status = 'completed' THEN c.points ELSE 0 END), 0)::int AS total_points
       FROM lab_learners l
       LEFT JOIN lab_learner_progress lp ON lp.learner_id = l.id
       LEFT JOIN lab_challenges c ON c.id = lp.challenge_id
       GROUP BY l.id
       ORDER BY l.created_at DESC
       LIMIT $1 OFFSET $2`,
      params
    );

    const countResult = await pool.query('SELECT COUNT(*) AS total FROM lab_learners');
    res.json({
      learners: result.rows,
      total: parseInt(countResult.rows[0].total, 10),
    });
  } catch (err) {
    console.error('List learners error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/admin/learners/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const learnerResult = await pool.query('SELECT * FROM lab_learners WHERE id = $1', [
      req.params.id,
    ]);
    if (learnerResult.rows.length === 0) {
      return res.status(404).json({ error: 'Learner not found' });
    }

    const progress = await pool.query(
      `SELECT lp.id, lp.status, lp.completed_at, lp.created_at,
              c.id AS challenge_id, c.name, c.slug, c.category, c.difficulty, c.points
       FROM lab_learner_progress lp
       JOIN lab_challenges c ON c.id = lp.challenge_id
       WHERE lp.learner_id = $1
       ORDER BY c.difficulty, c.name`,
      [req.params.id]
    );

    res.json({ learner: learnerResult.rows[0], progress: progress.rows });
  } catch (err) {
    console.error('Get learner error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/admin/learners', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { name, email } = req.body;
    if (!name || !email) {
      return res.status(400).json({ error: 'name and email are required' });
    }
    const result = await pool.query(
      `INSERT INTO lab_learners (name, email) VALUES ($1, $2) RETURNING *`,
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

app.put('/api/admin/learners/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { name, email } = req.body;
    const result = await pool.query(
      `UPDATE lab_learners
       SET name = COALESCE($1, name), email = COALESCE($2, email)
       WHERE id = $3 RETURNING *`,
      [name, email ? email.toLowerCase().trim() : null, req.params.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Learner not found' });
    }
    res.json({ learner: result.rows[0] });
  } catch (err) {
    console.error('Update learner error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Challenges
// ──────────────────────────────────────────────

app.get('/api/admin/challenges', requireAuth, requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM lab_challenges ORDER BY difficulty, name'
    );
    res.json({ challenges: result.rows });
  } catch (err) {
    console.error('List challenges error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/admin/challenges', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { name, slug, description, category, difficulty = 1, points = 0, is_active } = req.body;
    if (!name || !slug) {
      return res.status(400).json({ error: 'name and slug are required' });
    }
    const diff = parseInt(difficulty, 10);
    const pts = parseInt(points, 10);
    if (!Number.isInteger(diff) || diff < 1 || diff > 5) {
      return res.status(400).json({ error: 'difficulty must be an integer between 1 and 5' });
    }
    if (!Number.isInteger(pts) || pts < 0) {
      return res.status(400).json({ error: 'points must be a non-negative integer' });
    }
    const result = await pool.query(
      `INSERT INTO lab_challenges (name, slug, description, category, difficulty, points, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [
        name,
        slug,
        description || null,
        category || 'General',
        diff,
        pts,
        is_active !== false,
      ]
    );
    res.status(201).json({ challenge: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A challenge with that slug already exists' });
    }
    console.error('Create challenge error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.put('/api/admin/challenges/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { name, slug, description, category, difficulty, points, is_active } = req.body;
    const result = await pool.query(
      `UPDATE lab_challenges
       SET name = COALESCE($1, name), slug = COALESCE($2, slug),
           description = COALESCE($3, description), category = COALESCE($4, category),
           difficulty = COALESCE($5, difficulty), points = COALESCE($6, points),
           is_active = COALESCE($7, is_active)
       WHERE id = $8 RETURNING *`,
      [name, slug, description, category, difficulty, points, is_active, req.params.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Challenge not found' });
    }
    res.json({ challenge: result.rows[0] });
  } catch (err) {
    console.error('Update challenge error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.delete('/api/admin/challenges/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const result = await pool.query('DELETE FROM lab_challenges WHERE id = $1 RETURNING id', [
      req.params.id,
    ]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Challenge not found' });
    }
    res.json({ message: 'Challenge deleted' });
  } catch (err) {
    console.error('Delete challenge error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Events / audit
// ──────────────────────────────────────────────

app.get('/api/admin/events', requireAuth, requireAdmin, listEvents);
app.get('/api/admin/audit-log', requireAuth, requireAdmin, listEvents);

async function listEvents(req, res) {
  try {
    const { limit = 100, offset = 0, type } = req.query;
    const lim = Math.max(1, Math.min(parseInt(limit, 10) || 100, 500));
    const off = Math.max(0, parseInt(offset, 10) || 0);
    const params = [];
    let query = 'SELECT * FROM lab_events';
    if (type) {
      params.push(type);
      query += ` WHERE event_type = $${params.length}`;
    }
    params.push(lim, off);
    query += ` ORDER BY created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`;

    const result = await pool.query(query, params);
    res.json({ events: result.rows, count: result.rows.length });
  } catch (err) {
    console.error('List events error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

// ──────────────────────────────────────────────
// Services status
// ──────────────────────────────────────────────

const SERVICES = [
  { name: 'identity', url: 'http://identity:3001/health' },
  { name: 'shop', url: 'http://shop-api:3002/health' },
  { name: 'connectly', url: 'http://connectly-api:3020/health' },
  { name: 'eduspace', url: 'http://eduspace-api:3021/health' },
  { name: 'helpdesk', url: 'http://helpdesk-api:3022/health' },
  { name: 'oauth', url: 'http://oauth:3010/health' },
  { name: 'storage', url: 'http://storage:3011/health' },
  { name: 'payments', url: 'http://payments:3012/health' },
  { name: 'mail', url: 'http://mail:3013/health' },
  { name: 'internal-api', url: 'http://internal-api:3014/health' },
  { name: 'lab-engine', url: 'http://lab-engine:3007/health' },
  { name: 'research', url: 'http://research:3005/health' },
  { name: 'admin', url: 'http://admin:3006/health' },
  { name: 'portal', url: 'http://portal:3004/health' },
];

app.get('/api/admin/services', requireAuth, requireAdmin, async (req, res) => {
  const results = await Promise.all(
    SERVICES.map(async (svc) => {
      try {
        const ctrl = new AbortController();
        const timeout = setTimeout(() => ctrl.abort(), 3000);
        const response = await fetch(svc.url, { signal: ctrl.signal });
        clearTimeout(timeout);
        const data = await response.json();
        return { name: svc.name, status: 'up', details: data };
      } catch {
        return { name: svc.name, status: 'down', error: 'service unreachable' };
      }
    })
  );
  res.json({
    checked_at: new Date().toISOString(),
    services: results,
    summary: {
      total: results.length,
      up: results.filter((s) => s.status === 'up').length,
      down: results.filter((s) => s.status === 'down').length,
    },
  });
});

// ──────────────────────────────────────────────
// Lab configuration (no secrets exposed)
// ──────────────────────────────────────────────

app.get('/api/admin/config', requireAuth, requireAdmin, async (req, res) => {
  res.json({
    config: {
      app_name: 'BugBoundaries Lab',
      version: '0.3.0',
      environment: process.env.NODE_ENV || 'development',
      features: {
        rate_limiting: true,
        csrf_protection: true,
        audit_logging: true,
      },
    },
  });
});

// ──────────────────────────────────────────────
// System diagnostics
// ──────────────────────────────────────────────

app.get('/api/admin/diagnostics', requireAuth, requireAdmin, async (req, res) => {
  let dbStatus = 'unknown';
  let dbDetail = '';
  try {
    await pool.query('SELECT 1');
    dbStatus = 'connected';
    dbDetail = 'ok';
  } catch {
    dbStatus = 'error';
    dbDetail = 'database unreachable';
  }

  res.json({
    checked_at: new Date().toISOString(),
    database: { status: dbStatus, detail: dbDetail },
    service: 'admin',
    version: '0.3.0',
  });
});

// ──────────────────────────────────────────────
// Static frontend
// ──────────────────────────────────────────────

const path = require('path');
const frontendDir = path.join(__dirname, 'static');
app.use(express.static(frontendDir));

app.get('/', (req, res) => {
  res.sendFile(path.join(frontendDir, 'index.html'));
});

app.get('*', (req, res) => {
  if (req.path.startsWith('/api/') || req.path === '/health') {
    return res.status(404).json({ error: 'Not found' });
  }
  res.sendFile(path.join(frontendDir, 'index.html'));
});

// ──────────────────────────────────────────────
// Start
// ──────────────────────────────────────────────

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Admin Console running on port ${PORT}`);
});

module.exports = { app };
