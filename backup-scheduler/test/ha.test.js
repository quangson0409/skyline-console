import test from 'node:test';
import assert from 'node:assert/strict';
import { startService } from '../src/index.js';
import { DbStore, FencedError } from '../src/dbstore.js';
import { MAX_RUNS } from '../src/store.js';
import { openSqliteDb } from './helpers/sqlite-db.js';

const silent = () => {};
const T0 = Date.parse('2030-01-01T00:00:00Z');

const env = {
  STORE: 'mariadb',
  DB_PASSWORD: 'unused-with-an-injected-db',
  KEYSTONE_URL: 'http://127.0.0.1:9',
  SCHEDULER_SECRET: 'ha-test-secret-ha-test-secret',
  HOST: '127.0.0.1',
  PORT: '0',
  TICK_SECONDS: '3600',
  LEASE_TTL_SECONDS: '15',
  LEASE_RENEW_SECONDS: '5',
};

const schedule = (id) => ({ id, name: id, project_id: 'p1', enabled: false, cron: '0 3 * * *', next_run: null, created_at: '2030-01-01T00:00:00Z', updated_at: '2030-01-01T00:00:00Z' });
const run = (id, scheduleId, startedAt, status = 'success') => ({ id, schedule_id: scheduleId, status, started_at: startedAt, items: [] });

async function cluster() {
  const db = openSqliteDb();
  const clock = { t: T0 };
  const deps = { db, now: () => clock.t };
  const nodes = [];
  for (const name of ['ctl-0', 'ctl-1']) {
    // eslint-disable-next-line no-await-in-loop
    const svc = await startService({ ...env, NODE_NAME: name }, silent, deps);
    // eslint-disable-next-line no-await-in-loop
    await svc.lease.step(); // the first step of the lease loop may still be running: this one settles the election
    nodes.push(svc);
  }
  const url = (svc, path) => `http://127.0.0.1:${svc.server.address().port}/api/v1${path}`;
  const stopAll = () => Promise.all(nodes.map((n) => n.stop().catch(() => {})));
  return { db, clock, nodes, url, stopAll };
}

test('DbStore: changes survive a reload, the run list is trimmed, a delete removes the runs', async () => {
  const db = openSqliteDb();
  await db.query('INSERT INTO leases (name, holder, expires_at) VALUES (?, ?, ?)', ['scheduler', 'me', T0 + 15000]);
  const store = new DbStore(db, { holder: 'me', now: () => T0 });
  store.putSchedule(schedule('s1'));
  store.putSchedule(schedule('s2'));
  for (let i = 0; i < MAX_RUNS + 5; i++) store.putRun(run(`r${String(i).padStart(3, '0')}`, 's1', `2030-01-01T00:${String(i).padStart(3, '0')}`));
  store.putRun(run('x1', 's2', '2030-01-01T01:00'));
  await store.deleteSchedule('s2');

  const fresh = new DbStore(db, { holder: 'me', now: () => T0 });
  await fresh.load();
  assert.deepEqual(fresh.listSchedules().map((s) => s.id), ['s1']);
  const runs = fresh.listRuns('s1');
  assert.equal(runs.length, MAX_RUNS);
  assert.equal(runs[0].id, `r${String(MAX_RUNS + 4).padStart(3, '0')}`);
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM runs').get().n, MAX_RUNS);
});

test('DbStore: a write without the lease is refused and flush reports it', async () => {
  const db = openSqliteDb();
  await db.query('INSERT INTO leases (name, holder, expires_at) VALUES (?, ?, ?)', ['scheduler', 'other', T0 + 15000]);
  let failures = 0;
  const store = new DbStore(db, { holder: 'me', now: () => T0, onFailure: () => failures++ });
  const mark = store.mark();
  await assert.rejects(store.putSchedule(schedule('s1')), FencedError);
  await assert.rejects(store.flush(mark), /could not be saved/);
  assert.equal(failures, 1);
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM schedules').get().n, 0);
});

test('HA: one leader serves, the standby answers 503, the lease moves when the leader stops renewing', async () => {
  const { db, clock, nodes, url, stopAll } = await cluster();
  const [a, b] = nodes;
  try {
    assert.equal(a.lease.isLeader(), true);
    assert.equal(b.lease.isLeader(), false);
    assert.equal((await fetch(url(a, '/leader'))).status, 200);
    assert.equal((await fetch(url(b, '/leader'))).status, 503);
    assert.equal((await fetch(url(b, '/health'))).status, 200); // docker healthcheck: a standby is alive
    const standby = await fetch(url(b, '/schedules'), { headers: { 'X-Auth-Token': 't' } });
    assert.equal(standby.status, 503);
    assert.equal((await standby.json()).error.code, 'standby');

    // the leader writes a run, then hangs (no renewal) in the middle of it
    a.store.putSchedule(schedule('s1'));
    await a.store.putRun(run('r1', 's1', '2030-01-01T00:00:00Z', 'running'));

    clock.t += 15001;
    assert.equal(a.lease.isLeader(), false); // its own lease view expired before the database row did
    await b.lease.step();
    assert.equal(b.lease.isLeader(), true);
    // the new leader loaded the state and closed the run the old leader can never finish
    const taken = b.store.listRuns('s1')[0];
    assert.equal(taken.status, 'error');
    assert.match(taken.error, /failover/);

    // the old leader wakes up: its writes are fenced and it steps down
    await assert.rejects(a.store.putRun(run('r1', 's1', '2030-01-01T00:00:00Z', 'success')), FencedError);
    await a.lease.step();
    assert.equal(a.lease.leader, false);
    assert.equal(a.runner.active(), false);
    assert.equal(JSON.parse(db.raw.prepare('SELECT doc FROM runs WHERE id = ?').get('r1').doc).status, 'error');
  } finally {
    await stopAll();
  }
});

test('HA: a leader that loses the database steps down; a clean stop hands the lease over at once', async () => {
  const { db, nodes, url, stopAll } = await cluster();
  const [a, b] = nodes;
  try {
    db.down = true;
    await a.lease.step();
    assert.equal(a.lease.isLeader(), false);
    assert.equal(a.runner.active(), false);
    db.down = false;
    await a.lease.step(); // its row is still valid: it takes the lease back and reloads
    assert.equal(a.lease.isLeader(), true);
    assert.equal(a.runner.active(), true);

    await a.stop();
    await b.lease.step(); // no wait for the expiry: the lease was released
    assert.equal(b.lease.isLeader(), true);
    assert.equal((await fetch(url(b, '/leader'))).status, 200);
  } finally {
    await stopAll();
  }
});
