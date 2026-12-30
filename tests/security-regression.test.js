'use strict';

const { test, mock } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const dns = require('node:dns/promises');

const ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

// Load a service module with minimal stubs for external npm packages so
// pure-logic security helpers can be executed without node_modules installed.
function loadWithStubs(relPath, envOverrides = {}) {
  const savedEnv = {};
  for (const [k, v] of Object.entries(envOverrides)) {
    savedEnv[k] = process.env[k];
    process.env[k] = v;
  }

  const origRequire = Module.prototype.require;
  const noopMiddleware = (_req, _res, next) => (typeof next === 'function' ? next() : undefined);
  const fakeApp = () => {
    const app = {
      use: () => app,
      get: () => app,
      post: () => app,
      put: () => app,
      patch: () => app,
      delete: () => app,
      listen: () => ({ close: () => {} }),
    };
    return app;
  };
  const fakeExpress = Object.assign(fakeApp, {
    json: () => noopMiddleware,
    urlencoded: () => noopMiddleware,
    static: () => noopMiddleware,
  });
  const fakeMulter = Object.assign(
    () => ({ single: () => noopMiddleware }),
    {
      diskStorage: () => ({}),
      memoryStorage: () => ({}),
    }
  );
  const fakePg = { Pool: class { async query() { return { rows: [] }; } } };
  const fakeCors = () => noopMiddleware;
  const fakeSession = () => noopMiddleware;
  const fakeBcrypt = {
    compare: async (a, b) => a === b,
    hash: async (s) => `hashed:${s}`,
  };

  Module.prototype.require = function (id) {
    if (id === 'express') return fakeExpress;
    if (id === 'cors') return fakeCors;
    if (id === 'express-session') return fakeSession;
    if (id === 'pg') return fakePg;
    if (id === 'multer') return fakeMulter;
    if (id === 'bcrypt') return fakeBcrypt;
    return origRequire.apply(this, arguments);
  };

  const fullPath = path.join(ROOT, relPath);
  delete require.cache[require.resolve(fullPath)];
  try {
    return require(fullPath);
  } finally {
    Module.prototype.require = origRequire;
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

// ── OAuth redirect URI validation ───────────────────────────────────────────
test('oauth: redirectUriMatches enforces exact matching and rejects wildcards/prefixes', () => {
  const { redirectUriMatches } = loadWithStubs('oauth/server.js');
  const client = (uris) => ({ redirect_uris: JSON.stringify(uris) });

  assert.strictEqual(redirectUriMatches(client(['http://portal.lab.local/cb']), 'http://portal.lab.local/cb'), true);
  assert.strictEqual(redirectUriMatches(client(['*']), 'http://evil.example/cb'), false);
  assert.strictEqual(redirectUriMatches(client(['http://*.lab.local/*']), 'http://evil.lab.local/cb'), false);
  assert.strictEqual(redirectUriMatches(client(['http://portal.lab.local']), 'http://portal.lab.local.evil/cb'), false);
  assert.strictEqual(redirectUriMatches(client(['https://portal.lab.local/cb']), 'http://portal.lab.local/cb'), false);
  assert.strictEqual(redirectUriMatches(null, 'http://portal.lab.local/cb'), false);
});

// ── Payments SSRF guard ─────────────────────────────────────────────────────
test('payments: isPrivateOrReserved blocks IPv4 private/loopback/metadata and IPv6 :: / ::1', () => {
  const { isPrivateOrReserved } = loadWithStubs('payments/server.js', {
    ALLOWED_WEBHOOK_HOSTS: 'identity,example.com',
    INTERNAL_LAB_HOSTS: 'identity',
  });

  for (const ip of ['127.0.0.1', '10.0.0.1', '172.16.0.1', '192.168.1.1', '169.254.169.254', '0.0.0.0', '::', '::1', 'fe80::1', 'fc00::1', '::ffff:127.0.0.1']) {
    assert.strictEqual(isPrivateOrReserved(ip), true, `Expected ${ip} to be blocked`);
  }
  assert.strictEqual(isPrivateOrReserved('8.8.8.8'), false);
  assert.strictEqual(isPrivateOrReserved('1.1.1.1'), false);
});

test('payments: validateWebhookUrl rejects disallowed hosts/schemes and allows configured lab host', async () => {
  const { validateWebhookUrl } = loadWithStubs('payments/server.js', {
    ALLOWED_WEBHOOK_HOSTS: 'identity,example.com',
    INTERNAL_LAB_HOSTS: 'identity',
  });

  await assert.rejects(validateWebhookUrl('file:///etc/passwd'));
  await assert.rejects(validateWebhookUrl('http://127.0.0.1/'));
  await assert.rejects(validateWebhookUrl('http://evil.example/hook'));

  const lookupMock = mock.method(dns, 'lookup', async () => [{ address: '172.18.0.5', family: 4 }]);
  try {
    const parsed = await validateWebhookUrl('http://identity/hook');
    assert.strictEqual(parsed.hostname, 'identity');
  } finally {
    lookupMock.mock.restore();
  }
});

// ── Storage file validation, path containment & filename sanitization ───────
test('storage: isDangerousFile blocks dangerous extensions and MIME types', () => {
  const { isDangerousFile } = loadWithStubs('storage/server.js', {
    UPLOAD_DIR: path.join(ROOT, 'tmp-test-uploads'),
  });

  assert.strictEqual(isDangerousFile({ originalname: 'shell.php', mimetype: 'image/png' }), true);
  assert.strictEqual(isDangerousFile({ originalname: 'exploit.exe', mimetype: 'application/octet-stream' }), true);
  assert.strictEqual(isDangerousFile({ originalname: 'file.txt', mimetype: 'application/x-php' }), true);
  assert.strictEqual(isDangerousFile({ originalname: 'file.txt', mimetype: 'text/x-python' }), true);
  assert.strictEqual(isDangerousFile({ originalname: 'report.pdf', mimetype: 'application/pdf' }), false);
  assert.strictEqual(isDangerousFile({ originalname: 'photo.png', mimetype: 'image/png' }), false);
});

test('storage: sanitizeFilename removes CR/LF, quotes, and path traversal', () => {
  const { sanitizeFilename } = loadWithStubs('storage/server.js', {
    UPLOAD_DIR: path.join(ROOT, 'tmp-test-uploads'),
  });

  assert.strictEqual(sanitizeFilename('../../etc/passwd'), 'passwd');
  assert.strictEqual(sanitizeFilename('a"b\r\nc.txt'), 'a_b__c.txt');
});

test('storage: isPathInsideUploadDir rejects directory traversal paths', () => {
  const uploadDir = path.join(ROOT, 'tmp-test-uploads');
  const { isPathInsideUploadDir } = loadWithStubs('storage/server.js', {
    UPLOAD_DIR: uploadDir,
  });

  assert.strictEqual(isPathInsideUploadDir(path.join(uploadDir, 'file.png')), true);
  assert.strictEqual(isPathInsideUploadDir(path.join(uploadDir, '..', 'etc', 'passwd')), false);
  assert.strictEqual(isPathInsideUploadDir(uploadDir + '-evil/file.png'), false);
});

// ── Route ordering & critical regression invariants ─────────────────────────
test('research: specific routes precede /api/research/:tab', () => {
  const src = readRepoFile('research/server.js');
  const tabIdx = src.indexOf("app.get('/api/research/:tab'");
  assert.ok(tabIdx > 0);
  assert.ok(src.indexOf("app.get('/api/research/notes'") < tabIdx);
  assert.ok(src.indexOf("app.get('/api/research/export'") < tabIdx);
  assert.ok(src.indexOf("app.post('/api/research/import'") < tabIdx);
});

test('identity: /users/search precedes /users/:id', () => {
  const src = readRepoFile('identity/server.js');
  const searchIdx = src.indexOf("app.get('/users/search'");
  const idIdx = src.indexOf("app.get('/users/:id'");
  assert.ok(searchIdx > 0 && idIdx > 0 && searchIdx < idIdx);
});

test('lab-engine: learners cannot self-mark attempts completed or read all events', () => {
  const src = readRepoFile('lab-engine/server.js');
  assert.match(src, /app\.get\('\/events',\s*requireAuth,\s*requireAdmin/);
  assert.match(src, /const status = 'submitted';\s*\n\s*const pointsAwarded = 0;/);
  assert.match(src, /app\.post\('\/evidence\/:id\/review',\s*requireAuth,\s*requireAdmin/);
  assert.match(src, /app\.post\('\/learners',\s*requireAuth/);
});

test('oauth: POST /token requires client_secret, hashes new secrets, and redeems codes atomically', () => {
  const src = readRepoFile('oauth/server.js');
  assert.match(src, /bcrypt\.hash\(clientSecret,\s*10\)/);
  assert.match(src, /!code \|\| !redirect_uri \|\| !client_id \|\| !client_secret/);
  assert.match(src, /UPDATE oauth\.oauth_codes\s*\n\s*SET used = true/);
  assert.match(src, /req\.path === '\/token'/);
});

test('payments: deliveryId declared before use and refund transition is atomic', () => {
  const src = readRepoFile('payments/server.js');
  const declIdx = src.indexOf("const deliveryId = crypto.randomBytes(16).toString('hex');");
  const firstUseIdx = src.indexOf('deliveryId]', declIdx > -1 ? 0 : 0);
  assert.ok(declIdx > 0 && declIdx < firstUseIdx, 'deliveryId must be declared before first use');
  assert.match(src, /WHERE id = \$1 AND status = 'captured'/);
  assert.match(src, /finalAmount > maxAmount/);
});

test('internal-api: service token wired via timingSafeEqual and service ports match compose', () => {
  const src = readRepoFile('internal-api/server.js');
  assert.match(src, /crypto\.timingSafeEqual/);
  assert.match(src, /shop-api.*3002/);
  assert.match(src, /portal.*3004/);
  assert.match(src, /research.*3005/);
  assert.match(src, /admin.*3006/);
  assert.match(src, /lab-engine.*3007/);
});

test('connectly/helpdesk/shop/admin/portal: known crash & SQL bugs are fixed', () => {
  assert.doesNotMatch(readRepoFile('connectly/api/server.js'), /req\.user IS NOT NULL/);
  assert.match(readRepoFile('helpdesk/api/server.js'), /agent_id = COALESCE\(\$3, agent_id\)/);
  assert.match(readRepoFile('shop/api/server.js'), /const dbClient = await pool\.connect\(\)/);
  assert.match(readRepoFile('portal/server.js'), /app\.get\('\/health'/);
  const adminSrc = readRepoFile('admin/server.js');
  assert.doesNotMatch(adminSrc, /updated_at = NOW\(\)/);
  assert.match(adminSrc, /ORDER BY created_at DESC LIMIT \$\$\{params\.length - 1\} OFFSET \$\$\{params\.length\}/);
});

test('research frontend: markdown renderer sanitizes link/image URLs', () => {
  const src = readRepoFile('research/static/app.js');
  assert.match(src, /function sanitizeUrl\(/);
  assert.match(src, /rel="noopener noreferrer"/);
});

test('infra: docker-compose avoids hardcoded DB password, binds DB to localhost, and Makefile is non-destructive by default', () => {
  const compose = readRepoFile('docker-compose.yml');
  assert.doesNotMatch(compose, /bbadmin_secret_2024/);
  assert.match(compose, /127\.0\.0\.1:\$\{POSTGRES_PORT:-5432\}:5432/);
  assert.match(compose, /SESSION_COOKIE_SECURE:/);

  const makefile = readRepoFile('Makefile');
  assert.match(makefile, /^down:\s*\n\tdocker compose down\s*$/m);
  assert.doesNotMatch(makefile, /docker system prune -f/);
});
