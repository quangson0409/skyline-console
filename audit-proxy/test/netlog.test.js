import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startService } from '../src/index.js';
import { parseAclLog, parseEntryQuery, buildSearch, toEntries, isLogId } from '../src/netlog.js';

const ID = 'd790e676-05ba-48df-b642-16eb4f0f84a1';
const TCP =
  `name="neutron-${ID}", verdict=drop, severity=info, direction=to-lport: tcp,vlan_tci=0x0000,` +
  'dl_src=fa:16:3e:95:8d:6f,dl_dst=fa:16:3e:63:39:56,nw_src=10.0.29.5,nw_dst=192.168.50.209,nw_tos=0,nw_ecn=0,' +
  'nw_ttl=63,nw_frag=no,tp_src=39278,tp_dst=80,tcp_flags=syn';
const ICMP =
  `name="neutron-${ID}", verdict=allow, severity=info, direction=from-lport: icmp,vlan_tci=0x0000,` +
  'dl_src=fa:16:3e:d3:b4:48,dl_dst=fa:16:3e:9a:d9:7d,nw_src=10.0.0.67,nw_dst=192.168.100.11,nw_tos=0,nw_ecn=0,' +
  'nw_ttl=63,nw_frag=no,icmp_type=8,icmp_code=0';

test('parseAclLog: tcp drop line', () => {
  assert.deepEqual(parseAclLog(TCP), {
    name: `neutron-${ID}`,
    verdict: 'drop',
    severity: 'info',
    direction: 'to-lport',
    protocol: 'tcp',
    src_ip: '10.0.29.5',
    dst_ip: '192.168.50.209',
    src_port: 39278,
    dst_port: 80,
    tcp_flags: 'syn',
    icmp_type: null,
    icmp_code: null,
    src_mac: 'fa:16:3e:95:8d:6f',
    dst_mac: 'fa:16:3e:63:39:56',
  });
});

test('parseAclLog: icmp allow line, and non acl_log text', () => {
  const e = parseAclLog(ICMP);
  assert.deepEqual([e.verdict, e.direction, e.protocol, e.src_port, e.dst_port, e.icmp_type, e.icmp_code], [
    'allow',
    'from-lport',
    'icmp',
    null,
    null,
    8,
    0,
  ]);
  assert.equal(parseAclLog('Creating network log fair meter acl_log_meter_stateless'), null);
  assert.equal(parseAclLog(undefined), null);
});

test('parseEntryQuery validates every filter', () => {
  const q = (s) => parseEntryQuery(new URLSearchParams(s));
  assert.deepEqual(q('').params, { limit: 100 });
  assert.equal(q('limit=9999').params.limit, 500);
  assert.deepEqual(q('verdict=drop&direction=to-lport&ip=10.0.29.5&port=80&before=1796611605157').params, {
    limit: 100,
    verdict: 'drop',
    direction: 'to-lport',
    ip: '10.0.29.5',
    port: 80,
    before: 1796611605157,
  });
  assert.equal(q('ip=fe80::1').params.ip, 'fe80::1');
  for (const bad of ['verdict=x', 'direction=up', 'ip=10.0.0.1"', 'ip=abc', 'port=70000', 'port=8.5', 'from=yesterday', 'before=-1']) {
    assert.ok(q(bad).error, bad);
  }
});

test('buildSearch filters on the ovn-controller lines of this log object only', () => {
  const body = buildSearch(ID, { limit: 50, verdict: 'drop', ip: '10.0.29.5', port: 80, before: 5 });
  assert.equal(body.size, 51);
  const f = body.query.bool.filter;
  assert.deepEqual(f[0], { match_phrase: { programname: 'ovn_controller' } });
  assert.deepEqual(f[1], { match_phrase: { Payload: `neutron-${ID}` } });
  assert.equal(f[2].range['@timestamp'].lt, 5);
  assert.deepEqual(f[3], { match_phrase: { Payload: 'verdict=drop' } });
  assert.deepEqual(f[5].bool.should, [{ match_phrase: { Payload: 'tp_src=80' } }, { match_phrase: { Payload: 'tp_dst=80' } }]);
});

