import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startService } from '../src/index.js';
import { cookieHeader, isMfaDetail } from '../src/mfa.js';
import { skylineLoginKind } from '../src/proxy.js';

const RECEIPT = 'gAAAAABreceipt-0123456789_abcdefghij==';
const MFA_TEXT = "Not all required auth rules were satisfied: [['password', 'totp'], ['application_credential']]";
const PROFILE = '{"keystone_token":"tok-mfa","user":{"id":"u9","name":"mfa-user"},"projects":{}}';

const listen = (handler) =>
  new Promise((resolve) => {
    const s = http.createServer(handler);
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
const readBody = (req) =>
  new Promise((resolve) => {
    const c = [];
    req.on('data', (d) => c.push(d));
    req.on('end', () => resolve(Buffer.concat(c).toString()));
  });

let keystone;
let skyline;
let svc;
let base;
const seen = { keystone: [], skyline: [] };

before(async () => {
  keystone = await listen(async (req, res) => {
    const body = await readBody(req);
    if (req.method === 'GET') {
      // token lookups by the audit resolver
      if (req.headers['x-subject-token'] !== 'tok-mfa') return res.writeHead(404).end();
      return res
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ token: { user: { id: 'u9', name: 'mfa-user' }, project: { id: 'p1', name: 'demo' }, roles: [{ name: 'member' }], expires_at: '2099-01-01T00:00:00Z' } }));
    }
    const identity = JSON.parse(body).auth.identity;
    seen.keystone.push({ identity, receipt: req.headers['openstack-auth-receipt'] });
    if (identity.methods[0] === 'password') {
      if (identity.password.user.password !== 'right') return res.writeHead(401, { 'content-type': 'application/json' }).end('{"error":{"code":401,"message":"The request you have made requires authentication."}}');
      return res
        .writeHead(401, { 'content-type': 'application/json', 'openstack-auth-receipt': RECEIPT })
        .end(JSON.stringify({ receipt: { methods: ['password'], expires_at: '2099-01-01T00:00:00.000000Z' }, required_auth_methods: [['password', 'totp'], ['application_credential']] }));
    }
    if (req.headers['openstack-auth-receipt'] !== RECEIPT) return res.writeHead(401, { 'content-type': 'application/json' }).end('{"error":{"code":401,"message":"Failed to validate receipt"}}');
    if (identity.totp.user.passcode !== '123456') return res.writeHead(401, { 'content-type': 'application/json' }).end('{"error":{"code":401,"message":"The request you have made requires authentication."}}');
    return res.writeHead(201, { 'content-type': 'application/json', 'x-subject-token': 'unscoped-mfa' }).end('{"token":{}}');
  });
  skyline = await listen(async (req, res) => {
    const body = await readBody(req);
    seen.skyline.push({ method: req.method, url: req.url, body, cookie: req.headers.cookie });
    if (req.url.endsWith('/login')) {
      const { username } = JSON.parse(body);
      if (username === 'mfa-user') return res.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({ detail: MFA_TEXT }));
      return res.writeHead(401, { 'content-type': 'application/json' }).end('{"detail":"The request you have made requires authentication. (HTTP 401)"}');
    }
    if (req.url.endsWith('/websso')) {
      if (new URLSearchParams(body).get('token') !== 'unscoped-mfa') return res.writeHead(401, { 'content-type': 'application/json' }).end('{"detail":"bad token"}');
      return res.writeHead(302, { location: '/base/overview', 'set-cookie': ['session=jwt-abc; HttpOnly; Path=/; SameSite=lax', 'time_expired=1999; Path=/'] }).end();
    }
    if (req.url.endsWith('/profile')) {
      if (req.headers.cookie !== 'session=jwt-abc; time_expired=1999') return res.writeHead(401, { 'content-type': 'application/json' }).end('{"detail":"no session"}');
      return res.writeHead(200, { 'content-type': 'application/json' }).end(PROFILE);
    }
    return res.writeHead(404).end();
  });
  svc = await startService(
    {
      PORT: '0',
      HOST: '127.0.0.1',
      DB_DRIVER: 'sqlite',
      SQLITE_PATH: ':memory:',
      FLUSH_MS: '20',
      KEYSTONE_URL: `http://127.0.0.1:${keystone.address().port}/v3`,
      UPSTREAM_API: `http://127.0.0.1:${skyline.address().port}`,
      RATE_LIMIT_ENABLED: 'false',
    },
    () => {}
  );
  base = `http://127.0.0.1:${svc.server.address().port}`;
});

