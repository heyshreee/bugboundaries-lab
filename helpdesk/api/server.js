const express = require('express');
const session = require('express-session');
const multer = require('multer');
const { Pool } = require('pg');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3022;

const IDENTITY_SERVICE = process.env.IDENTITY_SERVICE || process.env.IDENTITY_URL || 'http://identity:3001';
const STORAGE_SERVICE = process.env.STORAGE_URL || 'http://storage:3011';

// Database
const pool = new Pool({
  host: process.env.DB_HOST || 'postgres',
  port: parseInt(process.env.DB_PORT || '5432'),
  database: process.env.DB_NAME || 'bugboundaries',
  user: process.env.DB_USER || 'bbadmin',
  password: process.env.DB_PASSWORD,
  max: 20,
  idleTimeoutMillis: 30000,
});

// Middleware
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
app.use(express.urlencoded({ extended: true }));
app.use(session({
  name: 'helpdesk.sid',
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.SESSION_COOKIE_SECURE === 'true',
    maxAge: 24 * 60 * 60 * 1000,
    sameSite: 'lax',
  },
}));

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
app.use('/auth/', rateLimiter(60 * 1000, 20)); // stricter on auth endpoints

// ──────────────────────────────────────────────
// CSRF protection (double-submit via session)
// ──────────────────────────────────────────────

function csrfProtection(req, res, next) {
  const stateChanging = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
  if (!stateChanging) {
    return next();
  }
  const token = req.headers['x-csrf-token'] || req.body._csrf;
  if (!token || !req.session.csrfToken || token !== req.session.csrfToken) {
    return res.status(403).json({ error: 'Invalid or missing CSRF token' });
  }
  next();
}

app.use(csrfProtection);

app.get('/csrf-token', (req, res) => {
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(16).toString('hex');
  }
  res.json({ csrfToken: req.session.csrfToken });
});

// Attachment upload middleware (memory storage, forwarded to storage service)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
});

// ──────────────────────────────────────────────
// Auth helpers (identity service resolution)
// ──────────────────────────────────────────────

const AGENT_ROLES = ['admin', 'agent', 'support'];

function isAgent(user) {
  return user && (AGENT_ROLES.includes(user.role));
}

async function getCurrentUser(req) {
  const sessionCookie = req.headers.cookie;
  if (!sessionCookie) return null;
  try {
    const resp = await fetch(`${IDENTITY_SERVICE}/auth/me`, {
      method: 'GET',
      headers: { Cookie: sessionCookie },
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    return data.user || null;
  } catch (err) {
    return null;
  }
}

function authRequired(req, res, next) {
  getCurrentUser(req).then(user => {
    if (!user) return res.status(401).json({ error: 'Authentication required' });
    req.user = user;
    next();
  }).catch(() => res.status(500).json({ error: 'Internal server error' }));
}

function authOptional(req, res, next) {
  getCurrentUser(req).then(user => {
    req.user = user;
    next();
  }).catch(() => {
    req.user = null;
    next();
  });
}

function agentRequired(req, res, next) {
  authRequired(req, res, () => {
    if (!isAgent(req.user)) {
      return res.status(403).json({ error: 'Agent access required' });
    }
    next();
  });
}

// ──────────────────────────────────────────────
// Health
// ──────────────────────────────────────────────

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', service: 'helpdesk-api', database: 'connected' });
  } catch (err) {
    res.status(503).json({ status: 'error', service: 'helpdesk-api', database: 'disconnected' });
  }
});

// ──────────────────────────────────────────────
// Auth proxy (to identity service)
// ──────────────────────────────────────────────