test('toEntries pages with next_before and skips unparsable hits', () => {
  const hit = (n, payload) => ({ _id: `h${n}`, sort: [n], _source: { '@timestamp': `t${n}`, Hostname: 'lab-compute-00', Payload: payload } });
  const out = toEntries({ hits: { total: { value: 3, relation: 'eq' }, hits: [hit(3, TCP), hit(2, 'noise'), hit(1, ICMP)] } }, { limit: 2 });
  assert.deepEqual(out.entries.map((e) => [e.id, e.host, e.ts]), [['h3', 'lab-compute-00', 't3']]);
  assert.deepEqual([out.total, out.has_more, out.next_before], [3, true, 2]);
});

test('isLogId accepts only uuids', () => {
  assert.equal(isLogId(ID), true);
  assert.equal(isLogId('../x'), false);
});

/* ---------------- endpoint ---------------- */

const listen = (handler) =>
  new Promise((resolve) => {
    const s = http.createServer(handler);
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
const USERS = { 'tok-admin': ['admin'], 'tok-user': ['member'] };
let keystone;
let opensearch;
let svc;
let svcOff;
let seen;

before(async () => {
  keystone = await listen((req, res) => {
    const roles = USERS[req.headers['x-subject-token']];
    if (!roles) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ token: { user: { id: 'u', name: 'n' }, roles: roles.map((name) => ({ name })) } }));
  });
  opensearch = await listen((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      seen = { url: req.url, body: JSON.parse(Buffer.concat(chunks).toString()) };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ hits: { total: { value: 1, relation: 'eq' }, hits: [{ _id: 'a', sort: [9], _source: { '@timestamp': 't', Hostname: 'c0', Payload: TCP } }] } }));
    });
  });
  const env = {
    PORT: '0',
    HOST: '127.0.0.1',
    DB_DRIVER: 'sqlite',
    SQLITE_PATH: ':memory:',
    KEYSTONE_URL: `http://127.0.0.1:${keystone.address().port}`,
  };
  svc = await startService({ ...env, OPENSEARCH_URL: `http://127.0.0.1:${opensearch.address().port}/` }, () => {});
  svcOff = await startService(env, () => {});
});

after(async () => {
  await svc.stop();
  await svcOff.stop();
  keystone.close();
  opensearch.close();
});

const get = (s, path, token) =>
  fetch(`http://127.0.0.1:${s.server.address().port}${path}`, { headers: token ? { 'x-auth-token': token } : {} });

test('endpoint: admin gets parsed entries from flog-*', async () => {
  const r = await get(svc, `/audit-api/network-logs/${ID}/entries?verdict=drop`, 'tok-admin');
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(seen.url, '/flog-*/_search');
  assert.deepEqual(seen.body.query.bool.filter[2], { match_phrase: { Payload: 'verdict=drop' } });
  assert.deepEqual([body.total, body.has_more, body.entries[0].dst_port, body.entries[0].host], [1, false, 80, 'c0']);
});

test('endpoint: auth, role, id, filter and configuration errors', async () => {
  assert.equal((await get(svc, `/audit-api/network-logs/${ID}/entries`)).status, 401);
  assert.equal((await get(svc, `/audit-api/network-logs/${ID}/entries`, 'tok-user')).status, 403);
  assert.equal((await get(svc, '/audit-api/network-logs/not-a-uuid/entries', 'tok-admin')).status, 400);
  assert.equal((await get(svc, `/audit-api/network-logs/${ID}/entries?port=x`, 'tok-admin')).status, 400);
  assert.equal((await get(svcOff, `/audit-api/network-logs/${ID}/entries`, 'tok-admin')).status, 503);
});
