const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3013;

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

app.use(rateLimiter()); // global: 100 requests/minute per IP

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

function ownsAddress(user, address) {
  return user && (user.role === 'admin' || user.email === address);
}

function messageBelongsTo(user, message) {
  if (!user || !message) return false;
  if (user.role === 'admin') return true;
  if (user.email === message.from_address) return true;
  const recipients = Array.isArray(message.to_addresses) ? message.to_addresses : [];
  return recipients.includes(user.email);
}

// ──────────────────────────────────────────────
// Health
// ──────────────────────────────────────────────

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', service: 'mail', database: 'connected' });
  } catch (err) {
    res.status(503).json({ status: 'error', service: 'mail', database: 'disconnected' });
  }
});

// ──────────────────────────────────────────────
// Send Email (simulated)
// ──────────────────────────────────────────────

app.post('/send', requireAuth, async (req, res) => {
  try {
    const { to, from, subject, text, html } = req.body;

    if (!to || !from || !subject) {
      return res.status(400).json({ error: 'to, from, and subject are required' });
    }

    if (!ownsAddress(req.user, from)) {
      return res.status(403).json({ error: 'Cannot send on behalf of another address' });
    }

    const recipients = Array.isArray(to) ? to : [to];

    const result = await pool.query(
      `INSERT INTO mail.mail_messages (from_address, to_addresses, subject, body_text, body_html)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, from_address, to_addresses, subject, created_at`,
      [from, recipients, subject, text || null, html || null]
    );

    res.status(201).json({ message: result.rows[0] });
  } catch (err) {
    console.error('Send email error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Get Mailbox
// ──────────────────────────────────────────────

app.get('/mailbox/:address', requireAuth, async (req, res) => {
  try {
    const address = req.params.address;

    if (!ownsAddress(req.user, address)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const limit = Math.max(1, Math.min(parseInt(req.query.limit, 10) || 50, 200));

    const result = await pool.query(
      `SELECT id, from_address, to_addresses, subject, is_read, created_at
       FROM mail.mail_messages
       WHERE $1 = ANY(to_addresses) OR from_address = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [address, limit]
    );

    res.json({ address, count: result.rows.length, messages: result.rows });
  } catch (err) {
    console.error('Get mailbox error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Get Single Email
// ──────────────────────────────────────────────

app.get('/email/:id', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, from_address, to_addresses, subject, body_text, body_html, is_read, created_at
       FROM mail.mail_messages WHERE id = $1`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Email not found' });
    }

    const message = result.rows[0];
    if (!messageBelongsTo(req.user, message)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    await pool.query('UPDATE mail.mail_messages SET is_read = true WHERE id = $1', [req.params.id]);

    res.json({ message });
  } catch (err) {
    console.error('Get email error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Delete Email
// ──────────────────────────────────────────────

app.delete('/email/:id', requireAuth, async (req, res) => {
  try {
    const existing = await pool.query(
      `SELECT id, from_address, to_addresses FROM mail.mail_messages WHERE id = $1`,
      [req.params.id]
    );

    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Email not found' });
    }

    if (!messageBelongsTo(req.user, existing.rows[0])) {
      return res.status(403).json({ error: 'Access denied' });
    }

    await pool.query('DELETE FROM mail.mail_messages WHERE id = $1 RETURNING id', [req.params.id]);

    res.json({ message: 'Email deleted' });
  } catch (err) {
    console.error('Delete email error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Start
// ──────────────────────────────────────────────

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Mail service running on port ${PORT}`);
});
