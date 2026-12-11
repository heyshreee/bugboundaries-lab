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
  password: process.env.DB_PASSWORD,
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
// Rate limiting (fixed-window, in-memory, per IP)
// ──────────────────────────────────────────────

const rateLimitWindows = new Map();
function rateLimiter(windowMs = 60 * 1000, max = 100) {
  return (req, res, next) => {
    const key = (req.headers['x-forwarded-for'] || req.ip || 'unknown')
      .split(',')[0]
      .trim();
    const now = Date.now();
    let record = rateLimitWindows.get(key);
    if (!record || now - record.start > windowMs) {
      record = { count: 0, start: now };
      rateLimitWindows.set(key, record);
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

// Dangerous extensions that must never be stored/served by this service.
const DANGEROUS_EXTENSIONS = new Set([
  'php', 'phtml', 'phar', 'jsp', 'jspx', 'asp', 'aspx', 'ashx',
  'exe', 'dll', 'sh', 'bash', 'cgi', 'py', 'rb', 'pl',
]);

function fileExtension(filename) {
  const idx = filename.lastIndexOf('.');
  return idx === -1 ? '' : filename.slice(idx + 1).toLowerCase();
}

function isDangerousFile(file) {
  const ext = fileExtension(file.originalname);
  if (DANGEROUS_EXTENSIONS.has(ext)) {
    return true;
  }
  const dangerousMime = /^\/(x-)?(php|jsp|asp|exe|sh|cgi|python|ruby|perl)/i.test(
    file.mimetype || ''
  );
  return dangerousMime;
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

async function requireAuth(req, res, next) {
  const user = await getUserFromSession(req);
  if (!user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  req.user = user;
  next();
}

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

app.post('/objects', requireAuth, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file provided' });
    }

    if (isDangerousFile(req.file)) {
      return res.status(400).json({ error: 'File type not allowed' });
    }

    const { originalname, mimetype, size, filename } = req.file;

    const result = await pool.query(
      `INSERT INTO storage.storage_objects (original_name, stored_name, mime_type, size, file_path, user_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, original_name, mime_type, size, created_at`,
      [originalname, filename, mimetype, size, path.join(UPLOAD_DIR, filename), req.user.id]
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

app.get('/objects/:id', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, original_name, mime_type, size, created_at
       FROM storage.storage_objects WHERE id = $1 AND user_id = $2`,
      [req.params.id, req.user.id]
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

app.get('/download/:id', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT original_name, mime_type, file_path
       FROM storage.storage_objects WHERE id = $1 AND user_id = $2`,
      [req.params.id, req.user.id]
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

app.get('/preview/:id', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT original_name, mime_type, file_path
       FROM storage.storage_objects WHERE id = $1 AND user_id = $2`,
      [req.params.id, req.user.id]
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

app.delete('/objects/:id', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `DELETE FROM storage.storage_objects WHERE id = $1 AND user_id = $2
       RETURNING id, file_path`,
      [req.params.id, req.user.id]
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
