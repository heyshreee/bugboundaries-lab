const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3014;

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'bugboundaries',
  user: process.env.DB_USER || 'bbadmin',
  password: process.env.DB_PASSWORD || 'bbadmin_secret_2024',
});

app.use(cors({ origin: true, credentials: true }));
app.use(express.json());

// ──────────────────────────────────────────────
// Health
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
// Users (internal)
// ──────────────────────────────────────────────

app.get('/api/users', async (req, res) => {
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

app.get('/api/users/:id', async (req, res) => {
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
// Organizations (internal)
// ──────────────────────────────────────────────

app.get('/api/organizations', async (req, res) => {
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
// System Reports
// ──────────────────────────────────────────────

app.get('/api/reports', async (req, res) => {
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
// System Config (intentionally exposed)
// ──────────────────────────────────────────────

app.get('/api/config', async (req, res) => {
  try {
    res.json({
      config: {
        app_name: 'BugBoundaries Lab',
        version: '0.2.0',
        environment: process.env.NODE_ENV || 'development',
        database: {
          host: process.env.DB_HOST || 'localhost',
          port: process.env.DB_PORT || 5432,
          database: process.env.DB_NAME || 'bugboundaries',
          user: process.env.DB_USER || 'bbadmin',
        },
        services: {
          identity: 'http://identity:3001',
          oauth: 'http://oauth:3010',
          storage: 'http://storage:3011',
          payments: 'http://payments:3012',
          mail: 'http://mail:3013',
          internal_api: 'http://internal-api:3014',
          admin: 'http://admin:3015',
          portal: 'http://portal:3016',
          shop: 'http://shop:3017',
          helpdesk: 'http://helpdesk:3018',
          eduspace: 'http://eduspace:3019',
          connectly: 'http://connectly:3020',
        },
        features: {
          mfa_enabled: false,
          rate_limiting: false,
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
// Service Status
// ──────────────────────────────────────────────

app.get('/api/service-status', async (req, res) => {
  const services = [
    { name: 'identity', port: 3001 },
    { name: 'oauth', port: 3010 },
    { name: 'storage', port: 3011 },
    { name: 'payments', port: 3012 },
    { name: 'mail', port: 3013 },
    { name: 'internal-api', port: 3014 },
    { name: 'admin', port: 3015 },
    { name: 'portal', port: 3016 },
    { name: 'shop', port: 3017 },
    { name: 'helpdesk', port: 3018 },
    { name: 'eduspace', port: 3019 },
    { name: 'connectly', port: 3020 },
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
        return { ...svc, status: 'down', error: err.message };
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
// Audit Log
// ──────────────────────────────────────────────

app.get('/api/audit-log', async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 100, 500);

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
