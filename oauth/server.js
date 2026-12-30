const express = require('express');
const session = require('express-session');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const { Pool } = require('pg');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3010;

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
app.use(express.urlencoded({ extended: true }));
app.use(session({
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
app.use('/authorize', rateLimiter(60 * 1000, 15));
app.use('/token', rateLimiter(60 * 1000, 15));

// ──────────────────────────────────────────────
// CSRF protection (double-submit via session)
// ──────────────────────────────────────────────

function csrfProtection(req, res, next) {
  const stateChanging = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
  if (!stateChanging || req.path === '/token') {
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

// ──────────────────────────────────────────────
// Middleware
// ──────────────────────────────────────────────

function requireAuth(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  next();
}

async function getClient(clientId) {
  const result = await pool.query(
    'SELECT * FROM oauth.oauth_clients WHERE client_id = $1',
    [clientId]
  );
  return result.rows[0] || null;
}

function redirectUriMatches(client, redirectUri) {
  if (!client || !redirectUri) {
    return false;
  }
  let uris = [];
  try {
    uris =
      typeof client.redirect_uris === 'string'
        ? JSON.parse(client.redirect_uris)
        : Array.isArray(client.redirect_uris)
          ? client.redirect_uris
          : [];
  } catch {
    uris = [];
  }
  if (!Array.isArray(uris)) {
    return false;
  }
  // Exact match only — wildcard and prefix-based matching are rejected.
  return uris.includes(redirectUri);
}

// ──────────────────────────────────────────────
// Health
// ──────────────────────────────────────────────

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', service: 'oauth', database: 'connected' });
  } catch (err) {
    res.status(503).json({ status: 'error', service: 'oauth', database: 'disconnected' });
  }
});

// ──────────────────────────────────────────────
// OIDC Discovery
// ──────────────────────────────────────────────

app.get('/.well-known/openid-configuration', (req, res) => {
  const base = `${req.protocol}://${req.get('host')}`;
  res.json({
    issuer: base,
    authorization_endpoint: `${base}/authorize`,
    token_endpoint: `${base}/token`,
    userinfo_endpoint: `${base}/userinfo`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['HS256'],
    token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
    scopes_supported: ['openid', 'profile', 'email'],
  });
});

// ──────────────────────────────────────────────
// OAuth Clients
// ──────────────────────────────────────────────

app.get('/clients', requireAuth, async (req, res) => {
  try {
    if (req.session.user.role !== 'admin') {
      return res.status(403).json({ error: 'Admin access required' });
    }
    const result = await pool.query(
      `SELECT id, client_id, name, redirect_uris, created_at
       FROM oauth.oauth_clients ORDER BY created_at DESC`
    );
    res.json({ clients: result.rows });
  } catch (err) {
    console.error('List clients error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/clients', requireAuth, async (req, res) => {
  try {
    if (req.session.user.role !== 'admin') {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { name, redirect_uris } = req.body;
    if (!name) {
      return res.status(400).json({ error: 'Client name is required' });
    }

    const clientId = crypto.randomBytes(16).toString('hex');
    const clientSecret = crypto.randomBytes(32).toString('hex');
    const clientSecretHash = await bcrypt.hash(clientSecret, 10);

    const result = await pool.query(
      `INSERT INTO oauth.oauth_clients (client_id, client_secret, name, redirect_uris)
       VALUES ($1, $2, $3, $4)
       RETURNING id, client_id, name, redirect_uris, created_at`,
      [clientId, clientSecretHash, name, JSON.stringify(redirect_uris || [])]
    );

    res.status(201).json({
      client: result.rows[0],
      client_secret: clientSecret,
    });
  } catch (err) {
    console.error('Create client error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Authorize
// ──────────────────────────────────────────────

app.get('/authorize', async (req, res) => {
  try {
    const { response_type, client_id, redirect_uri, scope, state } = req.query;

    if (!client_id || !redirect_uri) {
      return res.status(400).json({ error: 'Missing client_id or redirect_uri' });
    }

    const client = await getClient(client_id);
    if (!client) {
      return res.status(400).json({ error: 'Unknown client' });
    }
    if (!redirectUriMatches(client, redirect_uri)) {
      return res.status(400).json({
        error: 'redirect_uri is not registered for this client',
      });
    }

    if (!req.session.user) {
      const params = new URLSearchParams({
        response_type: response_type || 'code',
        client_id,
        redirect_uri,
        scope: scope || 'openid',
        state: state || '',
      });
      return res.redirect(`/login?${params.toString()}`);
    }

    res.json({
      mode: 'authorize',
      user: { id: req.session.user.id, username: req.session.user.username },
      client_id,
      redirect_uri,
      scope: scope || 'openid',
      state,
    });
  } catch (err) {
    console.error('Authorize error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/authorize', requireAuth, async (req, res) => {
  try {
    const { client_id, redirect_uri, scope, state, approve } = req.body;

    if (!client_id || !redirect_uri) {
      return res.status(400).json({ error: 'Missing client_id or redirect_uri' });
    }

    const client = await getClient(client_id);
    if (!client) {
      return res.status(400).json({ error: 'Unknown client' });
    }
    if (!redirectUriMatches(client, redirect_uri)) {
      return res.status(400).json({
        error: 'redirect_uri is not registered for this client',
      });
    }

    if (approve === 'deny') {
      const params = new URLSearchParams({ error: 'access_denied', state: state || '' });
      return res.redirect(`${redirect_uri}?${params.toString()}`);
    }

    const code = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await pool.query(
      `INSERT INTO oauth.oauth_codes (code, client_id, user_id, redirect_uri, scope, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [code, client_id, req.session.user.id, redirect_uri, scope || 'openid', expiresAt]
    );

    const params = new URLSearchParams({
      code,
      state: state || '',
    });
    res.redirect(`${redirect_uri}?${params.toString()}`);
  } catch (err) {
    console.error('Authorize error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Token Exchange
// ──────────────────────────────────────────────

app.post('/token', async (req, res) => {
  try {
    let { grant_type, code, redirect_uri, client_id, client_secret } = req.body;

    // Support HTTP Basic client authentication (client_secret_basic)
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Basic ')) {
      const decoded = Buffer.from(authHeader.slice(6), 'base64').toString('utf8');
      const sep = decoded.indexOf(':');
      if (sep !== -1) {
        client_id = client_id || decoded.slice(0, sep);
        client_secret = client_secret || decoded.slice(sep + 1);
      }
    }

    if (grant_type !== 'authorization_code') {
      return res.status(400).json({ error: 'unsupported_grant_type' });
    }

    if (!code || !redirect_uri || !client_id || !client_secret) {
      return res.status(400).json({ error: 'invalid_request' });
    }

    const clientResult = await pool.query(
      'SELECT * FROM oauth.oauth_clients WHERE client_id = $1',
      [client_id]
    );

    if (clientResult.rows.length === 0) {
      return res.status(401).json({ error: 'invalid_client' });
    }

    const client = clientResult.rows[0];
    if (!(await bcrypt.compare(client_secret, client.client_secret))) {
      return res.status(401).json({ error: 'invalid_client' });
    }

    // Atomic single-use redemption prevents authorization-code replay races.
    const codeResult = await pool.query(
      `UPDATE oauth.oauth_codes
       SET used = true
       WHERE code = $1 AND client_id = $2 AND redirect_uri = $3
         AND used = false AND expires_at > NOW()
       RETURNING *`,
      [code, client_id, redirect_uri]
    );

    if (codeResult.rows.length === 0) {
      return res.status(400).json({ error: 'invalid_grant' });
    }

    const authCode = codeResult.rows[0];

    const accessToken = crypto.randomBytes(48).toString('hex');
    const refreshToken = crypto.randomBytes(48).toString('hex');
    const accessExpires = new Date(Date.now() + 3600 * 1000);
    const refreshExpires = new Date(Date.now() + 30 * 24 * 3600 * 1000);

    await pool.query(
      `INSERT INTO oauth.oauth_tokens (access_token, refresh_token, client_id, user_id, scope, expires_at, refresh_expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [accessToken, refreshToken, client_id, authCode.user_id, authCode.scope, accessExpires, refreshExpires]
    );

    res.json({
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: 3600,
      refresh_token: refreshToken,
      scope: authCode.scope,
    });
  } catch (err) {
    console.error('Token error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// UserInfo
// ──────────────────────────────────────────────

app.get('/userinfo', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Missing or invalid authorization header' });
    }

    const token = authHeader.slice(7);

    const result = await pool.query(
      `SELECT t.user_id, u.id, u.email, u.username, u.display_name, u.avatar_url, u.role
       FROM oauth.oauth_tokens t
       JOIN users u ON u.id = t.user_id
       WHERE t.access_token = $1 AND t.expires_at > NOW()`,
      [token]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }

    const user = result.rows[0];
    res.json({
      sub: user.id,
      email: user.email,
      username: user.username,
      display_name: user.display_name,
      avatar_url: user.avatar_url,
      role: user.role,
    });
  } catch (err) {
    console.error('UserInfo error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Start
// ──────────────────────────────────────────────

// Exported for testing; server only starts when run directly.
module.exports = { app, redirectUriMatches };

if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`OAuth service running on port ${PORT}`);
  });
}
