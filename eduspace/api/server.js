const express = require('express');
const path = require('path');
const { Pool } = require('pg');
const cors = require('cors');
const session = require('express-session');
const crypto = require('crypto');

const app = express();
const PORT = 3021;

const frontendDir = path.join(__dirname, '..', 'frontend', 'build');

const pool = new Pool({
  host: process.env.DB_HOST || 'postgres',
  port: parseInt(process.env.DB_PORT || '5432', 10),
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
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: process.env.SESSION_COOKIE_SECURE === 'true',
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 24 * 60 * 60 * 1000,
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

const IDENTITY_SERVICE = process.env.IDENTITY_SERVICE || process.env.IDENTITY_URL || 'http://identity:3001';

const requireAuth = (req, res, next) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  next();
};

const requireRole = (...roles) => (req, res, next) => {
  if (!req.session.userRole || !roles.includes(req.session.userRole)) {
    return res.status(403).json({ error: 'Insufficient permissions' });
  }
  next();
};

async function querySchema(text, params) {
  const client = await pool.connect();
  try {
    await client.query('SET search_path TO eduspace');
    return await client.query(text, params);
  } finally {
    client.release();
  }
}

async function initSchema() {
  try {
    const client = await pool.connect();
    try {
      await client.query('CREATE SCHEMA IF NOT EXISTS eduspace');
    } finally {
      client.release();
    }
    await querySchema(`
      CREATE TABLE IF NOT EXISTS courses (
        id SERIAL PRIMARY KEY,
        instructor_id INTEGER NOT NULL,
        title VARCHAR(255) NOT NULL,
        slug VARCHAR(255) NOT NULL UNIQUE,
        description TEXT DEFAULT '',
        level VARCHAR(50) DEFAULT 'beginner',
        max_students INTEGER DEFAULT 30,
        is_published BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS enrollments (
        id SERIAL PRIMARY KEY,
        course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
        student_id INTEGER NOT NULL,
        enrolled_at TIMESTAMP DEFAULT NOW(),
        status VARCHAR(20) DEFAULT 'active',
        UNIQUE(course_id, student_id)
      );
      CREATE TABLE IF NOT EXISTS assignments (
        id SERIAL PRIMARY KEY,
        course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
        title VARCHAR(255) NOT NULL,
        description TEXT DEFAULT '',
        due_date TIMESTAMP,
        max_score INTEGER DEFAULT 100,
        created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS submissions (
        id SERIAL PRIMARY KEY,
        assignment_id INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
        student_id INTEGER NOT NULL,
        content TEXT DEFAULT '',
        file_url VARCHAR(500),
        submitted_at TIMESTAMP DEFAULT NOW(),
        grade INTEGER,
        graded_at TIMESTAMP,
        graded_by INTEGER,
        feedback TEXT DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS grades (
        id SERIAL PRIMARY KEY,
        student_id INTEGER NOT NULL,
        course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
        assignment_id INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
        score INTEGER NOT NULL,
        graded_at TIMESTAMP DEFAULT NOW()
      );
    `);
    console.log('EduSpace schema initialized');
  } catch (err) {
    console.error('Schema init error:', err.message);
  }
}

// Health
app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'healthy', service: 'eduspace', version: '0.2.0' });
  } catch (err) {
    res.status(503).json({ status: 'unhealthy', error: 'service unavailable' });
  }
});

