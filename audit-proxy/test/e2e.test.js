import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startService } from '../src/index.js';
import { plan } from '../src/maintenance.js';

const SRV = '3b8c8c52-0000-4000-8000-000000000001';
const listen = (handler) =>
  new Promise((resolve) => {
    const s = http.createServer(handler);
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
const readBody = (req) =>
  new Promise((resolve) => {
    const c = [];
    req.on('data', (d) => c.push(d));
    req.on('end', () => resolve(Buffer.concat(c)));
  });

const USERS = {
  'tok-admin': { id: 'u1', name: 'alice', roles: ['admin', 'member'] },
  'tok-user': { id: 'u2', name: 'bob', roles: ['member'] },
  'tok-slow': { id: 'u3', name: 'carol', roles: ['member'] },
  'tok-dave': { id: 'u4', name: 'dave', roles: ['member'] },
  'tok-fan': { id: 'u5', name: 'erin', roles: ['member'] },
};
const keystoneCalls = {};
let keystone;
let upstream;
let scheduler;
let cinder;
let svc;
let svcLimited; // second instance with low rate limits
let base;
let baseLimited;
let upstreamSeen;
let releaseSlow; // the Keystone answer for tok-slow is held until the test calls this
const slowAnswer = new Promise((r) => {
  releaseSlow = r;
});

before(async () => {
  keystone = await listen(async (req, res) => {
    const u = USERS[req.headers['x-subject-token']];
    keystoneCalls[req.headers['x-subject-token']] = (keystoneCalls[req.headers['x-subject-token']] || 0) + 1;
    if (!u) return res.writeHead(404).end();
    if (req.headers['x-subject-token'] === 'tok-slow') await slowAnswer;
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(
      JSON.stringify({
        token: {
          user: { id: u.id, name: u.name },
          project: { id: 'p1', name: 'demo' },
          roles: u.roles.map((n) => ({ name: n })),
          expires_at: '2099-01-01T00:00:00Z',
        },
      })
    );
  });
  upstream = await listen(async (req, res) => {
    const body = await readBody(req);
    upstreamSeen = { method: req.method, url: req.url, body: body.toString(), auth: req.headers['x-auth-token'] };
    if (req.url.endsWith('/login')) {
      // a real Skyline compresses the profile when the client allows it: the proxy must ask for identity
      if (String(req.headers['accept-encoding'] || '').includes('gzip')) return res.writeHead(200, { 'content-encoding': 'gzip' }).end(Buffer.from([0x1f, 0x8b, 0, 0]));
      if (JSON.parse(body.toString() || '{}').username === 'bad') return res.writeHead(401, { 'content-type': 'application/json' }).end('{"detail":"Invalid credentials"}');
      return res.writeHead(200, { 'content-type': 'application/json' }).end('{"profile":{"projects":[]},"keystone_token":"tok-user"}');
    }
    if (req.url.includes('/switch_project/')) return res.writeHead(200, { 'content-type': 'application/json' }).end('{"keystone_token":"tok-admin"}');
    if (req.url.includes('/fail')) return res.writeHead(403, { 'content-type': 'application/json' }).end('{"forbidden":{"message":"Policy does not allow this"}}');
    if (req.url.includes('/big')) return res.writeHead(200).end(`size=${body.length}`);
    if (req.url.endsWith('/security-group-rules')) {
      upstreamSeen.encoding = req.headers['accept-encoding'];
      return res.writeHead(201, { 'content-type': 'application/json' }).end('{"security_group_rule":{"id":"rule-0001","direction":"ingress"}}');
    }
    res.writeHead(req.method === 'POST' ? 202 : 200, { 'content-type': 'application/json', 'x-openstack-request-id': 'req-abc' });
    return res.end('{"ok":true}');
  });
  scheduler = await listen(async (req, res) => {
    await readBody(req);
    res.writeHead(201, { 'content-type': 'application/json' }).end(`{"path":"${req.url}"}`);
  });
  cinder = await listen(async (req, res) => {
    await readBody(req);
    res.writeHead(202, { 'content-type': 'application/json' }).end('{"backup":{}}');
  });
  const port = (s) => s.address().port;
  const env = {
      PORT: '0',
      HOST: '127.0.0.1',
      DB_DRIVER: 'sqlite',
      SQLITE_PATH: ':memory:',
      FLUSH_MS: '20',
      KEYSTONE_URL: `http://127.0.0.1:${port(keystone)}`,
      UPSTREAM_API: `http://127.0.0.1:${port(upstream)}`,
      UPSTREAM_SCHEDULER: `http://127.0.0.1:${port(scheduler)}`,
      UPSTREAM_CINDER: `http://127.0.0.1:${port(cinder)}`,
      // the fake scheduler echoes the path: enough to check the /adjutant-api rewrite
      UPSTREAM_ADJUTANT: `http://127.0.0.1:${port(scheduler)}`,
      AUDIT_INTERNAL_SECRET: 'shared-secret-for-tests',
  };
  svc = await startService(env, () => {});
  base = `http://127.0.0.1:${svc.server.address().port}`;
  svcLimited = await startService({ ...env, RATE_LIMIT_RPS: '1', RATE_LIMIT_BURST: '3', RATE_LIMIT_LOGIN_PER_MIN: '2' }, () => {});
  baseLimited = `http://127.0.0.1:${svcLimited.server.address().port}`;
});

after(async () => {
  await svc.stop();
  await svcLimited.stop();
  for (const s of [keystone, upstream, scheduler, cinder]) s.close();
});

const call = (path, { method = 'GET', headers = {}, body } = {}) =>
  fetch(`${base}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
const settle = () => svc.store.drain(2000);
const events = async (token, qs = '') => (await call(`/audit-api/events${qs}`, { headers: { 'x-auth-token': token } })).json();

test('GET is proxied and not audited', async () => {
  const r = await call(`/api/openstack/regionone/nova/v2.1/servers/${SRV}`, { headers: { 'x-auth-token': 'tok-admin' } });
  assert.equal(r.status, 200);
  await settle();
  assert.equal((await events('tok-admin')).events.length, 0);
});

test('POST action is forwarded untouched and audited with identity', async () => {
  const r = await call(`/api/openstack/regionone/nova/v2.1/servers/${SRV}/action`, {
    method: 'POST',
    headers: { 'x-auth-token': 'tok-admin', 'x-openstack-request-id': 'req-11111111-2222-3333-4444-555555555555', 'sec-fetch-mode': 'cors' },
    body: { reboot: { type: 'SOFT' } },
  });
  assert.equal(r.status, 202);
  assert.equal(upstreamSeen.body, '{"reboot":{"type":"SOFT"}}');
  assert.equal(upstreamSeen.auth, 'tok-admin');
  await settle();
  const e = (await events('tok-admin')).events[0];
  assert.equal(e.action, 'Reboot Instance');
  assert.equal(e.user_name, 'alice');
  assert.equal(e.project_name, 'demo');
  assert.equal(e.outcome, 'accepted');
  assert.equal(e.http_status, 202);
  assert.equal(e.resource_id, SRV);
  assert.equal(e.source, 'ui');
  assert.equal(e.request_id, 'req-11111111-2222-3333-4444-555555555555');
  assert.deepEqual(e.fields, ['reboot.type']);
});

test('failed request records the upstream error message', async () => {
  const r = await call('/api/openstack/regionone/neutron/v2.0/networks/fail', { method: 'DELETE', headers: { 'x-auth-token': 'tok-user' } });
  assert.equal(r.status, 403);
  await settle();
  const e = (await events('tok-admin', '?outcome=failed')).events[0];
  assert.equal(e.outcome, 'failed');
  assert.equal(e.error, 'Policy does not allow this');
  assert.equal(e.user_name, 'bob');
});

test('non-admin users only see their own events; admins see all', async () => {
  const mine = await events('tok-user');
  assert.ok(mine.events.length >= 1 && mine.events.every((e) => e.user_id === 'u2'));
  assert.equal(mine.is_admin, false);
  const all = await events('tok-admin');
  assert.ok(new Set(all.events.map((e) => e.user_id)).size >= 2);
});

test('audit API needs a valid token', async () => {
  assert.equal((await call('/audit-api/events')).status, 401);
  assert.equal((await call('/audit-api/events', { headers: { 'x-auth-token': 'nope' } })).status, 401);
});

test('create: the new id comes from the answer, request values are kept with secrets masked', async () => {
  const rule = { direction: 'ingress', ethertype: 'IPv4', protocol: 'tcp', port_range_min: 22, port_range_max: 22, remote_ip_prefix: '0.0.0.0/0', security_group_id: 'sg-1' };
  const r = await call('/api/openstack/regionone/neutron/v2.0/security-group-rules', {
    method: 'POST',
    headers: { 'x-auth-token': 'tok-admin', 'accept-encoding': 'gzip, br' },
    body: { security_group_rule: { ...rule, admin_password: 'Hunter2!' } },
  });
  assert.equal(r.status, 201);
  assert.equal(upstreamSeen.encoding, 'identity'); // the answer is read, so it must not be compressed
  await settle();
  const e = (await events('tok-admin', '?action=Create%20Security%20Group%20Rule')).events[0];
  assert.equal(e.resource_id, 'rule-0001');
  assert.deepEqual(e.details, { security_group_rule: { ...rule, admin_password: '***' } });
  assert.ok(!JSON.stringify(e).includes('Hunter2'));
});

test('login: identity comes from the returned token, body never stored', async () => {
  await call('/api/openstack/skyline/api/v1/login', { method: 'POST', headers: { 'accept-encoding': 'gzip, deflate' }, body: { username: 'carol', password: 'TopSecret!', region: 'RegionOne' } });
  await settle();
  const all = await events('tok-admin', '?action=Login');
  const e = all.events[0];
  assert.deepEqual([e.user_name, e.project_name, e.outcome], ['bob', 'demo', 'success']);
  assert.ok(!JSON.stringify(all).includes('TopSecret'));
});

test('failed login records the typed username', async () => {
  const r = await call('/api/openstack/skyline/api/v1/login', { method: 'POST', body: { username: 'bad', password: 'x' } });
  assert.equal(r.status, 401);
  await settle();
  const e = (await events('tok-admin', '?outcome=failed&action=Login')).events[0];
  assert.deepEqual([e.user_name, e.error], ['bad', 'Invalid credentials']);
});

test('switch_project is named and takes the project from the new token', async () => {
  await call('/api/openstack/skyline/api/v1/switch_project/99b1fbbf5b3a4b6486288d842a33781e', { method: 'POST', headers: { 'x-auth-token': 'tok-user' }, body: { project_domain_id: 'default' } });
  await settle();
  const e = (await events('tok-admin', '?action=Switch')).events[0];
  assert.deepEqual([e.action, e.resource_id, e.resource_name, e.user_name], ['Switch Project', '99b1fbbf5b3a4b6486288d842a33781e', 'demo', 'alice']);
});

test('large non-json uploads stream through', async () => {
  const big = Buffer.alloc(3 * 1024 * 1024, 7);
  const r = await fetch(`${base}/api/openstack/regionone/glance/v2/images/${SRV}/file/big`, {
    method: 'PUT',
    headers: { 'x-auth-token': 'tok-admin', 'content-type': 'application/octet-stream' },
    body: big,
  });
  assert.equal(await r.text(), `size=${big.length}`);
  await settle();
  assert.equal((await events('tok-admin', '?action=Image')).events.length >= 1, true);
});

test('scheduler route is rewritten to /api/v1 and audited', async () => {
  const r = await call('/scheduler-api/schedules', { method: 'POST', headers: { 'x-auth-token': 'tok-user' }, body: { name: 'nightly', credential: { secret: 'zzz' } } });
  assert.equal(r.status, 201);
  assert.equal((await r.json()).path, '/api/v1/schedules');
  await settle();
  const e = (await events('tok-admin', '?service=backup-scheduler')).events[0];
  assert.deepEqual([e.action, e.resource_name, e.source], ['Create Backup Schedule', 'nightly', 'ui']);
  assert.ok(!JSON.stringify(e).includes('zzz'));
});

test('internal cinder route needs the shared secret and records the scheduler actor', async () => {
  const path = '/upstream/cinder/v3/0123456789abcdef0123456789abcdef/backups';
  assert.equal((await call(path, { method: 'POST', headers: { 'x-auth-token': 'tok-user' }, body: { backup: { name: 'b1' } } })).status, 403);
  const r = await call(path, {
    method: 'POST',
    headers: { 'x-auth-token': 'tok-user', 'x-audit-secret': 'shared-secret-for-tests', 'x-audit-actor': 'backup-scheduler', 'x-audit-on-behalf-of': 'schedule 12' },
    body: { backup: { name: 'b1' } },
  });
  assert.equal(r.status, 202);
  await settle();
  const e = (await events('tok-admin', '?source=scheduler')).events[0];
  assert.deepEqual([e.actor, e.on_behalf_of, e.action, e.user_name], ['backup-scheduler', 'schedule 12', 'Create Volume Backup (scheduled)', 'bob']);
});

test('trusted services can report their own events (scheduler run results)', async () => {
  const ev = { action: 'Backup Schedule Run (manual)', outcome: 'failed', error: 'volume is in-use and force_in_use is disabled', resource_type: 'Backup Schedule', resource_id: 'sch-1', resource_name: 'nightly', user_id: 'u2', project_id: 'p1', on_behalf_of: 'schedule sch-1', duration_ms: 480 };
  const post = (headers, body) => call('/audit-api/internal/events', { method: 'POST', headers, body });
  assert.equal((await post({}, ev)).status, 403);
  assert.equal((await post({ 'x-audit-secret': 'wrong' }, ev)).status, 403);
  assert.equal((await post({ 'x-audit-secret': 'shared-secret-for-tests' }, { nothing: true })).status, 400);
  const r = await post({ 'x-audit-secret': 'shared-secret-for-tests' }, { events: [ev, { action: 'Backup Volume (scheduled)', outcome: 'bogus' }] });
  assert.equal(r.status, 202);
  assert.equal((await r.json()).accepted, 2);
  await settle();
  const mine = await events('tok-admin', '?source=scheduler');
  const e = mine.events.find((x) => x.action === 'Backup Schedule Run (manual)');
  assert.deepEqual([e.outcome, e.error, e.actor, e.service, e.resource_name], ['failed', 'volume is in-use and force_in_use is disabled', 'backup-scheduler', 'backup-scheduler', 'nightly']);
  assert.equal(mine.events.find((x) => x.action === 'Backup Volume (scheduled)').outcome, 'success'); // unknown outcome falls back
});

test('upstream down gives 502 and a failed event', async () => {
  const s = await startService(
    { PORT: '0', HOST: '127.0.0.1', DB_DRIVER: 'sqlite', SQLITE_PATH: ':memory:', FLUSH_MS: '20', KEYSTONE_URL: 'http://127.0.0.1:1', UPSTREAM_API: 'http://127.0.0.1:1' },
    () => {}
  );
  const r = await fetch(`http://127.0.0.1:${s.server.address().port}/api/openstack/regionone/nova/v2.1/servers/${SRV}`, { method: 'DELETE', headers: { 'x-auth-token': 'x' } });
  assert.equal(r.status, 502);
  await s.store.drain(2000);
  const rows = (await s.store.query({}, { limit: 5 })).items;
  assert.deepEqual([rows[0].outcome, rows[0].error], ['failed', 'upstream unavailable']);
  await s.stop();
});

test('keyset paging', async () => {
  const first = await events('tok-admin', '?limit=2');
  assert.equal(first.events.length, 2);
  assert.equal(first.has_more, true);
  const second = await events('tok-admin', `?limit=2&before_id=${first.next_before_id}`);
  assert.ok(second.events.every((e) => e.id < first.next_before_id));
});

test('partition plan adds upcoming months and drops expired ones', () => {
  const p = plan({ existing: ['p202601', 'p202609', 'p202610', 'pmax'], now: new Date('2026-10-20T00:00:00Z'), retentionDays: 180 });
  assert.deepEqual(p.add.map((x) => x.name), ['p202611', 'p202612', 'p202701']);
  assert.deepEqual(p.add.map((x) => x.lessThan), ['2026-12-01', '2027-01-01', '2027-02-01']);
  assert.deepEqual(p.drop, ['p202601']);
});

// ---- rate limiting: second instance, RPS=1 BURST=3 LOGIN_PER_MIN=2 ----
const callLimited = (path, { method = 'GET', headers = {}, body } = {}) =>
  fetch(`${baseLimited}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const eventsLimited = async (qs = '') => (await callLimited(`/audit-api/events${qs}`, { headers: { 'x-auth-token': 'tok-admin' } })).json();
const NOVA = '/api/openstack/regionone/nova/v2.1/servers';
const LOGIN = '/api/openstack/skyline/api/v1/login';

test('GET flood with one token is limited per user, other users are unaffected', async () => {
  await eventsLimited(); // warms the identity cache for tok-admin
  await callLimited('/audit-api/events', { headers: { 'x-auth-token': 'tok-user' } }); // and for tok-user
  const codes = [];
  let last;
  for (let i = 0; i < 4; i += 1) {
    last = await callLimited(NOVA, { headers: { 'x-auth-token': 'tok-user' } });
    codes.push(last.status);
  }
  assert.deepEqual(codes, [200, 200, 200, 429]);
  assert.ok(Number(last.headers.get('retry-after')) >= 1);
  assert.match(last.headers.get('content-type'), /application\/json/);
  const body = await last.json();
  assert.equal(body.error, 'rate_limited');
  assert.ok(body.retry_after >= 1);
  assert.equal((await callLimited(NOVA, { headers: { 'x-auth-token': 'tok-admin' } })).status, 200);
});

test('rate limited event is audited once per minute per user', async () => {
  await callLimited('/audit-api/events', { headers: { 'x-auth-token': 'tok-dave' } }); // warm identity
  const codes = [];
  for (let i = 0; i < 5; i += 1) codes.push((await callLimited(NOVA, { headers: { 'x-auth-token': 'tok-dave' } })).status);
  assert.deepEqual(codes, [200, 200, 200, 429, 429]);
  await svcLimited.store.drain(2000);
  const list = (await eventsLimited('?limit=200')).events.filter((e) => e.action === 'Rate Limited' && e.user_name === 'dave');
  assert.equal(list.length, 1);
  assert.equal(list[0].http_status, 429);
  assert.equal(list[0].outcome, 'failed');
  assert.equal(list[0].service, 'audit-proxy');
  assert.match(list[0].error, /^rate limited \(\d+ s\), 1 refused since the previous report$/);
});

test('login is limited per client IP', async () => {
  const login = () => callLimited(LOGIN, { method: 'POST', headers: { 'x-real-ip': '8.8.8.8' }, body: { username: 'x', password: 'y' } });
  assert.equal((await login()).status, 200);
  assert.equal((await login()).status, 200);
  const r = await login();
  assert.equal(r.status, 429);
  assert.equal((await r.json()).error, 'rate_limited');
});

test('forged X-Forwarded-For is ignored for client_ip', async () => {
  const login = (headers) => callLimited(LOGIN, { method: 'POST', headers, body: { username: 'x', password: 'y' } });
  assert.equal((await login({ 'x-forwarded-for': '1.2.3.4', 'x-real-ip': '9.9.9.9' })).status, 200);
  assert.equal((await login({})).status, 200);
  await svcLimited.store.drain(2000);
  const ips = (await eventsLimited('?limit=200')).events.filter((e) => e.path.endsWith('/login') && e.action !== 'Rate Limited').map((e) => e.client_ip);
  assert.ok(ips.includes('9.9.9.9'));
  assert.ok(ips.includes('127.0.0.1'));
  assert.ok(!ips.includes('1.2.3.4'));
});

test('slow keystone does not delay proxying', async () => {
  await svcLimited.resolver.idle();
  const r = await callLimited(NOVA, { headers: { 'x-auth-token': 'tok-slow' } });
  assert.equal(r.status, 200);
  // the response arrived while Keystone still holds the token lookup
  assert.equal(svcLimited.resolver.inflight.size, 1);
  releaseSlow();
  await svcLimited.resolver.idle();
});

test('429 on a request with a body closes the connection', async () => {
  const hdr = { 'x-real-ip': '4.4.4.4' };
  for (let i = 0; i < 3; i += 1) await callLimited(NOVA, { headers: hdr });
  const r = await callLimited(NOVA, { method: 'POST', headers: hdr, body: { a: 1 } });
  assert.equal(r.status, 429);
  assert.equal(r.headers.get('connection'), 'close');
});

test('login limit cannot be bypassed with path variants', async () => {
  const hdr = { 'x-real-ip': '5.5.5.5' };
  const post = (path) => callLimited(path, { method: 'POST', headers: hdr, body: { username: 'x', password: 'y' } });
  assert.notEqual((await post('/api/openstack/skyline/api/v1/%6Cogin')).status, 429);
  assert.notEqual((await post('/api/openstack/skyline/api/v1//login')).status, 429);
  assert.equal((await post('/api/openstack/skyline/api/v1/./login')).status, 429);
  assert.equal((await post(LOGIN)).status, 429);
});

test('rotating unknown tokens are charged to the client IP', async () => {
  const codes = [];
  for (let i = 0; i < 5; i += 1) codes.push((await callLimited(NOVA, { headers: { 'x-auth-token': 'bogus-' + i, 'x-real-ip': '7.7.7.7' } })).status);
  assert.deepEqual(codes.slice(0, 3).concat(codes[4]), [200, 200, 200, 429]);
  assert.equal(codes[3], 429);
});

test('parallel requests with one uncached token cause one keystone lookup', async () => {
  const hdr = { 'x-auth-token': 'tok-fan', 'x-real-ip': '6.6.6.6' };
  const rs = await Promise.all(Array.from({ length: 6 }, () => callLimited(NOVA, { headers: hdr })));
  assert.ok(rs.some((r) => r.status === 429));
  await svcLimited.resolver.idle();
  assert.equal(keystoneCalls['tok-fan'], 1);
});

const postFrom = (ip, path) => callLimited(path, { method: 'POST', headers: { 'x-real-ip': ip }, body: { username: 'x', password: 'y' } });

test('a login padded past the audit path limit counts against the login bucket', async () => {
  const padded = '/api' + '/'.repeat(600) + 'openstack/skyline/api/v1/login';
  const codes = [];
  for (let i = 0; i < 3; i += 1) codes.push((await postFrom('11.0.0.1', padded)).status);
  assert.notEqual(codes[0], 429);
  assert.notEqual(codes[1], 429);
  assert.equal(codes[2], 429); // login burst is 2, the api burst 3
});

test('overlong paths are charged to the login bucket', async () => {
  const path = `${NOVA}/${'a'.repeat(2100)}`;
  const codes = [];
  for (let i = 0; i < 3; i += 1) codes.push((await callLimited(path, { headers: { 'x-real-ip': '11.0.0.2' } })).status);
  assert.deepEqual(codes, [200, 200, 429]);
});

test('login/totp shares the login bucket', async () => {
  const codes = [];
  for (let i = 0; i < 3; i += 1) codes.push((await postFrom('11.0.0.3', `${LOGIN}/totp`)).status);
  assert.notEqual(codes[0], 429);
  assert.notEqual(codes[1], 429);
  assert.equal(codes[2], 429);
});

test('POST keystone auth/tokens is limited per IP; GET is not a login', async () => {
  const AUTH = '/api/openstack/regionone/keystone/v3/auth/tokens';
  const posts = [];
  for (let i = 0; i < 3; i += 1) posts.push((await postFrom('11.0.0.4', i === 1 ? `${AUTH}/` : AUTH)).status);
  assert.deepEqual(posts, [202, 202, 429]);
  const gets = [];
  for (let i = 0; i < 3; i += 1) gets.push((await callLimited(AUTH, { headers: { 'x-real-ip': '11.0.0.5' } })).status);
  assert.deepEqual(gets, [200, 200, 200]);
});

test('login and api refusals from one IP are reported separately', async () => {
  for (let i = 0; i < 3; i += 1) await postFrom('11.0.0.6', LOGIN);
  for (let i = 0; i < 4; i += 1) await callLimited(NOVA, { headers: { 'x-real-ip': '11.0.0.6' } });
  await svcLimited.store.drain(2000);
  const list = (await eventsLimited('?limit=200')).events.filter((e) => e.action === 'Rate Limited' && e.client_ip === '11.0.0.6');
  assert.equal(list.length, 2);
});

test('adjutant requests are proxied without the prefix and audited', async () => {
  const r = await call('/adjutant-api/v1/actions/RequestProject', {
    method: 'POST',
    headers: { 'x-auth-token': 'tok-user' },
    body: { project_name: 'team-a', description: 'lab' },
  });
  assert.equal(r.status, 201);
  assert.equal((await r.json()).path, '/v1/actions/RequestProject');
  const g = await call('/adjutant-api/v1', { headers: { 'x-auth-token': 'tok-user' } });
  assert.equal((await g.json()).path, '/v1');
  await settle();
  const e = (await events('tok-admin', '?service=adjutant')).events[0];
  assert.equal(e.action, 'Request Project');
  assert.equal(e.resource_name, 'team-a');
});