after(async () => {
  await svc.stop();
  keystone.close();
  skyline.close();
});

const post = (path, body) =>
  fetch(`${base}/api/openstack/skyline/api/v1${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('helpers', () => {
  assert.equal(skylineLoginKind('/api/openstack/skyline/api/v1/login', 'POST'), 'login');
  assert.equal(skylineLoginKind('/api/openstack//skyline/api/v1/login/totp/', 'POST'), 'totp');
  assert.equal(skylineLoginKind('/api/openstack/skyline/api/v1/login/totp', 'GET'), null);
  assert.equal(skylineLoginKind('/api/openstack/skyline/api/v1/profile', 'POST'), null);
  assert.equal(isMfaDetail(JSON.stringify({ detail: MFA_TEXT })), true);
  assert.equal(isMfaDetail('{"detail":"Invalid credentials"}'), false);
  assert.equal(isMfaDetail('not json'), false);
  assert.equal(cookieHeader(['a=1; Path=/', 'b=2']), 'a=1; b=2');
});

test('a wrong password stays a plain 401 and Keystone is not asked again', async () => {
  const before = seen.keystone.length;
  const r = await post('/login', { domain: 'Default', username: 'bob', password: 'wrong' });
  assert.equal(r.status, 401);
  assert.match((await r.json()).detail, /requires authentication/);
  assert.equal(seen.keystone.length, before);
});

test('a user with MFA rules gets the TOTP prompt with the receipt', async () => {
  const r = await post('/login', { domain: 'Default', username: 'mfa-user', password: 'right' });
  assert.equal(r.status, 401);
  const { detail } = await r.json();
  assert.equal(detail.totp_required, true);
  assert.equal(detail.receipt, RECEIPT);
  const step = seen.keystone.at(-1);
  assert.deepEqual(step.identity.methods, ['password']);
  assert.equal(step.identity.password.user.domain.name, 'Default');
});

test('the TOTP step opens the Skyline session through /websso', async () => {
  const r = await post('/login/totp', { domain: 'Default', username: 'mfa-user', passcode: '123456', receipt: RECEIPT });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).keystone_token, 'tok-mfa');
  assert.deepEqual(r.headers.getSetCookie(), ['session=jwt-abc; HttpOnly; Path=/; SameSite=lax', 'time_expired=1999; Path=/']);
  const step = seen.keystone.at(-1);
  assert.equal(step.receipt, RECEIPT);
  assert.deepEqual(step.identity.methods, ['totp']);
  assert.equal(step.identity.totp.user.passcode, '123456');
  assert.ok(seen.skyline.some((s) => s.url.endsWith('/websso') && s.body === 'token=unscoped-mfa'));
});

test('a wrong passcode is invalid_totp, a bad receipt is receipt_expired', async () => {
  let r = await post('/login/totp', { domain: 'Default', username: 'mfa-user', passcode: '000000', receipt: RECEIPT });
  assert.equal(r.status, 401);
  assert.equal((await r.json()).detail, 'invalid_totp');
  r = await post('/login/totp', { domain: 'Default', username: 'mfa-user', passcode: '123456', receipt: 'gAAAAABother-receipt-value' });
  assert.equal((await r.json()).detail, 'receipt_expired');
  r = await post('/login/totp', { domain: 'Default', username: 'mfa-user', passcode: '12ab56', receipt: RECEIPT });
  assert.equal(r.status, 400);
  r = await post('/login/totp', { domain: 'Default', username: 'mfa-user', passcode: '123456', receipt: 'bad receipt\r\nx: y' });
  assert.equal((await r.json()).detail, 'receipt_expired');
});

test('audit: TOTP login is recorded without passcode or receipt', async () => {
  await svc.store.drain(2000);
  const rows = await svc.store.query({}, { limit: 50 });
  const ok = rows.items.find((e) => e.action === 'Login (TOTP)' && e.outcome === 'success');
  assert.ok(ok);
  assert.equal(ok.user_name, 'mfa-user');
  const all = JSON.stringify(rows.items);
  assert.ok(!all.includes('123456'));
  assert.ok(!all.includes(RECEIPT));
  assert.ok(!all.includes('right'));
  const mfa = rows.items.find((e) => e.action === 'Login' && e.user_name === 'mfa-user');
  assert.match(mfa.error, /Not all required auth rules/);
});
