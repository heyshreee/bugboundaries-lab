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
      if (allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Not allowed by CORS: ${origin}`));
    },
    credentials: true,
  })
);
app.use(express.json());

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

app.post('/send', async (req, res) => {
  try {
    const { to, from, subject, text, html } = req.body;

    if (!to || !from || !subject) {
      return res.status(400).json({ error: 'to, from, and subject are required' });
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

app.get('/mailbox/:address', async (req, res) => {
  try {
    const address = req.params.address;
    const limit = Math.min(parseInt(req.query.limit) || 50, 200);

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

app.get('/email/:id', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, from_address, to_addresses, subject, body_text, body_html, is_read, created_at
       FROM mail.mail_messages WHERE id = $1`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Email not found' });
    }

    await pool.query('UPDATE mail.mail_messages SET is_read = true WHERE id = $1', [req.params.id]);

    res.json({ message: result.rows[0] });
  } catch (err) {
    console.error('Get email error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Delete Email
// ──────────────────────────────────────────────

app.delete('/email/:id', async (req, res) => {
  try {
    const result = await pool.query(
      `DELETE FROM mail.mail_messages WHERE id = $1 RETURNING id`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Email not found' });
    }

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
