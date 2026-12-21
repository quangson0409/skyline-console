// Copy a STORE=file state.json into the STORE=mariadb database (HA cut over). Safe to run again: rows are upserted.
// Refuses while a scheduler holds the lease: stop every instance first, so nothing writes during the copy.
//
//   DB_HOST=10.0.29.10 DB_USER=scheduler_app DB_PASSWORD=... node scripts/migrate-state.js /data/state.json
import { readFileSync } from 'node:fs';
import { openMariaDb } from '../src/db.js';
import { DbStore } from '../src/dbstore.js';

const file = process.argv[2];
if (!file) {
  console.error('usage: node scripts/migrate-state.js <state.json>');
  process.exit(2);
}
const state = JSON.parse(readFileSync(file, 'utf8'));
const env = process.env;
if (!env.DB_PASSWORD) {
  console.error('DB_PASSWORD is required');
  process.exit(2);
}
const db = await openMariaDb({
  host: env.DB_HOST || '127.0.0.1',
  port: Number.parseInt(env.DB_PORT || '3306', 10),
  user: env.DB_USER || 'scheduler_app',
  password: env.DB_PASSWORD,
  name: env.DB_NAME || 'skyline_scheduler',
});
try {
  const [lease] = await db.query("SELECT holder, expires_at FROM leases WHERE name = 'scheduler'");
  if (lease && Number(lease.expires_at) > Date.now()) {
    console.error(`a scheduler (${lease.holder}) holds the lease: stop every instance first`);
    process.exitCode = 1;
  } else {
    await DbStore.importState(db, state);
    const [{ n: schedules }] = await db.query('SELECT COUNT(*) AS n FROM schedules');
    const [{ n: runs }] = await db.query('SELECT COUNT(*) AS n FROM runs');
    const want = Object.keys(state.schedules || {}).length;
    console.log(`imported ${want} schedule(s) and ${Object.values(state.runs || {}).flat().length} run(s); database now holds ${schedules} schedule(s), ${runs} run(s)`);
  }
} finally {
  await db.close();
}
