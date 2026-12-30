'use strict';

// Env is read at module load time, so set it before requiring the service.
process.env.ALLOWED_WEBHOOK_HOSTS = 'identity,example.com';
process.env.INTERNAL_LAB_HOSTS = 'identity';

const { test, mock } = require('node:test');
const assert = require('node:assert');

const { isPrivateOrReserved, validateWebhookUrl } = require('./server.js');
const dns = require('dns/promises');

test('isPrivateOrReserved blocks loopback and private IPv4', (t) => {
  assert.strictEqual(isPrivateOrReserved('127.0.0.1'), true);
  assert.strictEqual(isPrivateOrReserved('10.0.0.1'), true);
  assert.strictEqual(isPrivateOrReserved('172.16.0.1'), true);
  assert.strictEqual(isPrivateOrReserved('192.168.1.1'), true);
  assert.strictEqual(isPrivateOrReserved('169.254.169.254'), true);
  assert.strictEqual(isPrivateOrReserved('0.0.0.0'), true);
  assert.strictEqual(isPrivateOrReserved('224.0.0.1'), true);
  assert.strictEqual(isPrivateOrReserved('240.0.0.1'), true);
});

test('isPrivateOrReserved allows public IPv4', (t) => {
  assert.strictEqual(isPrivateOrReserved('8.8.8.8'), false);
  assert.strictEqual(isPrivateOrReserved('1.1.1.1'), false);
});

test('isPrivateOrReserved blocks IPv6 loopback/link-local/unique-local/unspecified', (t) => {
  assert.strictEqual(isPrivateOrReserved('::'), true);
  assert.strictEqual(isPrivateOrReserved('::1'), true);
  assert.strictEqual(isPrivateOrReserved('fe80::1'), true);
  assert.strictEqual(isPrivateOrReserved('fc00::1'), true);
});

test('validateWebhookUrl rejects non-http(s) schemes', async (t) => {
  await assert.rejects(validateWebhookUrl('ftp://example.com/'));
  await assert.rejects(validateWebhookUrl('gopher://example.com/'));
  await assert.rejects(validateWebhookUrl('file:///etc/passwd'));
  await assert.rejects(validateWebhookUrl('javascript:alert(1)'));
});

test('validateWebhookUrl rejects literal IP addresses', async (t) => {
  await assert.rejects(validateWebhookUrl('http://127.0.0.1/'));
  await assert.rejects(validateWebhookUrl('http://10.0.0.1/'));
});

test('validateWebhookUrl rejects hostnames not in the allowlist', async (t) => {
  await assert.rejects(validateWebhookUrl('http://evil.example.com/'));
});

test('validateWebhookUrl blocks external host resolving to a private address', async (t) => {
  const orig = dns.lookup;
  mock.method(dns, 'lookup', async () => [{ address: '127.0.0.1', family: 4 }]);
  await assert.rejects(validateWebhookUrl('http://example.com/'));
  mock.method(dns, 'lookup', orig);
});

test('validateWebhookUrl allows external host resolving to a public address', async (t) => {
  const orig = dns.lookup;
  mock.method(dns, 'lookup', async () => [{ address: '8.8.8.8', family: 4 }]);
  const parsed = await validateWebhookUrl('http://example.com/');
  assert.strictEqual(parsed.hostname, 'example.com');
  assert.strictEqual(parsed.protocol, 'http:');
  mock.method(dns, 'lookup', orig);
});

test('validateWebhookUrl allows internal lab host resolving to private address', async (t) => {
  const orig = dns.lookup;
  mock.method(dns, 'lookup', async () => [{ address: '172.18.0.5', family: 4 }]);
  const parsed = await validateWebhookUrl('http://identity/');
  assert.strictEqual(parsed.hostname, 'identity');
  mock.method(dns, 'lookup', orig);
});
