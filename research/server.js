const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3005;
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
app.use(express.json({ limit: '2mb' }));

// ──────────────────────────────────────────────
// Rate limiting (fixed-window, bounded in-memory, per IP)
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

app.use(rateLimiter());

// ──────────────────────────────────────────────
// Auth (derive identity from verified Identity session)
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

// ──────────────────────────────────────────────
// Database initialisation
// ──────────────────────────────────────────────

const TABS = ['assets', 'endpoints', 'findings'];

const TABLE_SCHEMAS = {
  assets: `
    CREATE TABLE IF NOT EXISTS research.assets (
      id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      user_id       UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      asset         VARCHAR(500) NOT NULL,
      type          VARCHAR(50) NOT NULL,
      status        VARCHAR(50) NOT NULL DEFAULT 'unknown',
      discovered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      notes         TEXT,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  endpoints: `
    CREATE TABLE IF NOT EXISTS research.endpoints (
      id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      user_id        UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      method         VARCHAR(10) NOT NULL,
      path           TEXT NOT NULL,
      parameters     TEXT,
      auth_required  VARCHAR(20) NOT NULL DEFAULT 'unknown',
      response_type  TEXT,
      notes          TEXT,
      created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
  findings: `
    CREATE TABLE IF NOT EXISTS research.findings (
      id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      user_id     UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      title       TEXT NOT NULL,
      severity    VARCHAR(20) NOT NULL,
      category    TEXT,
      endpoint    TEXT,
      status      VARCHAR(20) NOT NULL DEFAULT 'open',
      evidence    TEXT,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `,
};

async function initDB() {
  const client = await pool.connect();
  try {
    await client.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"');
    await client.query('CREATE SCHEMA IF NOT EXISTS research');

    await client.query(`
      CREATE TABLE IF NOT EXISTS research.notes (
        id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id     UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
        content     TEXT NOT NULL DEFAULT '',
        created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(user_id)
      )
    `);

    for (const tab of TABS) {
      await client.query(TABLE_SCHEMAS[tab]);
    }

    console.log('Research Workspace database initialised');
  } finally {
    client.release();
  }
}

// ──────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────

function filterClause(tab, query) {
  const clauses = ['user_id = $1'];
  const params = [query.userId];
  let idx = 2;

  if (query.q) {
    clauses.push(`(
      ${searchableColumns(tab).map((c) => `CAST(${c} AS TEXT) ILIKE $${idx}`).join(' OR ')}
    )`);
    params.push(`%${query.q}%`);
    idx++;
  }
  if (query.type && tab === 'assets') {
    clauses.push(`type = $${idx}`);
    params.push(query.type);
    idx++;
  }
  if (query.status) {
    clauses.push(`status = $${idx}`);
    params.push(query.status);
    idx++;
  }
  if (query.severity && tab === 'findings') {
    clauses.push(`severity = $${idx}`);
    params.push(query.severity);
    idx++;
  }
  if (query.method && tab === 'endpoints') {
    clauses.push(`method = $${idx}`);
    params.push(query.method);
    idx++;
  }

  return { clause: clauses.join(' AND '), params };
}

function searchableColumns(tab) {
  const map = {
    assets: ['asset', 'type', 'status', 'notes'],
    endpoints: ['method', 'path', 'parameters', 'auth_required', 'response_type', 'notes'],
    findings: ['title', 'severity', 'category', 'endpoint', 'status', 'evidence'],
  };
  return map[tab] || [];
}

function upsertFields(tab, body) {
  const allowed = {
    assets: ['asset', 'type', 'status', 'discovered_at', 'notes'],
    endpoints: ['method', 'path', 'parameters', 'auth_required', 'response_type', 'notes'],
    findings: ['title', 'severity', 'category', 'endpoint', 'status', 'evidence'],
  };
  const cols = allowed[tab] || [];
  const fields = {};
  for (const c of cols) {
    if (body[c] !== undefined) fields[c] = body[c];
  }
  return fields;
}

// ──────────────────────────────────────────────
// Health
// ──────────────────────────────────────────────

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', service: 'research', database: 'connected' });
  } catch (err) {
    res.status(503).json({ status: 'error', service: 'research', database: 'disconnected' });
  }
});

// ──────────────────────────────────────────────
// Notes (single row per user) — MUST precede /:tab routes
// ──────────────────────────────────────────────

