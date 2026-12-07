import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RateLimiter, reportRefusal, isExempt } from '../src/ratelimit.js';
import { loadConfig } from '../src/config.js';

const mk = (opts, clock) => new RateLimiter({ maxKeys: 1000, now: () => clock.t, ...opts });

test('burst then refuse', () => {
  const c = { t: 0 };
  const l = mk({ rate: 20, burst: 60 }, c);
  for (let i = 0; i < 60; i++) assert.equal(l.take('u').ok, true);
  assert.deepEqual(l.take('u'), { ok: false, retryAfter: 1 });
});

test('refill', () => {
  const c = { t: 0 };
  const l = mk({ rate: 20, burst: 60 }, c);
  for (let i = 0; i < 60; i++) l.take('u');
  c.t += 1000;
  for (let i = 0; i < 20; i++) assert.equal(l.take('u').ok, true);
  assert.equal(l.take('u').ok, false);
});

test('login bucket', () => {
  const c = { t: 0 };
  const l = mk({ rate: 10 / 60, burst: 10 }, c);
  for (let i = 0; i < 10; i++) assert.equal(l.take('ip').ok, true);
  assert.deepEqual(l.take('ip'), { ok: false, retryAfter: 6 });
});

test('keys are independent', () => {
  const c = { t: 0 };
  const l = mk({ rate: 1, burst: 2 }, c);
  l.take('a');
  l.take('a');
  assert.equal(l.take('a').ok, false);
  assert.equal(l.take('b').ok, true);
});

test('bounded', () => {
  const c = { t: 0 };
  const l = mk({ rate: 1, burst: 5, maxKeys: 100 }, c);
  for (let i = 0; i < 1000; i++) l.take(`k${i}`);
  assert.ok(l.size <= 100);
});

test('bounded: full buckets are evicted before oldest', () => {
  const c = { t: 0 };
  const l = mk({ rate: 1, burst: 2, maxKeys: 3 }, c);
  l.take('a');
  l.take('b');
  l.take('c');
  c.t += 5000; // all refilled
  l.take('d');
  assert.equal(l.size, 1);
});

test('bounded: fallback eviction drops the least recently used key', () => {
  const c = { t: 0 };
  const l = mk({ rate: 1, burst: 2, maxKeys: 3 }, c);
  l.take('a');
  l.take('b');
  l.take('c');
  l.take('a'); // a is now the most recent and empty
  l.take('d'); // nothing is full: evicts b, not a
  assert.equal(l.buckets.has('b'), false);
  assert.equal(l.buckets.has('a'), true);
  assert.equal(l.take('a').ok, false);
});

test('reportRefusal: once per minute per key, with the refusals since the previous report', () => {
  assert.equal(reportRefusal('x', 0), 1);
  assert.equal(reportRefusal('x', 10_000), 0);
  assert.equal(reportRefusal('x', 59_000), 0);
  assert.equal(reportRefusal('x', 60_000), 3);
  assert.equal(reportRefusal('x', 200_000), 1);
  assert.equal(reportRefusal('login:ip:y', 0), 1);
  assert.equal(reportRefusal('api:ip:y', 0), 1); // limiters do not share report keys
});

test('isExempt', () => {
  assert.equal(isExempt(['member', 'service'], ['service']), true);
  assert.equal(isExempt(null, ['service']), false);
  assert.equal(isExempt(['admin'], []), false);
});

test('config rateLimit', () => {
  const base = { KEYSTONE_URL: 'http://k', DB_DRIVER: 'sqlite' };
  assert.deepEqual(loadConfig(base).rateLimit, {
    enabled: true,
    rps: 20,
    burst: 60,
    loginPerMin: 10,
    exemptRoles: [],
    maxKeys: 20000,
  });
  assert.equal(loadConfig({ ...base, RATE_LIMIT_ENABLED: 'false' }).rateLimit.enabled, false);
  assert.equal(loadConfig({ ...base, RATE_LIMIT_ENABLED: '0' }).rateLimit.enabled, false);
  assert.deepEqual(loadConfig({ ...base, RATE_LIMIT_EXEMPT_ROLES: ' service, ,ops ' }).rateLimit.exemptRoles, [
    'service',
    'ops',
  ]);
});
