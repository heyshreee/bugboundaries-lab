const express = require('express');
const crypto = require('crypto');
const { Pool } = require('pg');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3014;
const IDENTITY_URL = process.env.IDENTITY_URL || 'http://identity:3001';

// Service-to-service authentication token. Required for machine-to-machine calls.
// Never committed; provided via INTERNAL_SERVICE_TOKEN environment variable.
const INTERNAL_SERVICE_TOKEN = process.env.INTERNAL_SERVICE_TOKEN || '';

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'bugboundaries',
  user: process.env.DB_USER || 'bbadmin',
  password: process.env.DB_PASSWORD,
});

// ──────────────────────────────────────────────
// CORS — explicit origin allowlist
// ──────────────────────────────────────────────

const allowedOrigins = (process.env.CORS_ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow non-browser requests (curl, internal tooling) with no Origin header.
      if (!origin) {
        return callback(null, true);
      }
      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Not allowed by CORS: ${origin}`));
    },
    credentials: true,
  })
);

app.use(express.json());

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

// ──────────────────────────────────────────────
// Auth helpers
// ──────────────────────────────────────────────

function getBearerToken(req) {
  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1] : null;
}

function hasValidServiceToken(req) {
  if (!INTERNAL_SERVICE_TOKEN) return false;
  const token = getBearerToken(req) || req.headers['x-internal-token'] || '';
  const expectedBuf = Buffer.from(INTERNAL_SERVICE_TOKEN, 'utf8');
  const actualBuf = Buffer.from(String(token), 'utf8');
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function requireServiceAuth(req, res, next) {
  if (!INTERNAL_SERVICE_TOKEN) {
    return res
      .status(500)
      .json({ error: 'Internal service token not configured' });
  }
  if (!hasValidServiceToken(req)) {
    return res.status(401).json({ error: 'Service authentication required' });
  }
  req.serviceAuth = true;
  next();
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

async function requireUserAuth(req, res, next) {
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
  if (req.serviceAuth) {
    return next();
  }
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

function requireAuth(req, res, next) {
  // Accept either a verified service token or an authenticated user session.
  if (hasValidServiceToken(req)) {
    req.serviceAuth = true;
    return next();
  }
  return requireUserAuth(req, res, next);
}

// ──────────────────────────────────────────────
// Health (public)
// ──────────────────────────────────────────────

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', service: 'internal-api', database: 'connected' });
  } catch (err) {
    res.status(503).json({ status: 'error', service: 'internal-api', database: 'disconnected' });
  }
});

// ──────────────────────────────────────────────
// Users (internal) — admin only
// ──────────────────────────────────────────────

app.get('/api/users', requireUserAuth, requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, email, username, display_name, role, is_active, is_verified, created_at
       FROM users ORDER BY created_at DESC`
    );
    res.json({ users: result.rows });
  } catch (err) {
    console.error('List users error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/users/:id', requireUserAuth, requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, email, username, display_name, role, is_active, is_verified,
              avatar_url, bio, created_at, updated_at
       FROM users WHERE id = $1`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ user: result.rows[0] });
  } catch (err) {
    console.error('Get user error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Organizations (internal) — service or admin
// ──────────────────────────────────────────────

app.get('/api/organizations', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT o.id, o.name, o.slug, o.description, o.logo_url,
              o.created_at, u.username as owner_username
       FROM organizations o
       LEFT JOIN users u ON u.id = o.owner_id
       ORDER BY o.created_at DESC`
    );
    res.json({ organizations: result.rows });
  } catch (err) {
    console.error('List orgs error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// System Reports — service or admin
// ──────────────────────────────────────────────

app.get('/api/reports', requireAuth, async (req, res) => {
  try {
    const [users, orgs, products, orders, tickets, files] = await Promise.all([
      pool.query('SELECT COUNT(*) as count FROM users'),
      pool.query('SELECT COUNT(*) as count FROM organizations'),
      pool.query('SELECT COUNT(*) as count FROM products'),
      pool.query('SELECT COUNT(*) as count FROM orders'),
      pool.query('SELECT COUNT(*) as count FROM tickets'),
      pool.query('SELECT COUNT(*) as count FROM files'),
    ]);

    res.json({
      report: {
        generated_at: new Date().toISOString(),
        counts: {
          users: parseInt(users.rows[0].count),
          organizations: parseInt(orgs.rows[0].count),
          products: parseInt(products.rows[0].count),
          orders: parseInt(orders.rows[0].count),
          tickets: parseInt(tickets.rows[0].count),
          files: parseInt(files.rows[0].count),
        },
      },
    });
  } catch (err) {
    console.error('Reports error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// System Config — admin only. Never exposes DB credentials or secrets.
// ──────────────────────────────────────────────

app.get('/api/config', requireUserAuth, requireAdmin, async (req, res) => {
  try {
    res.json({
      config: {
        app_name: 'BugBoundaries Lab',
        version: '0.2.0',
        environment: process.env.NODE_ENV || 'development',
        services: {
          identity: 'http://identity:3001',
          shop_api: 'http://shop-api:3002',
          portal: 'http://portal:3004',
          research: 'http://research:3005',
          admin: 'http://admin:3006',
          lab_engine: 'http://lab-engine:3007',
          oauth: 'http://oauth:3010',
          storage: 'http://storage:3011',
          payments: 'http://payments:3012',
          mail: 'http://mail:3013',
          internal_api: 'http://internal-api:3014',
          connectly_api: 'http://connectly-api:3020',
          eduspace_api: 'http://eduspace-api:3021',
          helpdesk_api: 'http://helpdesk-api:3022',
        },
        features: {
          mfa_enabled: false,
          rate_limiting: true,
          audit_logging: true,
        },
      },
    });
  } catch (err) {
    console.error('Config error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Service Status — service or admin
// ──────────────────────────────────────────────

app.get('/api/service-status', requireAuth, async (req, res) => {
  const services = [
    { name: 'identity', port: 3001 },
    { name: 'shop-api', port: 3002 },
    { name: 'portal', port: 3004 },
    { name: 'research', port: 3005 },
    { name: 'admin', port: 3006 },
    { name: 'lab-engine', port: 3007 },
    { name: 'oauth', port: 3010 },
    { name: 'storage', port: 3011 },
    { name: 'payments', port: 3012 },
    { name: 'mail', port: 3013 },
    { name: 'internal-api', port: 3014 },
    { name: 'connectly-api', port: 3020 },
    { name: 'eduspace-api', port: 3021 },
    { name: 'helpdesk-api', port: 3022 },
  ];

  const results = await Promise.all(
    services.map(async (svc) => {
      try {
        const response = await fetch(`http://${svc.name}:${svc.port}/health`, {
          signal: AbortSignal.timeout(3000),
        });
        const data = await response.json();
        return { ...svc, status: 'up', details: data };
      } catch (err) {
        return { ...svc, status: 'down', error: 'service unreachable' };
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
// Audit Log — admin only
// ──────────────────────────────────────────────

app.get('/api/audit-log', requireUserAuth, requireAdmin, async (req, res) => {
  try {
    const limit = Math.max(1, Math.min(parseInt(req.query.limit, 10) || 100, 500));

    const result = await pool.query(
      `SELECT id, event_type, source_service, user_id, payload, created_at
       FROM lab_events
       ORDER BY created_at DESC
       LIMIT $1`,
      [limit]
    );

    res.json({ count: result.rows.length, entries: result.rows });
  } catch (err) {
    console.error('Audit log error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Start
// ──────────────────────────────────────────────

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Internal API service running on port ${PORT}`);
});