app.get('/api/research/notes', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT content, updated_at FROM research.notes WHERE user_id = $1',
      [req.user.id]
    );
    res.json({
      user_id: req.user.id,
      content: result.rows.length ? result.rows[0].content : '',
      updated_at: result.rows.length ? result.rows[0].updated_at : null,
    });
  } catch (err) {
    console.error('Get notes error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.put('/api/research/notes', requireAuth, async (req, res) => {
  try {
    const { content } = req.body;
    if (content === undefined) {
      return res.status(400).json({ error: 'content is required' });
    }

    await pool.query(
      `INSERT INTO research.notes (user_id, content, created_at, updated_at)
       VALUES ($1, $2, NOW(), NOW())
       ON CONFLICT (user_id) DO UPDATE SET
         content = EXCLUDED.content,
         updated_at = NOW()`,
      [req.user.id, content]
    );

    res.json({ message: 'Notes saved', user_id: req.user.id });
  } catch (err) {
    console.error('Put notes error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Export / Import — MUST precede /:tab routes
// ──────────────────────────────────────────────

app.get('/api/research/export', requireAuth, async (req, res) => {
  try {
    const data = { user_id: req.user.id, notes: {}, assets: [], endpoints: [], findings: [] };
    const notesResult = await pool.query(
      'SELECT content FROM research.notes WHERE user_id = $1',
      [req.user.id]
    );
    data.notes = notesResult.rows.length ? { content: notesResult.rows[0].content } : {};

    for (const tab of TABS) {
      const result = await pool.query(
        `SELECT * FROM research.${tab} WHERE user_id = $1 ORDER BY created_at`,
        [req.user.id]
      );
      data[tab] = result.rows;
    }

    res.json(data);
  } catch (err) {
    console.error('Export error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/research/import', requireAuth, async (req, res) => {
  try {
    const { notes } = req.body || {};

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      if (notes && notes.content !== undefined) {
        await client.query(
          `INSERT INTO research.notes (user_id, content, created_at, updated_at)
           VALUES ($1, $2, NOW(), NOW())
           ON CONFLICT (user_id) DO UPDATE SET
             content = EXCLUDED.content,
             updated_at = NOW()`,
          [req.user.id, notes.content]
        );
      }

      for (const tab of TABS) {
        const rows = Array.isArray(req.body[tab]) ? req.body[tab] : [];
        if (rows.length > 500) {
          await client.query('ROLLBACK');
          return res.status(400).json({ error: `Too many rows for ${tab} (max 500)` });
        }
        for (const row of rows) {
          const fields = upsertFields(tab, row);
          const cols = ['user_id', ...Object.keys(fields)];
          const vals = [req.user.id, ...Object.values(fields)];
          const placeholders = vals.map((_, i) => `$${i + 1}`).join(', ');
          await client.query(
            `INSERT INTO research.${tab} (${cols.join(', ')})
             VALUES (${placeholders})`,
            vals
          );
        }
      }

      await client.query('COMMIT');
      res.json({ message: 'Imported', user_id: req.user.id });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Import error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Tab CRUD (assets, endpoints, findings)
// ──────────────────────────────────────────────

app.get('/api/research/:tab', requireAuth, async (req, res) => {
  try {
    const { tab } = req.params;
    if (!TABS.includes(tab)) {
      return res.status(400).json({ error: 'Unknown tab' });
    }

    const { clause, params } = filterClause(tab, { ...req.query, userId: req.user.id });
    const limit = Math.max(1, Math.min(parseInt(req.query.limit, 10) || 100, 500));
    const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
    params.push(limit, offset);

    const result = await pool.query(
      `SELECT * FROM research.${tab}
       WHERE ${clause}
       ORDER BY created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    res.json({ tab, user_id: req.user.id, count: result.rows.length, rows: result.rows });
  } catch (err) {
    console.error(`List ${req.params.tab} error:`, err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/research/:tab', requireAuth, async (req, res) => {
  try {
    const { tab } = req.params;
    if (!TABS.includes(tab)) {
      return res.status(400).json({ error: 'Unknown tab' });
    }

    const fields = upsertFields(tab, req.body);
    const cols = ['user_id', ...Object.keys(fields)];
    const vals = [req.user.id, ...Object.values(fields)];
    const placeholders = vals.map((_, i) => `$${i + 1}`).join(', ');

    const result = await pool.query(
      `INSERT INTO research.${tab} (${cols.join(', ')})
       VALUES (${placeholders})
       RETURNING *`,
      vals
    );

    res.status(201).json({ tab, row: result.rows[0] });
  } catch (err) {
    console.error(`Create ${req.params.tab} error:`, err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.put('/api/research/:tab/:id', requireAuth, async (req, res) => {
  try {
    const { tab, id } = req.params;
    if (!TABS.includes(tab)) {
      return res.status(400).json({ error: 'Unknown tab' });
    }

    const fields = upsertFields(tab, req.body);
    const keys = Object.keys(fields);
    if (keys.length === 0) {
      return res.status(400).json({ error: 'No fields to update' });
    }

    const setClause = keys.map((c, i) => `${c} = $${i + 2}`).join(', ');
    const vals = [id, req.user.id, ...Object.values(fields)];

    const result = await pool.query(
      `UPDATE research.${tab}
       SET ${setClause}
       WHERE id = $1 AND user_id = $2
       RETURNING *`,
      vals
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Row not found or not owned by you' });
    }

    res.json({ tab, row: result.rows[0] });
  } catch (err) {
    console.error(`Update ${req.params.tab} error:`, err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.delete('/api/research/:tab/:id', requireAuth, async (req, res) => {
  try {
    const { tab, id } = req.params;
    if (!TABS.includes(tab)) {
      return res.status(400).json({ error: 'Unknown tab' });
    }

    const result = await pool.query(
      `DELETE FROM research.${tab} WHERE id = $1 AND user_id = $2 RETURNING id`,
      [id, req.user.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Row not found or not owned by you' });
    }

    res.json({ message: 'Deleted' });
  } catch (err) {
    console.error(`Delete ${req.params.tab} error:`, err);
    res.status(500).json({ error: 'Internal server error' });
  }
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

initDB()
  .then(() => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Research Workspace running on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to initialise database:', err);
    process.exit(1);
  });

module.exports = { app };
