const express = require('express');
const crypto = require('crypto');
const { Pool } = require('pg');
const cors = require('cors');
const dns = require('dns/promises');
const net = require('net');

const app = express();
const PORT = process.env.PORT || 3012;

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
// SSRF guard for outbound webhook deliveries
// ──────────────────────────────────────────────

const ALLOWED_WEBHOOK_HOSTS = (process.env.ALLOWED_WEBHOOK_HOSTS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// Hostnames that are explicit internal lab services and are therefore allowed
// to resolve to private Docker-network addresses.
const INTERNAL_LAB_HOSTS = (process.env.INTERNAL_LAB_HOSTS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

function ipv4ToNumber(ip) {
  return ip.split('.').reduce((acc, octet) => acc * 256 + Number(octet), 0);
}

function isInIpv4Range(ip, start, end) {
  const value = ipv4ToNumber(ip);
  return value >= ipv4ToNumber(start) && value <= ipv4ToNumber(end);
}

function isPrivateOrReserved(ip) {
  if (net.isIPv4(ip)) {
    const ranges = [
      ['0.0.0.0', '0.255.255.255'],
      ['10.0.0.0', '10.255.255.255'],
      ['100.64.0.0', '100.127.255.255'],
      ['127.0.0.0', '127.255.255.255'],
      ['169.254.0.0', '169.254.255.255'],
      ['172.16.0.0', '172.31.255.255'],
      ['192.0.0.0', '192.0.0.255'],
      ['192.0.2.0', '192.0.2.255'],
      ['192.168.0.0', '192.168.255.255'],
      ['198.18.0.0', '198.19.255.255'],
      ['224.0.0.0', '239.255.255.255'],
      ['240.0.0.0', '255.255.255.254'],
    ];
    return ranges.some(([start, end]) => isInIpv4Range(ip, start, end));
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1' || lower === '0:0:0:0:0:0:0:0' || lower === '0:0:0:0:0:0:0:1') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // fc00::/7
    if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) return true; // fe80::/10
    if (lower.startsWith('::ffff:')) {
      return isPrivateOrReserved(lower.slice('::ffff:'.length));
    }
    return false;
  }
  return true;
}

async function validateWebhookUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Invalid webhook URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// webhook URLs are allowed');
  }
  if (!parsed.hostname) {
    throw new Error('Webhook URL must include a hostname');
  }

  if (
    !ALLOWED_WEBHOOK_HOSTS.includes(parsed.hostname) &&
    !ALLOWED_WEBHOOK_HOSTS.includes(`${parsed.hostname}:${parsed.port || ''}`)
  ) {
    throw new Error('Webhook destination is not in the allowed list');
  }

  const isInternalLab = INTERNAL_LAB_HOSTS.includes(parsed.hostname);

  let addresses;
  try {
    addresses = await dns.lookup(parsed.hostname, { all: true });
  } catch {
    throw new Error('Unable to resolve webhook destination');
  }
  if (!addresses || addresses.length === 0) {
    throw new Error('Webhook destination resolved to no address');
  }

  for (const { address } of addresses) {
    if (isPrivateOrReserved(address) && !isInternalLab) {
      throw new Error(`Webhook destination resolves to a restricted address: ${address}`);
    }
  }

  return parsed;
}

// ──────────────────────────────────────────────
// Health
// ──────────────────────────────────────────────

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', service: 'payments', database: 'connected' });
  } catch (err) {
    res.status(503).json({ status: 'error', service: 'payments', database: 'disconnected' });
  }
});

// ──────────────────────────────────────────────
// Create Payment
// ──────────────────────────────────────────────

