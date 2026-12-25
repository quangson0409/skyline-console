import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../src/mapper.js';
import { fieldNames, errorMessage, cleanPath, requestDetails, createdResource } from '../src/redact.js';

const SRV = '3b8c8c52-0000-4000-8000-000000000001';
const api = (method, path, body) => classify({ kind: 'api', method, path, body });

test('GET / HEAD are never audited', () => {
  assert.equal(api('GET', `/api/openstack/regionone/nova/v2.1/servers/${SRV}`), null);
  assert.equal(api('HEAD', '/api/openstack/regionone/nova/v2.1/servers'), null);
});

test('nova server actions get readable names', () => {
  const r = api('POST', `/api/openstack/regionone/nova/v2.1/servers/${SRV}/action`, { reboot: { type: 'SOFT' } });
  assert.equal(r.action, 'Reboot Instance');
  assert.equal(r.resource_type, 'Instance');
  assert.equal(r.resource_id, SRV);
  assert.equal(api('POST', `/api/openstack/regionone/nova/v2.1/servers/${SRV}/action`, { reboot: { type: 'HARD' } }).action, 'Hard Reboot Instance');
  const snap = api('POST', `/api/openstack/regionone/nova/v2.1/servers/${SRV}/action`, { createImage: { name: 'snap-1' } });
  assert.equal(snap.action, 'Create Instance Snapshot');
  assert.equal(snap.resource_name, 'snap-1');
});

test('console url / policy POSTs are read-only and skipped', () => {
  assert.equal(api('POST', `/api/openstack/regionone/nova/v2.1/servers/${SRV}/remote-consoles`, { remote_console: {} }), null);
  assert.equal(api('POST', `/api/openstack/regionone/nova/v2.1/servers/${SRV}/action`, { 'os-getVNCConsole': { type: 'novnc' } }), null);
  assert.equal(api('POST', '/api/openstack/skyline/api/v1/policies', {}), null);
});

test('create / update / delete on other services', () => {
  const c = api('POST', '/api/openstack/regionone/neutron/v2.0/networks', { network: { name: 'net-1', admin_state_up: true } });
  assert.deepEqual([c.service, c.action, c.resource_name], ['neutron', 'Create Network', 'net-1']);
  const d = api('DELETE', '/api/openstack/regionone/cinder/v3/0123456789abcdef0123456789abcdef/volumes/3b8c8c52-0000-4000-8000-000000000002');
  assert.deepEqual([d.service, d.action, d.resource_id], ['cinder', 'Delete Volume', '3b8c8c52-0000-4000-8000-000000000002']);
  const u = api('PUT', '/api/openstack/regionone/neutron/v2.0/routers/3b8c8c52-0000-4000-8000-000000000003/add_router_interface', { subnet_id: 'x' });
  assert.equal(u.action, 'Add Router Interface (Router)');
  const lb = api('DELETE', '/api/openstack/regionone/octavia/v2/lbaas/loadbalancers/3b8c8c52-0000-4000-8000-000000000004');
  assert.deepEqual([lb.action, lb.resource_type], ['Delete Load Balancer', 'Load Balancer']);
});

test('skyline session events', () => {
  const l = api('POST', '/api/openstack/skyline/api/v1/login', { username: 'u', password: 'secret' });
  assert.equal(l.action, 'Login');
  assert.equal(l.login, true);
  assert.equal(l.resource_name, null);
});

test('swift objects and unknown paths', () => {
  const o = api('DELETE', '/api/openstack/regionone/swift/v1/AUTH_abc/cont/dir/x.txt');
  assert.deepEqual([o.action, o.resource_id, o.resource_name], ['Delete Object', 'dir/x.txt', 'cont']);
  assert.match(api('POST', '/api/something/else').action, /^POST /);
});

test('backup-scheduler routes', () => {
  const run = classify({ kind: 'scheduler', method: 'POST', path: '/scheduler-api/schedules/12/run' });
  assert.deepEqual([run.service, run.action, run.resource_id], ['backup-scheduler', 'Run Backup Schedule Now', '12']);
  const create = classify({ kind: 'scheduler', method: 'POST', path: '/scheduler-api/schedules', body: { name: 'nightly', credential: { secret: 'x' } } });
  assert.deepEqual([create.action, create.resource_name], ['Create Backup Schedule', 'nightly']);
  assert.equal(classify({ kind: 'scheduler', method: 'POST', path: '/scheduler-api/cron/preview' }), null);
  const bk = classify({ kind: 'cinder', method: 'POST', path: '/upstream/cinder/v3/0123456789abcdef0123456789abcdef/backups', body: { backup: { name: 'b' } } });
  assert.deepEqual([bk.service, bk.action], ['cinder', 'Create Volume Backup']);
});

test('redaction keeps field names only', () => {
  assert.deepEqual(fieldNames({ server: { name: 'a', adminPass: 'p', user_data: 'zzz', metadata: { k: 'v' } } }), ['server.adminPass', 'server.metadata', 'server.name', 'server.user_data']);
  assert.equal(cleanPath('/a/b?token=abc#x'), '/a/b');
  assert.equal(errorMessage({ error: { message: 'Quota exceeded' } }), 'Quota exceeded');
  assert.equal(errorMessage({ NeutronError: { message: 'bad cidr' } }), 'bad cidr');
});

