import { DatabaseSync } from 'node:sqlite';

/**
 * The adapter surface of src/db.js on node:sqlite, so the tests run STORE=mariadb without a server. Several
 * instances given the same adapter share one database, like the controllers share Galera. Transactions run one at a
 * time (BEGIN IMMEDIATE), which stands in for the row lock of SELECT ... FOR UPDATE.
 */
export function openSqliteDb(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE IF NOT EXISTS schedules (id TEXT PRIMARY KEY, doc TEXT NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, schedule_id TEXT NOT NULL, started_at TEXT NOT NULL, doc TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS leases (name TEXT PRIMARY KEY, holder TEXT NOT NULL, expires_at INTEGER NOT NULL);
  `);
  const adapter = { down: false };
  const run = (sql, params = []) => {
    if (adapter.down) throw new Error('database unavailable');
    const st = db.prepare(sql);
    return /^\s*select/i.test(sql) ? st.all(...params) : st.run(...params);
  };
  let chain = Promise.resolve();
  return Object.assign(adapter, {
    forUpdate: '',
    onConflict: (cols) => `ON CONFLICT(id) DO UPDATE SET ${cols.map((c) => `${c} = excluded.${c}`).join(', ')}`,
    query: async (sql, params) => run(sql, params),
    transaction(fn) {
      const t = chain.then(async () => {
        run('BEGIN IMMEDIATE');
        try {
          const result = await fn(async (sql, params) => run(sql, params));
          db.exec('COMMIT');
          return result;
        } catch (e) {
          if (db.isTransaction) db.exec('ROLLBACK');
          throw e;
        }
      });
      chain = t.catch(() => {});
      return t;
    },
    close: async () => db.close(),
    raw: db,
  });
}