// Auth proxy
app.post('/auth/register', async (req, res) => {
  try {
    const resp = await fetch(`${IDENTITY_SERVICE}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req.body),
    });
    const data = await resp.json();
    if (resp.ok) {
      req.session.userId = data.user.id;
      req.session.userRole = data.user.role;
      req.session.userEmail = data.user.email;
    }
    res.status(resp.status).json(data);
  } catch (err) {
    res.status(502).json({ error: 'Identity service unavailable' });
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
    if (resp.ok) {
      req.session.userId = data.user.id;
      req.session.userRole = data.user.role;
      req.session.userEmail = data.user.email;
    }
    res.status(resp.status).json(data);
  } catch (err) {
    res.status(502).json({ error: 'Identity service unavailable' });
  }
});

app.post('/auth/logout', (req, res) => {
  req.session.destroy(() => {
    res.json({ message: 'Logged out' });
  });
});

app.get('/auth/me', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  try {
    const resp = await fetch(`${IDENTITY_SERVICE}/auth/me`, {
      headers: { 'Cookie': `connect.sid=${req.headers.cookie?.split('connect.sid=')[1]?.split(';')[0] || ''}` },
    });
    if (resp.ok) {
      const data = await resp.json();
      return res.json(data);
    }
    res.json({ user: { id: req.session.userId, role: req.session.userRole, email: req.session.userEmail } });
  } catch (err) {
    res.json({ user: { id: req.session.userId, role: req.session.userRole, email: req.session.userEmail } });
  }
});

// Courses
app.get('/api/courses', async (req, res) => {
  try {
    const { level, instructor, search } = req.query;
    let text = 'SELECT * FROM courses WHERE is_published = true';
    const params = [];
    let idx = 1;
    if (level) { text += ` AND level = $${idx++}`; params.push(level); }
    if (instructor) { text += ` AND instructor_id = $${idx++}`; params.push(parseInt(instructor)); }
    if (search) { text += ` AND (title ILIKE $${idx} OR description ILIKE $${idx})`; params.push(`%${search}%`); idx++; }
    text += ' ORDER BY created_at DESC';
    const result = await querySchema(text, params);
    res.json({ courses: result.rows });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/courses', requireAuth, requireRole('teacher', 'admin'), async (req, res) => {
  try {
    const { title, description, level, max_students } = req.body;
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    const result = await querySchema(
      `INSERT INTO courses (instructor_id, title, slug, description, level, max_students, is_published)
       VALUES ($1, $2, $3, $4, $5, $6, true) RETURNING *`,
      [req.session.userId, title, slug, description || '', level || 'beginner', max_students || 30]
    );
    res.status(201).json({ course: result.rows[0] });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/courses/:id', async (req, res) => {
  try {
    const result = await querySchema('SELECT * FROM courses WHERE id = $1', [parseInt(req.params.id)]);
    if (!result.rows.length) return res.status(404).json({ error: 'Course not found' });
    const enrollCount = await querySchema('SELECT COUNT(*) FROM enrollments WHERE course_id = $1 AND status = $2', [parseInt(req.params.id), 'active']);
    res.json({ course: result.rows[0], enrollment_count: parseInt(enrollCount.rows[0].count) });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.put('/api/courses/:id', requireAuth, requireRole('teacher', 'admin'), async (req, res) => {
  try {
    const { title, description, level, max_students, is_published } = req.body;
    const result = await querySchema(
      `UPDATE courses SET title = COALESCE($1, title), description = COALESCE($2, description),
       level = COALESCE($3, level), max_students = COALESCE($4, max_students),
       is_published = COALESCE($5, is_published), updated_at = NOW()
       WHERE id = $6 AND instructor_id = $7 RETURNING *`,
      [title, description, level, max_students, is_published, parseInt(req.params.id), req.session.userId]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Course not found or not authorized' });
    res.json({ course: result.rows[0] });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Enrollments
app.get('/api/courses/:id/enrollments', requireAuth, async (req, res) => {
  try {
    const result = await querySchema(
      'SELECT * FROM enrollments WHERE course_id = $1 ORDER BY enrolled_at DESC',
      [parseInt(req.params.id)]
    );
    res.json({ enrollments: result.rows });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/courses/:id/enroll', requireAuth, requireRole('student'), async (req, res) => {
  try {
    const courseId = parseInt(req.params.id);
    const course = await querySchema('SELECT max_students FROM courses WHERE id = $1', [courseId]);
    if (!course.rows.length) return res.status(404).json({ error: 'Course not found' });
    const count = await querySchema('SELECT COUNT(*) FROM enrollments WHERE course_id = $1 AND status = $2', [courseId, 'active']);
    if (parseInt(count.rows[0].count) >= course.rows[0].max_students) {
      return res.status(400).json({ error: 'Course is full' });
    }
    const result = await querySchema(
      `INSERT INTO enrollments (course_id, student_id) VALUES ($1, $2)
       ON CONFLICT (course_id, student_id) DO UPDATE SET status = 'active'
       RETURNING *`,
      [courseId, req.session.userId]
    );
    res.status(201).json({ enrollment: result.rows[0] });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Assignments
app.get('/api/courses/:id/assignments', async (req, res) => {
  try {
    const result = await querySchema(
      'SELECT * FROM assignments WHERE course_id = $1 ORDER BY due_date ASC',
      [parseInt(req.params.id)]
    );
    res.json({ assignments: result.rows });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/courses/:id/assignments', requireAuth, requireRole('teacher', 'admin'), async (req, res) => {
  try {
    const { title, description, due_date, max_score } = req.body;
    const result = await querySchema(
      `INSERT INTO assignments (course_id, title, description, due_date, max_score)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [parseInt(req.params.id), title, description || '', due_date || null, max_score || 100]
    );
    res.status(201).json({ assignment: result.rows[0] });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/assignments/:id', async (req, res) => {
  try {
    const result = await querySchema('SELECT * FROM assignments WHERE id = $1', [parseInt(req.params.id)]);
    if (!result.rows.length) return res.status(404).json({ error: 'Assignment not found' });
    res.json({ assignment: result.rows[0] });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/assignments/:id/submit', requireAuth, requireRole('student'), async (req, res) => {
  try {
    const { content, file_url } = req.body;
    const result = await querySchema(
      `INSERT INTO submissions (assignment_id, student_id, content, file_url)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [parseInt(req.params.id), req.session.userId, content || '', file_url || null]
    );
    res.status(201).json({ submission: result.rows[0] });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/assignments/:id/submissions', requireAuth, requireRole('teacher', 'admin'), async (req, res) => {
  try {
    const result = await querySchema(
      'SELECT * FROM submissions WHERE assignment_id = $1 ORDER BY submitted_at DESC',
      [parseInt(req.params.id)]
    );
    res.json({ submissions: result.rows });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Grading
app.post('/api/submissions/:id/grade', requireAuth, requireRole('teacher', 'admin'), async (req, res) => {
  try {
    const { grade, feedback } = req.body;
    const sub = await querySchema('SELECT * FROM submissions WHERE id = $1', [parseInt(req.params.id)]);
    if (!sub.rows.length) return res.status(404).json({ error: 'Submission not found' });
    const assignment = await querySchema('SELECT * FROM assignments WHERE id = $1', [sub.rows[0].assignment_id]);
    const courseId = assignment.rows[0]?.course_id;
    await querySchema(
      `UPDATE submissions SET grade = $1, feedback = $2, graded_at = NOW(), graded_by = $3 WHERE id = $4`,
      [grade, feedback || '', req.session.userId, parseInt(req.params.id)]
    );
    if (courseId) {
      await querySchema(
        `INSERT INTO grades (student_id, course_id, assignment_id, score, graded_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (student_id, assignment_id) DO UPDATE SET score = $4, graded_at = NOW()`,
        [sub.rows[0].student_id, courseId, sub.rows[0].assignment_id, grade]
      );
    }
    res.json({ message: 'Submission graded' });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/grades', requireAuth, async (req, res) => {
  try {
    const result = await querySchema(
      `SELECT g.*, a.title as assignment_title, c.title as course_title
       FROM grades g
       JOIN assignments a ON g.assignment_id = a.id
       JOIN courses c ON g.course_id = c.id
       WHERE g.student_id = $1 ORDER BY g.graded_at DESC`,
      [req.session.userId]
    );
    res.json({ grades: result.rows });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Users
app.get('/api/users/:id', async (req, res) => {
  try {
    const resp = await fetch(`${IDENTITY_SERVICE}/users/${req.params.id}`);
    if (!resp.ok) return res.status(resp.status).json({ error: 'User not found' });
    const data = await resp.json();
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: 'Identity service unavailable' });
  }
});

// Search
app.get('/api/search', async (req, res) => {
  try {
    const { q } = req.query;
    if (!q) return res.json({ courses: [], users: [] });
    const courses = await querySchema(
      `SELECT * FROM courses WHERE is_published = true AND (title ILIKE $1 OR description ILIKE $1) LIMIT 20`,
      [`%${q}%`]
    );
    let users = [];
    try {
      const resp = await fetch(`${IDENTITY_SERVICE}/users/search?q=${encodeURIComponent(q)}`);
      if (resp.ok) {
        const data = await resp.json();
        users = data.users || [];
      }
    } catch (_) {}
    res.json({ courses: courses.rows, users });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Serve React frontend
app.use(express.static(frontendDir));

// React Router catch-all — serve index.html for non-API routes
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/') || req.path.startsWith('/auth/') || req.path === '/health') {
    return res.status(404).json({ error: 'Not found' });
  }
  res.sendFile(path.join(frontendDir, 'index.html'));
});

initSchema().then(() => {
  app.listen(PORT, () => {
    console.log(`EduSpace API running on port ${PORT}`);
  });
});
