import { randomUUID } from 'node:crypto';
import { loadConfig } from './config.js';
import { deriveKey } from './crypto.js';
import { Store } from './store.js';
import { DbStore } from './dbstore.js';
import { LeaseKeeper } from './lease.js';
import { openMariaDb } from './db.js';
import { Runner } from './runner.js';
import { createApp } from './server.js';

export const log = (level, msg) => console[level === 'error' ? 'error' : 'log'](`${new Date().toISOString()} ${level.toUpperCase()} ${msg}`);

/**
 * STORE=mariadb: the store and a leader lease on the shared database. Only the lease holder runs the runner; a write
 * that fails (database down, or fenced because the lease moved) makes this instance step down, and it reloads the
 * state from the database when it takes the lease again.
 */
async function haParts(cfg, logger, db, now) {
  const holder = `${cfg.nodeName}/${randomUUID().slice(0, 8)}`;
  const parts = { db, holder };
  parts.store = new DbStore(db, { holder, log: logger, now, onFailure: () => parts.lease.stepDown('a state write failed') });
  parts.lease = new LeaseKeeper({
    db,
    holder,
    ttlMs: cfg.leaseTtlSeconds * 1000,
    renewMs: cfg.leaseRenewSeconds * 1000,
    log: logger,
    now,
    onAcquire: async () => {
      await parts.store.load();
      parts.runner.start();
    },
    onLose: () => parts.runner.abort(),
  });
  return parts;
}

/**
 * Build and start the service. Returns { server, runner, store, cfg, lease, stop }.
 * deps.db replaces the MariaDB connection (tests run STORE=mariadb on node:sqlite); deps.now the lease clock.
 */
export async function startService(env = process.env, logger = log, deps = {}) {
  const cfg = loadConfig(env);
  const key = deriveKey(cfg.secret); // throws without SCHEDULER_SECRET
  const ha = cfg.store === 'mariadb' ? await haParts(cfg, logger, deps.db || (await openMariaDb(cfg.db)), deps.now || Date.now) : null;
  const store = ha ? ha.store : new Store(cfg.dataDir);
  const runner = new Runner({ cfg, store, key, log: logger });
  const isLeader = ha ? () => ha.lease.isLeader() : () => true;
  if (ha) {
    ha.runner = runner;
    runner.guard = isLeader;
  }
  const server = createApp({ cfg, store, key, runner, log: logger, isLeader });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(cfg.port, cfg.host, resolve);
  });
  if (ha) ha.lease.start();
  else runner.start();
  const where = ha ? `mariadb ${cfg.db.host}/${cfg.db.name} as ${ha.holder}` : cfg.dataDir;
  logger('info', `backup-scheduler listening on ${cfg.host}:${server.address().port} (tz=${cfg.timezone}, store=${where})`);
  const stop = async () => {
    await new Promise((r) => server.close(r));
    server.closeAllConnections?.();
    // runs in progress stop at their next step and record it while the lease is still held
    await runner.stop();
    if (ha) await ha.lease.stop(); // frees the lease so another node takes over at once
    if (ha && !deps.db) await ha.db.close();
  };
  return { server, runner, store, cfg, lease: ha?.lease || null, stop };
}

import { fileURLToPath } from 'node:url';
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const svc = await startService();
    const shutdown = async (sig) => {
      log('info', `${sig} received, shutting down`);
      await svc.stop();
      process.exit(0);
    };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  } catch (e) {
    log('error', `startup failed: ${e.message}`);
    process.exit(1);
  }
}
