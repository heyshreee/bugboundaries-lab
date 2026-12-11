'use strict';

// Stub bcrypt (native binding unavailable locally) so the module loads.
// redirectUriMatches does not use bcrypt at all.
const Module = require('module');
const origRequire = Module.prototype.require;
Module.prototype.require = function (id) {
  if (id === 'bcrypt') {
    return { compare: async () => true, hash: async () => 'stubbed-hash' };
  }
  return origRequire.apply(this, arguments);
};

const { test } = require('node:test');
const assert = require('node:assert');

const { redirectUriMatches } = require('./server.js');

function client(uris) {
  return { redirect_uris: JSON.stringify(uris) };
}

test('redirectUriMatches accepts an exact registered redirect_uri', (t) => {
  assert.strictEqual(
    redirectUriMatches(client(['http://portal:3016/callback']), 'http://portal:3016/callback'),
    true
  );
  assert.strictEqual(
    redirectUriMatches(client(['https://example.com/cb', 'http://portal:3016/callback']), 'http://portal:3016/callback'),
    true
  );
});

test('redirectUriMatches rejects wildcard matching', (t) => {
  assert.strictEqual(
    redirectUriMatches(client(['http://*.example.com/*']), 'http://evil.example.com/cb'),
    false
  );
  assert.strictEqual(
    redirectUriMatches(client(['*']), 'http://evil.example.com/cb'),
    false
  );
});

test('redirectUriMatches rejects prefix-based matching', (t) => {
  assert.strictEqual(
    redirectUriMatches(client(['http://example.com']), 'http://example.com.evil.com/cb'),
    false
  );
  assert.strictEqual(
    redirectUriMatches(client(['http://example.com/cb']), 'http://example.com/cb.evil'),
    false
  );
  assert.strictEqual(
    redirectUriMatches(client(['http://example.com/cb?state=x']), 'http://example.com/cb?state=y'),
    false
  );
});

test('redirectUriMatches rejects unknown clients and empty uris', (t) => {
  assert.strictEqual(redirectUriMatches(null, 'http://example.com/cb'), false);
  assert.strictEqual(redirectUriMatches(client([]), 'http://example.com/cb'), false);
  assert.strictEqual(redirectUriMatches(client(['http://example.com/cb']), ''), false);
  assert.strictEqual(redirectUriMatches(client(['http://example.com/cb']), undefined), false);
});

test('redirectUriMatches requires exact scheme/host/path match', (t) => {
  assert.strictEqual(
    redirectUriMatches(client(['https://example.com/cb']), 'http://example.com/cb'),
    false
  );
  assert.strictEqual(
    redirectUriMatches(client(['http://example.com:3010/cb']), 'http://example.com/cb'),
    false
  );
});
