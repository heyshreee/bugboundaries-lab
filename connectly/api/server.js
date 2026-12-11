const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
const session = require('express-session');
const crypto = require('crypto');

const app = express();
const PORT = 3020;

const IDENTITY_SERVICE = process.env.IDENTITY_SERVICE || 'http://identity:3001';

const pool = new Pool({
  host: process.env.DB_HOST || 'postgres',
  port: parseInt(process.env.DB_PORT || '5432'),
  database: process.env.DB_NAME || 'bugboundaries',
  user: process.env.DB_USER || 'bbadmin',
  password: process.env.DB_PASSWORD,
  max: 20,
  idleTimeoutMillis: 30000,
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

app.use(session({
  name: 'connectly.sid',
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

// Helper: get current user via identity service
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
  } catch {
    return null;
  }
}

function authRequired(req, res, next) {
  getCurrentUser(req).then(user => {
    if (!user) return res.status(401).json({ error: 'Authentication required' });
    req.user = user;
    next();
  });
}

function authOptional(req, res, next) {
  getCurrentUser(req).then(user => {
    req.user = user;
    next();
  });
}

// ─── Health ──────────────────────────────────────────────────────────
app.get('/health', async (req, res) => {
  try {
    const dbResult = await pool.query('SELECT NOW()');
    res.json({ status: 'ok', service: 'connectly-api', db: 'connected', time: dbResult.rows[0].now });
  } catch (err) {
    res.status(503).json({ status: 'error', service: 'connectly-api', db: 'disconnected', error: err.message });
  }
});

// ─── Auth proxy (to identity service) ────────────────────────────────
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

// ─── Posts ───────────────────────────────────────────────────────────
app.get('/api/posts', authOptional, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit) || 20));
    const offset = (page - 1) * limit;
    const search = req.query.search || '';

    let query, params;

    if (search) {
      query = `
        SELECT p.*, u.username, u.display_name, u.avatar_url
        FROM connectly.posts p
        JOIN public.users u ON p.user_id = u.id
        WHERE p.is_public = true AND (p.content ILIKE $1 OR u.username ILIKE $1)
        ORDER BY p.created_at DESC
        LIMIT $2 OFFSET $3
      `;
      params = [`%${search}%`, limit, offset];
    } else if (req.user) {
      query = `
        SELECT p.*, u.username, u.display_name, u.avatar_url
        FROM connectly.posts p
        JOIN public.users u ON p.user_id = u.id
        WHERE p.is_public = true
           OR p.user_id = $1
           OR p.user_id IN (SELECT following_id FROM connectly.follows WHERE follower_id = $1)
        ORDER BY p.created_at DESC
        LIMIT $2 OFFSET $3
      `;
      params = [req.user.id, limit, offset];
    } else {
      query = `
        SELECT p.*, u.username, u.display_name, u.avatar_url
        FROM connectly.posts p
        JOIN public.users u ON p.user_id = u.id
        WHERE p.is_public = true
        ORDER BY p.created_at DESC
        LIMIT $1 OFFSET $2
      `;
      params = [limit, offset];
    }

    const result = await pool.query(query, params);

    let countQuery = 'SELECT COUNT(*) FROM connectly.posts WHERE is_public = true';
    let countParams = [];
    if (search) {
      countQuery = `
        SELECT COUNT(*) FROM connectly.posts p
        JOIN public.users u ON p.user_id = u.id
        WHERE p.is_public = true AND (p.content ILIKE $1 OR u.username ILIKE $1)
      `;
      countParams = [`%${search}%`];
    }
    const countResult = await pool.query(countQuery, countParams);
    const total = parseInt(countResult.rows[0].count);

    res.json({ posts: result.rows, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (err) {
    console.error('GET /api/posts error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/posts', authRequired, async (req, res) => {
  try {
    const { content, media_url, is_public } = req.body;
    if (!content || !content.trim()) return res.status(400).json({ error: 'Content is required' });

    const result = await pool.query(
      `INSERT INTO connectly.posts (user_id, content, media_url, is_public)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [req.user.id, content.trim(), media_url || null, is_public !== false]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /api/posts error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/posts/:id', authOptional, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT p.*, u.username, u.display_name, u.avatar_url
       FROM connectly.posts p
       JOIN public.users u ON p.user_id = u.id
       WHERE p.id = $1`,
      [req.params.id]
    );

    if (result.rows.length === 0) return res.status(404).json({ error: 'Post not found' });

    const post = result.rows[0];
    if (!post.is_public && (!req.user || (req.user.id !== post.user_id))) {
      return res.status(403).json({ error: 'Access denied' });
    }

    res.json(post);
  } catch (err) {
    console.error('GET /api/posts/:id error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.put('/api/posts/:id', authRequired, async (req, res) => {
  try {
    const existing = await pool.query('SELECT * FROM connectly.posts WHERE id = $1', [req.params.id]);
    if (existing.rows.length === 0) return res.status(404).json({ error: 'Post not found' });
    if (existing.rows[0].user_id !== req.user.id) return res.status(403).json({ error: 'Not your post' });

    const { content, media_url, is_public } = req.body;
    const result = await pool.query(
      `UPDATE connectly.posts
       SET content = COALESCE($1, content), media_url = COALESCE($2, media_url),
           is_public = COALESCE($3, is_public), updated_at = NOW()
       WHERE id = $4 RETURNING *`,
      [content || null, media_url !== undefined ? media_url : null, is_public !== undefined ? is_public : null, req.params.id]
    );

    res.json(result.rows[0]);
  } catch (err) {
    console.error('PUT /api/posts/:id error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.delete('/api/posts/:id', authRequired, async (req, res) => {
  try {
    const existing = await pool.query('SELECT * FROM connectly.posts WHERE id = $1', [req.params.id]);
    if (existing.rows.length === 0) return res.status(404).json({ error: 'Post not found' });
    if (existing.rows[0].user_id !== req.user.id) return res.status(403).json({ error: 'Not your post' });

    await pool.query('DELETE FROM connectly.comments WHERE post_id = $1', [req.params.id]);
    await pool.query('DELETE FROM connectly.posts WHERE id = $1', [req.params.id]);

    res.json({ message: 'Post deleted' });
  } catch (err) {
    console.error('DELETE /api/posts/:id error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ─── Comments ────────────────────────────────────────────────────────
app.get('/api/posts/:id/comments', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT c.*, u.username, u.display_name, u.avatar_url
       FROM connectly.comments c
       JOIN public.users u ON c.user_id = u.id
       WHERE c.post_id = $1
       ORDER BY c.created_at ASC`,
      [req.params.id]
    );

    res.json({ comments: result.rows });
  } catch (err) {
    console.error('GET /api/posts/:id/comments error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/posts/:id/comments', authRequired, async (req, res) => {
  try {
    const { content } = req.body;
    if (!content || !content.trim()) return res.status(400).json({ error: 'Content is required' });

    const postCheck = await pool.query('SELECT * FROM connectly.posts WHERE id = $1', [req.params.id]);
    if (postCheck.rows.length === 0) return res.status(404).json({ error: 'Post not found' });

    const result = await pool.query(
      `INSERT INTO connectly.comments (post_id, user_id, content) VALUES ($1, $2, $3) RETURNING *`,
      [req.params.id, req.user.id, content.trim()]
    );

    // Create notification for post owner
    const post = postCheck.rows[0];
    if (post.user_id !== req.user.id) {
      await pool.query(
        `INSERT INTO connectly.notifications (user_id, type, reference_id, content)
         VALUES ($1, 'comment', $2, $3)`,
        [post.user_id, req.params.id, `${req.user.username} commented on your post`]
      );
    }

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /api/posts/:id/comments error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ─── Follow / Unfollow ──────────────────────────────────────────────
app.post('/api/users/:id/follow', authRequired, async (req, res) => {
  try {
    const targetId = req.params.id;
    if (targetId === req.user.id) return res.status(400).json({ error: 'Cannot follow yourself' });

    const userCheck = await pool.query('SELECT id FROM public.users WHERE id = $1', [targetId]);
    if (userCheck.rows.length === 0) return res.status(404).json({ error: 'User not found' });

    const existing = await pool.query(
      'SELECT * FROM connectly.follows WHERE follower_id = $1 AND following_id = $2',
      [req.user.id, targetId]
    );
    if (existing.rows.length > 0) return res.status(409).json({ error: 'Already following' });

    const result = await pool.query(
      'INSERT INTO connectly.follows (follower_id, following_id) VALUES ($1, $2) RETURNING *',
      [req.user.id, targetId]
    );

    // Notification
    await pool.query(
      `INSERT INTO connectly.notifications (user_id, type, reference_id, content)
       VALUES ($1, 'follow', $2, $3)`,
      [targetId, req.user.id, `${req.user.username} started following you`]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /api/users/:id/follow error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.delete('/api/users/:id/follow', authRequired, async (req, res) => {
  try {
    const result = await pool.query(
      'DELETE FROM connectly.follows WHERE follower_id = $1 AND following_id = $2',
      [req.user.id, req.params.id]
    );

    if (result.rowCount === 0) return res.status(404).json({ error: 'Follow relationship not found' });
    res.json({ message: 'Unfollowed' });
  } catch (err) {
    console.error('DELETE /api/users/:id/follow error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ─── User profiles ──────────────────────────────────────────────────
app.get('/api/users/:id', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, username, display_name, avatar_url, bio, created_at
       FROM public.users WHERE id = $1`,
      [req.params.id]
    );

    if (result.rows.length === 0) return res.status(404).json({ error: 'User not found' });

    const user = result.rows[0];

    const followerCount = await pool.query(
      'SELECT COUNT(*) FROM connectly.follows WHERE following_id = $1', [req.params.id]
    );
    const followingCount = await pool.query(
      'SELECT COUNT(*) FROM connectly.follows WHERE follower_id = $1', [req.params.id]
    );
    const postCount = await pool.query(
      'SELECT COUNT(*) FROM connectly.posts WHERE user_id = $1 AND is_public = true', [req.params.id]
    );

    user.followers_count = parseInt(followerCount.rows[0].count);
    user.following_count = parseInt(followingCount.rows[0].count);
    user.posts_count = parseInt(postCount.rows[0].count);

    res.json(user);
  } catch (err) {
    console.error('GET /api/users/:id error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/users/:id/posts', authOptional, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(50, parseInt(req.query.limit) || 20);
    const offset = (page - 1) * limit;

    const result = await pool.query(
      `SELECT p.*, u.username, u.display_name, u.avatar_url
       FROM connectly.posts p
       JOIN public.users u ON p.user_id = u.id
       WHERE p.user_id = $1
         AND (p.is_public = true OR (req.user IS NOT NULL AND p.user_id = $2))
       ORDER BY p.created_at DESC
       LIMIT $3 OFFSET $4`,
      [req.params.id, req.user ? req.user.id : null, limit, offset]
    );

    res.json({ posts: result.rows });
  } catch (err) {
    console.error('GET /api/users/:id/posts error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ─── Search ──────────────────────────────────────────────────────────
app.get('/api/search', authOptional, async (req, res) => {
  try {
    const q = req.query.q || '';
    if (!q.trim()) return res.json({ posts: [], users: [] });

    const posts = await pool.query(
      `SELECT p.*, u.username, u.display_name, u.avatar_url
       FROM connectly.posts p
       JOIN public.users u ON p.user_id = u.id
       WHERE p.is_public = true AND p.content ILIKE $1
       ORDER BY p.created_at DESC LIMIT 20`,
      [`%${q}%`]
    );

    const users = await pool.query(
      `SELECT id, username, display_name, avatar_url, bio
       FROM public.users
       WHERE username ILIKE $1 OR display_name ILIKE $1
       LIMIT 20`,
      [`%${q}%`]
    );

    res.json({ posts: posts.rows, users: users.rows });
  } catch (err) {
    console.error('GET /api/search error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ─── Messages ────────────────────────────────────────────────────────
app.post('/api/messages', authRequired, async (req, res) => {
  try {
    const { receiver_id, content } = req.body;
    if (!receiver_id || !content || !content.trim()) {
      return res.status(400).json({ error: 'receiver_id and content are required' });
    }
    if (receiver_id === req.user.id) return res.status(400).json({ error: 'Cannot message yourself' });

    const userCheck = await pool.query('SELECT id, username FROM public.users WHERE id = $1', [receiver_id]);
    if (userCheck.rows.length === 0) return res.status(404).json({ error: 'User not found' });

    const result = await pool.query(
      `INSERT INTO connectly.messages (sender_id, receiver_id, content)
       VALUES ($1, $2, $3) RETURNING *`,
      [req.user.id, receiver_id, content.trim()]
    );

    // Notification
    await pool.query(
      `INSERT INTO connectly.notifications (user_id, type, reference_id, content)
       VALUES ($1, 'message', $2, $3)`,
      [receiver_id, req.user.id, `${req.user.username} sent you a message`]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /api/messages error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/messages', authRequired, async (req, res) => {
  try {
    const result = await pool.query(
      `WITH latest_messages AS (
        SELECT DISTINCT ON (
          CASE WHEN sender_id = $1 THEN receiver_id ELSE sender_id END
        )
        id, sender_id, receiver_id, content, is_read, created_at,
        CASE WHEN sender_id = $1 THEN receiver_id ELSE sender_id END AS other_user_id
        FROM connectly.messages
        WHERE sender_id = $1 OR receiver_id = $1
        ORDER BY other_user_id, created_at DESC
      )
      SELECT lm.*, u.username, u.display_name, u.avatar_url
      FROM latest_messages lm
      JOIN public.users u ON u.id = lm.other_user_id
      ORDER BY lm.created_at DESC`,
      [req.user.id]
    );

    res.json({ conversations: result.rows });
  } catch (err) {
    console.error('GET /api/messages error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/messages/:userId', authRequired, async (req, res) => {
  try {
    const otherId = req.params.userId;

    const result = await pool.query(
      `SELECT m.*, u.username, u.display_name
       FROM connectly.messages m
       JOIN public.users u ON m.sender_id = u.id
       WHERE (m.sender_id = $1 AND m.receiver_id = $2)
          OR (m.sender_id = $2 AND m.receiver_id = $1)
       ORDER BY m.created_at ASC`,
      [req.user.id, otherId]
    );

    // Mark messages as read
    await pool.query(
      `UPDATE connectly.messages SET is_read = true
       WHERE sender_id = $1 AND receiver_id = $2 AND is_read = false`,
      [otherId, req.user.id]
    );

    res.json({ messages: result.rows });
  } catch (err) {
    console.error('GET /api/messages/:userId error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ─── Notifications ──────────────────────────────────────────────────
app.get('/api/notifications', authRequired, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT * FROM connectly.notifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [req.user.id]
    );

    const unreadCount = await pool.query(
      'SELECT COUNT(*) FROM connectly.notifications WHERE user_id = $1 AND is_read = false',
      [req.user.id]
    );

    res.json({ notifications: result.rows, unread_count: parseInt(unreadCount.rows[0].count) });
  } catch (err) {
    console.error('GET /api/notifications error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ─── Frontend serving ──────────────────────────────────────────────
const path = require('path');
const frontendDir = path.join(__dirname, '..', 'frontend');
app.use(express.static(path.join(frontendDir, 'build')));
app.get('*', (req, res) => {
  res.sendFile(path.join(frontendDir, 'build', 'index.html'));
});

// ─── Schema init ────────────────────────────────────────────────────
async function initSchema() {
  const client = await pool.connect();
  try {
    await client.query('CREATE SCHEMA IF NOT EXISTS connectly');
    await client.query(`
      CREATE TABLE IF NOT EXISTS connectly.posts (
        id SERIAL PRIMARY KEY,
        user_id UUID NOT NULL REFERENCES users(id),
        content TEXT NOT NULL,
        media_url VARCHAR(500),
        is_public BOOLEAN DEFAULT true,
        likes_count INTEGER DEFAULT 0,
        comments_count INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS connectly.comments (
        id SERIAL PRIMARY KEY,
        post_id INTEGER REFERENCES connectly.posts(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id),
        content TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS connectly.follows (
        id SERIAL PRIMARY KEY,
        follower_id UUID NOT NULL REFERENCES users(id),
        following_id UUID NOT NULL REFERENCES users(id),
        created_at TIMESTAMP DEFAULT NOW(),
        UNIQUE(follower_id, following_id)
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS connectly.notifications (
        id SERIAL PRIMARY KEY,
        user_id UUID NOT NULL REFERENCES users(id),
        type VARCHAR(50) NOT NULL,
        reference_id INTEGER,
        content TEXT,
        is_read BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS connectly.messages (
        id SERIAL PRIMARY KEY,
        sender_id UUID NOT NULL REFERENCES users(id),
        receiver_id UUID NOT NULL REFERENCES users(id),
        content TEXT NOT NULL,
        is_read BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
  } finally {
    client.release();
  }
}

// ─── Start server ────────────────────────────────────────────────────
initSchema().then(() => {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Connectly API running on port ${PORT}`);
    console.log(`Identity service: ${IDENTITY_SERVICE}`);
  });
}).catch(err => {
  console.error('Schema init failed:', err);
  process.exit(1);
});
