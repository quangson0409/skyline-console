import { hostname } from 'node:os';
import { resolve } from 'node:path';
import { assertTimezone } from './cron.js';

const int = (v, d) => (v === undefined || v === '' ? d : Number.parseInt(v, 10));

export function loadConfig(env = process.env) {
  const cfg = {
    host: env.HOST || '0.0.0.0',
    port: int(env.PORT, 8787),
    dataDir: resolve(env.DATA_DIR || './data'),
    keystoneUrl: env.KEYSTONE_URL || '',
    cinderUrl: env.CINDER_URL || '',
    cinderInterface: env.CINDER_INTERFACE || 'public',
    regionName: env.REGION_NAME || '',
    secret: env.SCHEDULER_SECRET || '',
    timezone: env.TZ || 'UTC',
    tickSeconds: int(env.TICK_SECONDS, 30),
    pollMs: int(env.BACKUP_POLL_MS, 5000),
    backupWaitSeconds: int(env.BACKUP_WAIT_SECONDS, 6 * 3600),
    deleteWaitSeconds: int(env.DELETE_WAIT_SECONDS, 600),
    minIntervalMinutes: int(env.MIN_INTERVAL_MINUTES, 5),
    adminRole: env.ADMIN_ROLE || 'admin',
    maxVms: int(env.MAX_VMS_PER_SCHEDULE, 30),
    runMaxHours: int(env.RUN_MAX_HOURS, 24),
    maxConcurrentRuns: int(env.MAX_CONCURRENT_RUNS, 1),
    // audit-proxy: when set, Cinder calls identify the scheduler (point CINDER_URL at audit-proxy /upstream/cinder/...)
    auditSecret: env.AUDIT_INTERNAL_SECRET || '',
    // base URL of audit-proxy (e.g. http://audit-proxy:8788): the scheduler reports run / per volume results there
    auditUrl: (env.AUDIT_URL || '').replace(/\/+$/, ''),
    // file: state.json in DATA_DIR, one instance only. mariadb: shared state + leader lease, one instance per controller
    store: env.STORE || 'file',
    db: {
      host: env.DB_HOST || '127.0.0.1',
      port: int(env.DB_PORT, 3306),
      user: env.DB_USER || 'scheduler_app',
      password: env.DB_PASSWORD || '',
      name: env.DB_NAME || 'skyline_scheduler',
    },
    // lease holder id: NODE_NAME (the controller) + a per process suffix added in index.js
    nodeName: env.NODE_NAME || hostname(),
    leaseTtlSeconds: int(env.LEASE_TTL_SECONDS, 15),
    leaseRenewSeconds: int(env.LEASE_RENEW_SECONDS, 5),
  };
  if (!cfg.keystoneUrl) throw new Error('KEYSTONE_URL is required');
  if (!['file', 'mariadb'].includes(cfg.store)) throw new Error("STORE must be 'file' or 'mariadb'");
  if (cfg.store === 'mariadb' && !cfg.db.password) throw new Error('DB_PASSWORD is required with STORE=mariadb');
  if (cfg.leaseRenewSeconds * 2 >= cfg.leaseTtlSeconds) throw new Error('LEASE_RENEW_SECONDS must be under half of LEASE_TTL_SECONDS');
  assertTimezone(cfg.timezone);
  return cfg;
}
