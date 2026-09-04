const express = require('express');
const multer = require('multer');
const { Pool } = require('pg');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3011;
const UPLOAD_DIR = process.env.UPLOAD_DIR || '/data/uploads';

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'bugboundaries',
  user: process.env.DB_USER || 'bbadmin',
  password: process.env.DB_PASSWORD || 'bbadmin_secret_2024',
});

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (!fs.existsSync(UPLOAD_DIR)) {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    }
    cb(null, UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const ext = path.extname(file.originalname);
    cb(null, `${unique}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 },
});

app.use(cors({ origin: true, credentials: true }));
app.use(express.json());

// ──────────────────────────────────────────────
// Health
// ──────────────────────────────────────────────

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', service: 'storage', database: 'connected' });
  } catch (err) {
    res.status(503).json({ status: 'error', service: 'storage', database: 'disconnected' });
  }
});

// ──────────────────────────────────────────────
// Upload file
// ──────────────────────────────────────────────

app.post('/objects', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file provided' });
    }

    const { originalname, mimetype, size, filename } = req.file;

    const result = await pool.query(
      `INSERT INTO storage.storage_objects (original_name, stored_name, mime_type, size, file_path, user_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, original_name, mime_type, size, created_at`,
      [originalname, filename, mimetype, size, path.join(UPLOAD_DIR, filename), req.body.user_id || null]
    );

    res.status(201).json({ object: result.rows[0] });
  } catch (err) {
    console.error('Upload error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Get file metadata
// ──────────────────────────────────────────────

app.get('/objects/:id', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, original_name, mime_type, size, created_at
       FROM storage.storage_objects WHERE id = $1`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'File not found' });
    }

    res.json({ object: result.rows[0] });
  } catch (err) {
    console.error('Get object error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Download file
// ──────────────────────────────────────────────

app.get('/download/:id', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT original_name, mime_type, file_path
       FROM storage.storage_objects WHERE id = $1`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'File not found' });
    }

    const file = result.rows[0];
    if (!fs.existsSync(file.file_path)) {
      return res.status(404).json({ error: 'File not found on disk' });
    }

    res.setHeader('Content-Type', file.mime_type);
    res.setHeader('Content-Disposition', `attachment; filename="${file.original_name}"`);
    fs.createReadStream(file.file_path).pipe(res);
  } catch (err) {
    console.error('Download error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Preview file
// ──────────────────────────────────────────────

app.get('/preview/:id', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT original_name, mime_type, file_path
       FROM storage.storage_objects WHERE id = $1`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'File not found' });
    }

    const file = result.rows[0];
    if (!fs.existsSync(file.file_path)) {
      return res.status(404).json({ error: 'File not found on disk' });
    }

    res.setHeader('Content-Type', file.mime_type);
    res.setHeader('Content-Disposition', `inline; filename="${file.original_name}"`);
    fs.createReadStream(file.file_path).pipe(res);
  } catch (err) {
    console.error('Preview error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Delete file
// ──────────────────────────────────────────────

app.delete('/objects/:id', async (req, res) => {
  try {
    const result = await pool.query(
      `DELETE FROM storage.storage_objects WHERE id = $1
       RETURNING id, file_path`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'File not found' });
    }

    const filePath = result.rows[0].file_path;
    if (filePath && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }

    res.json({ message: 'File deleted' });
  } catch (err) {
    console.error('Delete error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Start
// ──────────────────────────────────────────────

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Storage service running on port ${PORT}`);
});