app.post('/payments', async (req, res) => {
  try {
    const { amount, currency, method, description, metadata } = req.body;

    if (!amount || amount <= 0) {
      return res.status(400).json({ error: 'Amount must be positive' });
    }

    const transactionId = `txn_${crypto.randomBytes(16).toString('hex')}`;

    const result = await pool.query(
      `INSERT INTO payments.payment_records (amount, currency, method, status, transaction_id, description, metadata)
       VALUES ($1, $2, $3, 'pending', $4, $5, $6)
       RETURNING id, amount, currency, status, transaction_id, description, created_at`,
      [amount, currency || 'USD', method || 'card', transactionId, description || null, metadata ? JSON.stringify(metadata) : null]
    );

    res.status(201).json({ payment: result.rows[0] });
  } catch (err) {
    console.error('Create payment error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Authorize Payment
// ──────────────────────────────────────────────

app.post('/payments/:id/authorize', async (req, res) => {
  try {
    const result = await pool.query(
      `UPDATE payments.payment_records SET status = 'authorized', updated_at = NOW()
       WHERE id = $1 AND status = 'pending'
       RETURNING id, amount, currency, status, transaction_id, updated_at`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Payment not found or already processed' });
    }

    res.json({ payment: result.rows[0] });
  } catch (err) {
    console.error('Authorize payment error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Capture Payment
// ──────────────────────────────────────────────

app.post('/payments/:id/capture', async (req, res) => {
  try {
    const result = await pool.query(
      `UPDATE payments.payment_records SET status = 'captured', updated_at = NOW()
       WHERE id = $1 AND status = 'authorized'
       RETURNING id, amount, currency, status, transaction_id, updated_at`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Payment not found or not authorized' });
    }

    res.json({ payment: result.rows[0] });
  } catch (err) {
    console.error('Capture payment error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Refund Payment
// ──────────────────────────────────────────────

app.post('/payments/:id/refund', async (req, res) => {
  try {
    const { amount: refundAmount } = req.body;

    const existing = await pool.query(
      'SELECT * FROM payments.payment_records WHERE id = $1',
      [req.params.id]
    );

    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Payment not found' });
    }

    const payment = existing.rows[0];
    if (payment.status !== 'captured') {
      return res.status(409).json({ error: 'Only captured payments can be refunded' });
    }

    const maxAmount = Number(payment.amount);
    const finalAmount = refundAmount === undefined || refundAmount === null
      ? maxAmount
      : Number(refundAmount);

    if (!Number.isFinite(finalAmount) || finalAmount <= 0 || finalAmount > maxAmount) {
      return res.status(400).json({ error: 'Refund amount must be positive and cannot exceed payment amount' });
    }

    const refundId = `ref_${crypto.randomBytes(16).toString('hex')}`;

    // Atomic state transition prevents concurrent duplicate refunds.
    const result = await pool.query(
      `UPDATE payments.payment_records
       SET status = 'refunded', refund_id = $2, refund_amount = $3, updated_at = NOW()
       WHERE id = $1 AND status = 'captured'
       RETURNING id, amount, currency, status, refund_id, refund_amount, updated_at`,
      [req.params.id, refundId, finalAmount]
    );

    if (result.rows.length === 0) {
      return res.status(409).json({ error: 'Payment has already been refunded or is not captured' });
    }

    res.json({ payment: result.rows[0] });
  } catch (err) {
    console.error('Refund payment error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Get Payment Status
// ──────────────────────────────────────────────

app.get('/payments/:id', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, amount, currency, method, status, transaction_id,
              description, refund_id, refund_amount, metadata, created_at, updated_at
       FROM payments.payment_records WHERE id = $1`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Payment not found' });
    }

    res.json({ payment: result.rows[0] });
  } catch (err) {
    console.error('Get payment error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Webhooks
// ──────────────────────────────────────────────

app.post('/webhooks', async (req, res) => {
  try {
    const { url, events } = req.body;

    if (!url) {
      return res.status(400).json({ error: 'Webhook URL is required' });
    }

    let parsedUrl;
    try {
      parsedUrl = await validateWebhookUrl(url);
    } catch (valErr) {
      return res.status(400).json({ error: valErr.message });
    }

    const secret = crypto.randomBytes(24).toString('hex');

    const result = await pool.query(
      `INSERT INTO payments.webhook_subscriptions (url, events, secret)
       VALUES ($1, $2, $3)
       RETURNING id, url, events, created_at`,
      [parsedUrl.href, events || ['*'], secret]
    );

    res.status(201).json({ webhook: result.rows[0], secret });
  } catch (err) {
    console.error('Create webhook error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Trigger Webhook (for testing)
// ──────────────────────────────────────────────

app.post('/webhooks/trigger', async (req, res) => {
  try {
    const { webhook_id, event, payload } = req.body;

    const result = await pool.query(
      'SELECT * FROM payments.webhook_subscriptions WHERE id = $1',
      [webhook_id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Webhook not found' });
    }

    const webhook = result.rows[0];
    const deliveryId = crypto.randomBytes(16).toString('hex');

    await pool.query(
      `INSERT INTO payments.webhook_deliveries (webhook_id, event, payload, delivery_id, status)
       VALUES ($1, $2, $3, $4, 'pending')`,
      [webhook_id, event || 'test.event', JSON.stringify(payload || {}), deliveryId]
    );

    // Re-validate the destination at delivery time (defense in depth).
    let parsedUrl;
    try {
      parsedUrl = await validateWebhookUrl(webhook.url);
    } catch (valErr) {
      await pool.query(
        `UPDATE payments.webhook_deliveries SET status = 'failed', error = $1 WHERE delivery_id = $2`,
        [valErr.message, deliveryId]
      );
      return res.status(400).json({ error: valErr.message });
    }

    try {
      const response = await fetch(parsedUrl.href, {
        method: 'POST',
        redirect: 'manual', // do not follow redirects; each hop must be explicitly allowed
        headers: {
          'Content-Type': 'application/json',
          'X-Webhook-Secret': webhook.secret,
          'X-Webhook-Event': event || 'test.event',
          'X-Webhook-Delivery': deliveryId,
        },
        body: JSON.stringify({
          event: event || 'test.event',
          delivery_id: deliveryId,
          data: payload || {},
          timestamp: new Date().toISOString(),
        }),
      });

      if (response.status >= 300 && response.status < 400) {
        throw new Error(`Redirects are not allowed (received ${response.status})`);
      }

      const finalStatus = response.ok ? 'delivered' : 'failed';
      await pool.query(
        `UPDATE payments.webhook_deliveries SET status = $1, status_code = $2 WHERE delivery_id = $3`,
        [finalStatus, response.status, deliveryId]
      );
    } catch (fetchErr) {
      await pool.query(
        `UPDATE payments.webhook_deliveries SET status = 'failed', error = $1 WHERE delivery_id = $2`,
        [fetchErr.message, deliveryId]
      );
    }

    res.json({ delivery_id: deliveryId, status: 'triggered' });
  } catch (err) {
    console.error('Trigger webhook error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Start
// ──────────────────────────────────────────────

// Exported for testing; server only starts when run directly.
module.exports = { app, isPrivateOrReserved, validateWebhookUrl };

if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Payments service running on port ${PORT}`);
  });
}