test('network log calls are named', () => {
  const LOG = '3b8c8c52-0000-4000-8000-0000000000a1';
  const base = '/api/openstack/regionone/neutron/v2.0/log/logs';
  const pick = (r) => [r.action, r.resource_type, r.resource_id, r.resource_name];
  assert.deepEqual(pick(api('POST', base, { log: { name: 'l1' } })), ['Create Network Log', 'Network Log', null, 'l1']);
  assert.deepEqual(pick(api('PUT', `${base}/${LOG}`, { log: { enabled: false } })), ['Update Network Log', 'Network Log', LOG, null]);
  assert.deepEqual(pick(api('DELETE', `${base}/${LOG}`)), ['Delete Network Log', 'Network Log', LOG, null]);
});

test('requestDetails masks secret looking keys at any depth and keeps the rest', () => {
  const body = {
    server: {
      name: 'vm1',
      key_name: 'ops',
      adminPass: 'p1',
      user_data: 'IyEvYmlu',
      metadata: { owner: 'team-a', db_password: 'p2' },
      networks: [{ uuid: 'n1' }],
    },
    auth: { identity: { password: { user: { name: 'bob', password: 'p3' } } } },
    application_credential: { secret: 'p4' },
    keypair: { name: 'k', public_key: 'ssh-rsa AAA' },
    token: 't',
  };
  const d = JSON.parse(requestDetails(body));
  assert.deepEqual(d.server, { name: 'vm1', key_name: 'ops', adminPass: '***', user_data: '***', metadata: { owner: 'team-a', db_password: '***' }, networks: [{ uuid: 'n1' }] });
  assert.equal(d.auth.identity.password, '***');
  assert.equal(d.application_credential, '***'); // the whole object: its key name looks secret
  assert.deepEqual(d.keypair, { name: 'k', public_key: '***' });
  assert.equal(d.token, '***');
  for (const s of ['p1', 'p2', 'p3', 'p4', 'IyEvYmlu', 'AAA']) assert.ok(!JSON.stringify(d).includes(s), s);
});

test('requestDetails bounds strings, lists and size', () => {
  assert.equal(requestDetails(null), null);
  assert.equal(requestDetails({}), null);
  const d = JSON.parse(requestDetails({ a: 'x'.repeat(500), list: Array.from({ length: 15 }, (_, i) => i) }));
  assert.equal(d.a.length, 201);
  assert.equal(d.list.length, 11);
  const big = requestDetails({ port: Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`k${i}`, { nested: 'v'.repeat(100) }])) });
  assert.ok(big.length <= 2000);
  assert.equal(JSON.parse(big).k0, '{…}');
});

test('createdResource reads { type: { id, name } } and { id, name }', () => {
  assert.deepEqual(createdResource({ security_group_rule: { id: 'r1' } }), { id: 'r1', name: null });
  assert.deepEqual(createdResource({ server: { id: 's1', name: 'vm' } }), { id: 's1', name: 'vm' });
  assert.deepEqual(createdResource({ id: 'img', name: 'cirros' }), { id: 'img', name: 'cirros' });
  assert.equal(createdResource({ ok: true }), null);
  assert.equal(createdResource(null), null);
  assert.equal(createdResource([{ id: 'x' }]), null);
});

test('adjutant: quota and project requests, approve and cancel', () => {
  const q = classify({ kind: 'adjutant', method: 'POST', path: '/adjutant-api/v1/openstack/quotas', body: { size: 'medium', regions: ['HN'] } });
  assert.equal(q.service, 'adjutant');
  assert.equal(q.action, 'Request Quota Change');
  assert.equal(q.resource_name, 'medium');
  const p = classify({ kind: 'adjutant', method: 'POST', path: '/adjutant-api/v1/actions/RequestProject', body: { project_name: 'team-a' } });
  assert.equal(p.action, 'Request Project');
  assert.equal(p.resource_name, 'team-a');
  const c = classify({
    kind: 'adjutant',
    method: 'POST',
    path: '/adjutant-api/v1/actions/RequestCustomQuota',
    body: { quota: { nova: { cores: 40 }, cinder: { gigabytes: 2000 } }, regions: ['HN'] },
  });
  assert.equal(c.action, 'Request Custom Quota');
  assert.equal(c.resource_type, 'Quota Request');
  assert.equal(c.resource_name, 'nova.cores=40, cinder.gigabytes=2000');
  const id = 'a'.repeat(32);
  const ok = classify({ kind: 'adjutant', method: 'POST', path: `/adjutant-api/v1/tasks/${id}`, body: { approved: true } });
  assert.equal(ok.action, 'Approve Request');
  assert.equal(ok.resource_id, id);
  assert.equal(classify({ kind: 'adjutant', method: 'DELETE', path: `/adjutant-api/v1/tasks/${id}` }).action, 'Cancel Request');
  assert.equal(classify({ kind: 'adjutant', method: 'GET', path: '/adjutant-api/v1/tasks' }), null);
});

