const express = require('express');
const { Pool } = require('pg');

const app = express();
const PORT = process.env.PORT || 3007;

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'bugboundaries',
  user: process.env.DB_USER || 'bbadmin',
  password: process.env.DB_PASSWORD || 'bbadmin_secret_2024',
});

app.use(express.json());

// Health check
app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', service: 'lab-engine', database: 'connected' });
  } catch (err) {
    res.status(503).json({ status: 'error', service: 'lab-engine', database: 'disconnected' });
  }
});

// Event ingestion
app.post('/events', async (req, res) => {
  try {
    const { event_type, source_service, user_id, payload } = req.body;

    if (!event_type) {
      return res.status(400).json({ error: 'event_type is required' });
    }

    const result = await pool.query(
      `INSERT INTO lab_events (event_type, source_service, user_id, payload)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [event_type, source_service, user_id, payload ? JSON.stringify(payload) : null]
    );

    res.status(201).json({ event: result.rows[0] });
  } catch (err) {
    console.error('Event ingestion error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// List events
app.get('/events', async (req, res) => {
  try {
    const { type, limit = 50, offset = 0 } = req.query;

    let query = 'SELECT * FROM lab_events';
    const params = [];

    if (type) {
      query += ' WHERE event_type = $1';
      params.push(type);
    }

    query += ' ORDER BY created_at DESC';
    params.push(parseInt(limit));

    const idx = params.length;
    query += ` LIMIT $${idx}`;
    params.push(parseInt(offset));
    query += ` OFFSET $${params.length}`;

    const result = await pool.query(query, params);
    res.json({ events: result.rows });
  } catch (err) {
    console.error('List events error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Challenge progress
app.get('/challenges', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM lab_challenges WHERE is_active = true ORDER BY difficulty, name'
    );
    res.json({ challenges: result.rows });
  } catch (err) {
    console.error('List challenges error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Lab Engine running on port ${PORT}`);
});