app.post('/auth/register', async (req, res) => {
  try {
    const resp = await fetch(`${IDENTITY_SERVICE}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req.body),
    });
    const data = await resp.json();
    if (resp.headers.get('set-cookie')) {
      res.setHeader('set-cookie', resp.headers.get('set-cookie'));
    }
    res.status(resp.status).json(data);
  } catch (err) {
    res.status(502).json({ error: 'Identity service unavailable', details: 'identity service unavailable' });
  }
});

app.post('/auth/login', async (req, res) => {
  try {
    const resp = await fetch(`${IDENTITY_SERVICE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req.body),
    });
    const data = await resp.json();
    if (resp.headers.get('set-cookie')) {
      res.setHeader('set-cookie', resp.headers.get('set-cookie'));
    }
    res.status(resp.status).json(data);
  } catch (err) {
    res.status(502).json({ error: 'Identity service unavailable', details: 'identity service unavailable' });
  }
});

app.post('/auth/logout', async (req, res) => {
  try {
    const sessionCookie = req.headers.cookie || '';
    const resp = await fetch(`${IDENTITY_SERVICE}/auth/logout`, {
      method: 'POST',
      headers: { Cookie: sessionCookie },
    });
    const data = await resp.json();
    if (resp.headers.get('set-cookie')) {
      res.setHeader('set-cookie', resp.headers.get('set-cookie'));
    }
    res.status(resp.status).json(data);
  } catch (err) {
    res.status(502).json({ error: 'Identity service unavailable', details: 'identity service unavailable' });
  }
});

app.get('/auth/me', async (req, res) => {
  try {
    const sessionCookie = req.headers.cookie || '';
    const resp = await fetch(`${IDENTITY_SERVICE}/auth/me`, {
      method: 'GET',
      headers: { Cookie: sessionCookie },
    });
    const data = await resp.json();
    res.status(resp.status).json(data);
  } catch (err) {
    res.status(502).json({ error: 'Identity service unavailable', details: 'identity service unavailable' });
  }
});

// ──────────────────────────────────────────────
// Tickets
// ──────────────────────────────────────────────

