const express = require('express');
const crypto = require('crypto');
const { Pool } = require('pg');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3012;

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
      return res.status(400).json({ error: 'Only captured payments can be refunded' });
    }

    const refundId = `ref_${crypto.randomBytes(16).toString('hex')}`;
    const finalAmount = refundAmount || payment.amount;

    const result = await pool.query(
      `UPDATE payments.payment_records
       SET status = 'refunded', refund_id = $2, refund_amount = $3, updated_at = NOW()
       WHERE id = $1
       RETURNING id, amount, currency, status, refund_id, refund_amount, updated_at`,
      [req.params.id, refundId, finalAmount]
    );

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

    const secret = crypto.randomBytes(24).toString('hex');

    const result = await pool.query(
      `INSERT INTO payments.webhook_subscriptions (url, events, secret)
       VALUES ($1, $2, $3)
       RETURNING id, url, events, created_at`,
      [url, events || ['*'], secret]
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
       VALUES ($1, $2, $3, $4, 'delivered')`,
      [webhook_id, event || 'test.event', JSON.stringify(payload || {}), deliveryId]
    );

    try {
      const response = await fetch(webhook.url, {
        method: 'POST',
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

      await pool.query(
        `UPDATE payments.webhook_deliveries SET status_code = $1 WHERE delivery_id = $2`,
        [response.status, deliveryId]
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

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Payments service running on port ${PORT}`);
});