// List tickets - customer sees own, agent sees all
app.get('/api/tickets', authOptional, async (req, res) => {
  try {
    const { status, priority, category, search } = req.query;

    let query = `
      SELECT t.*, c.username as customer_name, c.display_name as customer_display_name,
             a.username as agent_name,
             (SELECT COUNT(*) FROM helpdesk.messages m
              WHERE m.ticket_id = t.id AND (m.is_internal = false OR $1::boolean)) as message_count
      FROM helpdesk.tickets t
      LEFT JOIN public.users c ON t.customer_id = c.id
      LEFT JOIN public.users a ON t.agent_id = a.id
      WHERE 1=1
    `;
    const params = [req.user ? isAgent(req.user) : false];
    let paramCount = 1;

    if (!req.user || !isAgent(req.user)) {
      paramCount++;
      query += ` AND t.customer_id = $${paramCount}`;
      params.push(req.user ? req.user.id : null);
    }

    if (status) {
      paramCount++;
      query += ` AND t.status = $${paramCount}`;
      params.push(status);
    }
    if (priority) {
      paramCount++;
      query += ` AND t.priority = $${paramCount}`;
      params.push(priority);
    }
    if (category) {
      paramCount++;
      query += ` AND t.category = $${paramCount}`;
      params.push(category);
    }
    if (search) {
      paramCount++;
      query += ` AND (t.subject ILIKE $${paramCount} OR t.body ILIKE $${paramCount})`;
      params.push(`%${search}%`);
    }

    query += ' ORDER BY t.created_at DESC';

    const result = await pool.query(query, params);
    res.json({ tickets: result.rows });
  } catch (err) {
    console.error('List tickets error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Create ticket
app.post('/api/tickets', authRequired, async (req, res) => {
  try {
    const { subject, body, category, priority } = req.body;

    if (!subject || !body) {
      return res.status(400).json({ error: 'Subject and body are required' });
    }

    const result = await pool.query(
      `INSERT INTO helpdesk.tickets (customer_id, subject, body, category, priority, status)
       VALUES ($1, $2, $3, $4, $5, 'open')
       RETURNING *`,
      [req.user.id, subject, body, category || null, priority || 'normal']
    );

    const ticket = result.rows[0];

    // Seed the first message with the customer's original body
    await pool.query(
      `INSERT INTO helpdesk.messages (ticket_id, user_id, body, message_type, is_internal)
       VALUES ($1, $2, $3, 'customer_comment', false)`,
      [ticket.id, req.user.id, body]
    );

    res.status(201).json({ ticket });
  } catch (err) {
    console.error('Create ticket error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get ticket with messages
app.get('/api/tickets/:id', authRequired, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT t.*, c.username as customer_name, c.display_name as customer_display_name,
              a.username as agent_name, a.display_name as agent_display_name
       FROM helpdesk.tickets t
       LEFT JOIN public.users c ON t.customer_id = c.id
       LEFT JOIN public.users a ON t.agent_id = a.id
       WHERE t.id = $1`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    const ticket = result.rows[0];

    if (ticket.customer_id !== req.user.id && !isAgent(req.user)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const messagesResult = await pool.query(
      `SELECT m.*, u.username, u.display_name
       FROM helpdesk.messages m
       JOIN public.users u ON m.user_id = u.id
       WHERE m.ticket_id = $1
         AND (m.is_internal = false OR $2::boolean)
       ORDER BY m.created_at ASC`,
      [req.params.id, isAgent(req.user)]
    );

    const attachmentsResult = await pool.query(
      `SELECT a.* FROM helpdesk.attachments a
       WHERE a.ticket_id = $1
       ORDER BY a.created_at ASC`,
      [req.params.id]
    );

    res.json({
      ticket,
      messages: messagesResult.rows,
      attachments: attachmentsResult.rows,
    });
  } catch (err) {
    console.error('Get ticket error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Update ticket (agent only)
app.put('/api/tickets/:id', agentRequired, async (req, res) => {
  try {
    const { status, priority, assigned_to, category } = req.body;

    const existing = await pool.query(
      'SELECT * FROM helpdesk.tickets WHERE id = $1',
      [req.params.id]
    );

    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    const result = await pool.query(
      `UPDATE helpdesk.tickets
       SET status = COALESCE($1, status),
           priority = COALESCE($2, priority),
           assigned_to = COALESCE($3, assigned_to),
           category = COALESCE($4, category),
           updated_at = NOW()
       WHERE id = $5
       RETURNING *`,
      [status || null, priority || null, assigned_to || null, category || null, req.params.id]
    );

    res.json({ ticket: result.rows[0] });
  } catch (err) {
    console.error('Update ticket error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// List messages for a ticket
app.get('/api/tickets/:id/messages', authRequired, async (req, res) => {
  try {
    const ticketResult = await pool.query(
      'SELECT * FROM helpdesk.tickets WHERE id = $1',
      [req.params.id]
    );

    if (ticketResult.rows.length === 0) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    const ticket = ticketResult.rows[0];

    if (ticket.customer_id !== req.user.id && !isAgent(req.user)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const result = await pool.query(
      `SELECT m.*, u.username, u.display_name
       FROM helpdesk.messages m
       JOIN public.users u ON m.user_id = u.id
       WHERE m.ticket_id = $1
         AND (m.is_internal = false OR $2::boolean)
       ORDER BY m.created_at ASC`,
      [req.params.id, isAgent(req.user)]
    );

    res.json({ messages: result.rows });
  } catch (err) {
    console.error('List messages error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Add message to a ticket
app.post('/api/tickets/:id/messages', authRequired, async (req, res) => {
  try {
    const { body, message_type, is_internal } = req.body;

    if (!body) {
      return res.status(400).json({ error: 'Message body is required' });
    }

    const ticketResult = await pool.query(
      'SELECT * FROM helpdesk.tickets WHERE id = $1',
      [req.params.id]
    );

    if (ticketResult.rows.length === 0) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    const ticket = ticketResult.rows[0];
    const isAgentUser = isAgent(req.user);

    // Only the ticket owner or an agent can post messages
    if (ticket.customer_id !== req.user.id && !isAgentUser) {
      return res.status(403).json({ error: 'Access denied' });
    }

    let mtype = message_type;
    if (!mtype) {
      mtype = isAgentUser ? 'agent_reply' : 'customer_comment';
    }

    let internal = false;
    if (is_internal === true || is_internal === 'true' || mtype === 'internal_note') {
      // Only agents may create internal notes
      if (!isAgentUser) {
        return res.status(403).json({ error: 'Only agents can create internal notes' });
      }
      internal = true;
    }

    const result = await pool.query(
      `INSERT INTO helpdesk.messages (ticket_id, user_id, body, message_type, is_internal)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [req.params.id, req.user.id, body, mtype, internal]
    );

    const message = result.rows[0];

    // Process inline attachments if provided
    const attachments = req.body.attachments || [];
    const createdAttachments = [];
    for (const att of attachments) {
      if (!att.filename || !att.data) continue;
      try {
        const buffer = Buffer.from(att.data, 'base64');
        const mimetype = att.content_type || 'application/octet-stream';
        const object = await uploadToStorage(
          buffer,
          mimetype,
          att.filename,
          req.user.id,
          req.headers.cookie
        );
        const attResult = await pool.query(
          `INSERT INTO helpdesk.attachments (ticket_id, message_id, file_id, filename)
           VALUES ($1, $2, $3, $4)
           RETURNING *`,
          [req.params.id, message.id, object.id, att.filename]
        );
        createdAttachments.push(attResult.rows[0]);
      } catch (attErr) {
        console.error('Failed to attach file:', att.filename, attErr.message);
      }
    }

    await pool.query('UPDATE helpdesk.tickets SET updated_at = NOW() WHERE id = $1', [req.params.id]);

    res.status(201).json({ message, attachments: createdAttachments });
  } catch (err) {
    console.error('Add message error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Attachments (proxy to storage service)
// ──────────────────────────────────────────────

async function uploadToStorage(buffer, mimetype, originalname, userId, cookie) {
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mimetype }), originalname);

  const resp = await fetch(`${STORAGE_SERVICE}/objects`, {
    method: 'POST',
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: form,
  });

  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data.error || 'Storage upload failed');
  }
  return data.object;
}

async function checkTicketAccess(ticketId, user) {
  const result = await pool.query('SELECT * FROM helpdesk.tickets WHERE id = $1', [ticketId]);
  if (result.rows.length === 0) return { error: 'Ticket not found', status: 404 };
  const ticket = result.rows[0];
  if (ticket.customer_id !== user.id && !isAgent(user)) {
    return { error: 'Access denied', status: 403 };
  }
  return { ticket };
}

// Legacy multipart upload (kept for backwards compatibility)
app.post('/api/attachments', authRequired, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file provided' });
    }

    const { ticket_id, message_id } = req.body;

    if (ticket_id) {
      const access = await checkTicketAccess(ticket_id, req.user);
      if (access.error) return res.status(access.status).json({ error: access.error });
    }

    const object = await uploadToStorage(
      req.file.buffer,
      req.file.mimetype,
      req.file.originalname,
      req.user.id,
      req.headers.cookie
    );

    const result = await pool.query(
      `INSERT INTO helpdesk.attachments (ticket_id, message_id, file_id, filename)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [ticket_id || null, message_id || null, object.id, req.file.originalname]
    );

    res.status(201).json({ attachment: result.rows[0], object });
  } catch (err) {
    console.error('Upload attachment error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Upload attachment to a specific ticket (base64 JSON)
app.post('/api/tickets/:id/attachments', authRequired, async (req, res) => {
  try {
    const access = await checkTicketAccess(req.params.id, req.user);
    if (access.error) return res.status(access.status).json({ error: access.error });

    const { filename, content_type, data: base64Data } = req.body;

    if (!filename || !base64Data) {
      return res.status(400).json({ error: 'filename and data (base64) are required' });
    }

    const buffer = Buffer.from(base64Data, 'base64');
    const mimetype = content_type || 'application/octet-stream';

    const object = await uploadToStorage(
      buffer,
      mimetype,
      filename,
      req.user.id,
      req.headers.cookie
    );

    const result = await pool.query(
      `INSERT INTO helpdesk.attachments (ticket_id, file_id, filename)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [req.params.id, object.id, filename]
    );

    res.status(201).json({ attachment: result.rows[0], object });
  } catch (err) {
    console.error('Upload ticket attachment error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// List attachments for a ticket
app.get('/api/tickets/:id/attachments', authRequired, async (req, res) => {
  try {
    const access = await checkTicketAccess(req.params.id, req.user);
    if (access.error) return res.status(access.status).json({ error: access.error });

    const result = await pool.query(
      `SELECT a.* FROM helpdesk.attachments a
       WHERE a.ticket_id = $1
       ORDER BY a.created_at ASC`,
      [req.params.id]
    );

    res.json({ attachments: result.rows });
  } catch (err) {
    console.error('List attachments error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Download an attachment (proxy to storage service)
app.get('/api/attachments/:id/download', authRequired, async (req, res) => {
  try {
    const attResult = await pool.query(
      'SELECT a.*, t.customer_id FROM helpdesk.attachments a JOIN helpdesk.tickets t ON a.ticket_id = t.id WHERE a.id = $1',
      [req.params.id]
    );

    if (attResult.rows.length === 0) {
      return res.status(404).json({ error: 'Attachment not found' });
    }

    const att = attResult.rows[0];
    if (att.customer_id !== req.user.id && !isAgent(req.user)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const resp = await fetch(`${STORAGE_SERVICE}/download/${att.file_id}`);
    if (!resp.ok) {
      return res.status(resp.status).json({ error: 'File not found in storage' });
    }

    res.setHeader('Content-Type', resp.headers.get('content-type') || 'application/octet-stream');
    res.setHeader('Content-Disposition', resp.headers.get('content-disposition') || `attachment; filename="${att.filename}"`);

    const reader = resp.body.getReader();
    const pump = async () => {
      while (true) {
        const { done, value } = await reader.read();
        if (done) { res.end(); return; }
        res.write(Buffer.from(value));
      }
    };
    await pump();
  } catch (err) {
    console.error('Download attachment error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Knowledge Base
// ──────────────────────────────────────────────

app.get('/api/kb', authOptional, async (req, res) => {
  try {
    const { search, category } = req.query;

    let query = `
      SELECT id, title, slug, category, views, created_at, updated_at
      FROM helpdesk.kb_articles
      WHERE 1=1
    `;
    const params = [];
    let paramCount = 0;

    if (search) {
      paramCount++;
      query += ` AND (title ILIKE $${paramCount} OR content ILIKE $${paramCount})`;
      params.push(`%${search}%`);
    }
    if (category) {
      paramCount++;
      query += ` AND category = $${paramCount}`;
      params.push(category);
    }

    query += ' ORDER BY title ASC';

    const result = await pool.query(query, params);
    res.json({ articles: result.rows });
  } catch (err) {
    console.error('List KB error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/kb/:slug', authOptional, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT a.*, u.username as author_name, u.display_name as author_display_name
       FROM helpdesk.kb_articles a
       LEFT JOIN public.users u ON a.author_id = u.id
       WHERE a.slug = $1`,
      [req.params.slug]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Article not found' });
    }

    // Increment view count
    await pool.query(
      'UPDATE helpdesk.kb_articles SET views = views + 1 WHERE id = $1',
      [result.rows[0].id]
    );

    result.rows[0].views = parseInt(result.rows[0].views || 0) + 1;

    res.json({ article: result.rows[0] });
  } catch (err) {
    console.error('Get KB article error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/kb', agentRequired, async (req, res) => {
  try {
    const { title, slug, content, category } = req.body;

    if (!title || !content) {
      return res.status(400).json({ error: 'Title and content are required' });
    }

    const articleSlug = slug || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

    const result = await pool.query(
      `INSERT INTO helpdesk.kb_articles (title, slug, content, category, author_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [title, articleSlug, content, category || 'general', req.user.id]
    );

    res.status(201).json({ article: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'An article with this slug already exists' });
    }
    console.error('Create KB article error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Agents
// ──────────────────────────────────────────────

app.get('/api/agents', authOptional, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, username, display_name, avatar_url, role
       FROM public.users
       WHERE role = ANY($1)
       ORDER BY display_name NULLS LAST, username ASC`,
      [AGENT_ROLES]
    );
    res.json({ agents: result.rows });
  } catch (err) {
    console.error('List agents error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Dashboard (agent only)
// ──────────────────────────────────────────────

app.get('/api/dashboard', agentRequired, async (req, res) => {
  try {
    const totalResult = await pool.query('SELECT COUNT(*) FROM helpdesk.tickets');
    const byStatusResult = await pool.query(
      'SELECT status, COUNT(*)::int as count FROM helpdesk.tickets GROUP BY status'
    );
    const byPriorityResult = await pool.query(
      'SELECT priority, COUNT(*)::int as count FROM helpdesk.tickets GROUP BY priority'
    );
    const openResult = await pool.query(
      "SELECT COUNT(*) FROM helpdesk.tickets WHERE status <> 'resolved' AND status <> 'closed'"
    );
    const unassignedResult = await pool.query(
      'SELECT COUNT(*) FROM helpdesk.tickets WHERE agent_id IS NULL'
    );

    const recentResult = await pool.query(
      `SELECT t.*, c.username as customer_name
       FROM helpdesk.tickets t
       LEFT JOIN public.users c ON t.customer_id = c.id
       ORDER BY t.created_at DESC
       LIMIT 10`
    );

    const agentStatsResult = await pool.query(
      `SELECT a.agent_id, u.username, u.display_name,
              a.tickets_resolved, a.avg_response_time
       FROM helpdesk.agent_stats a
       JOIN public.users u ON a.agent_id = u.id
       ORDER BY a.tickets_resolved DESC
       LIMIT 10`
    );

    // Per-agent assignment counts
    const assignmentResult = await pool.query(
      `SELECT t.agent_id, u.username, COUNT(*)::int as count
       FROM helpdesk.tickets t
       LEFT JOIN public.users u ON t.agent_id = u.id
       GROUP BY t.agent_id, u.username
       ORDER BY count DESC`
    );

    const statusMap = {};
    byStatusResult.rows.forEach(r => { statusMap[r.status] = r.count; });
    const priorityMap = {};
    byPriorityResult.rows.forEach(r => { priorityMap[r.priority] = r.count; });

    res.json({
      totals: {
        total: parseInt(totalResult.rows[0].count),
        open: parseInt(openResult.rows[0].count),
        unassigned: parseInt(unassignedResult.rows[0].count),
      },
      by_status: statusMap,
      by_priority: priorityMap,
      recent_tickets: recentResult.rows,
      agent_stats: agentStatsResult.rows,
      agent_assignments: assignmentResult.rows,
    });
  } catch (err) {
    console.error('Dashboard error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Static files & Frontend routes
// ──────────────────────────────────────────────

const frontendBuild = path.join(__dirname, '..', 'frontend', 'build');
const agentBuild = path.join(__dirname, '..', 'agent', 'build');

// Agent frontend under /agent/
app.use('/agent', express.static(agentBuild));
app.get('/agent', (req, res) => res.sendFile(path.join(agentBuild, 'index.html')));
app.get('/agent/*', (req, res) => res.sendFile(path.join(agentBuild, 'index.html')));

// Customer frontend at /
app.use(express.static(frontendBuild));
app.get('/', (req, res) => res.sendFile(path.join(frontendBuild, 'index.html')));
app.get('*', (req, res, next) => {
  // Skip API and auth routes
  if (req.path.startsWith('/api') || req.path.startsWith('/auth') || req.path.startsWith('/health') || req.path.startsWith('/agent')) {
    return next();
  }
  res.sendFile(path.join(frontendBuild, 'index.html'));
});

// ──────────────────────────────────────────────
// Start
// ──────────────────────────────────────────────

app.listen(PORT, '0.0.0.0', () => {
  console.log(`HelpDesk API running on port ${PORT}`);
  console.log(`Identity service: ${IDENTITY_SERVICE}`);
  console.log(`Storage service: ${STORAGE_SERVICE}`);
});
