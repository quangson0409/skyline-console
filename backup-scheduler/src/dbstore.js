import { CachedStore, MAX_RUNS } from './store.js';

/** A write was refused because this instance no longer holds the leader lease. */
export class FencedError extends Error {}

const upsert = (db, table, row) => {
  const cols = Object.keys(row);
  return [
    `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')}) ${db.onConflict(cols.filter((c) => c !== 'id'))}`,
    Object.values(row),
  ];
};

const scheduleRow = (s) => ({ id: s.id, doc: JSON.stringify(s), updated_at: Date.parse(s.updated_at) || 0 });
const runRow = (r) => ({ id: r.id, schedule_id: r.schedule_id, started_at: r.started_at || '', doc: JSON.stringify(r) });

/** SQL of one change, built when the change is made: later edits of the same object go in their own write. */
function statements(db, change) {
  if (change.type === 'schedule') return [upsert(db, 'schedules', scheduleRow(change.schedule))];
  if (change.type === 'delete') {
    return [
      ['DELETE FROM runs WHERE schedule_id = ?', [change.id]],
      ['DELETE FROM schedules WHERE id = ?', [change.id]],
    ];
  }
  return [upsert(db, 'runs', runRow(change.run)), ...change.dropped.map((id) => ['DELETE FROM runs WHERE id = ?', [id]])];
}

/**
 * State in MariaDB (STORE=mariadb), shared by the scheduler instances on the controllers. Only the lease holder
 * writes: each write is one transaction that first checks, under a row lock, that the lease is still ours and not
 * expired (fencing), so a leader that lost its lease can never overwrite the new leader's state.
 * Writes run one after another in the order they were made.
 */
export class DbStore extends CachedStore {
  constructor(db, { lease = 'scheduler', holder, log, onFailure, now = Date.now } = {}) {
    super();
    this.now = now;
    this.db = db;
    this.lease = lease;
    this.holder = holder;
    this.log = log;
    this.onFailure = onFailure;
    this.tail = Promise.resolve();
    this.seq = 0;
    this.failedSeq = 0;
  }

  /** Replace the cache with what is in the database (on becoming leader). */
  async load() {
    const schedules = await this.db.query('SELECT doc FROM schedules');
    const runs = await this.db.query('SELECT doc FROM runs ORDER BY started_at, id');
    const state = { schedules: {}, runs: {} };
    for (const { doc } of schedules) {
      const s = JSON.parse(doc);
      state.schedules[s.id] = s;
    }
    for (const { doc } of runs) {
      const r = JSON.parse(doc);
      (state.runs[r.schedule_id] ||= []).push(r);
    }
    for (const list of Object.values(state.runs)) if (list.length > MAX_RUNS) list.splice(0, list.length - MAX_RUNS);
    this.state = state;
  }

  write(change) {
    const seq = ++this.seq;
    const sql = statements(this.db, change);
    const p = this.tail.then(() =>
      this.db.transaction(async (q) => {
        await this.checkLease(q);
        for (const [text, params] of sql) {
          // eslint-disable-next-line no-await-in-loop
          await q(text, params);
        }
      })
    );
    this.tail = p.catch((e) => {
      this.failedSeq = seq;
      this.log?.('error', `state write failed: ${e.message}`);
      this.onFailure?.(e);
    });
    p.catch(() => {}); // the failure is handled above; a caller that awaits p still sees it
    return p;
  }

  async checkLease(q) {
    const [row] = await q(`SELECT holder, expires_at FROM leases WHERE name = ?${this.db.forUpdate}`, [this.lease]);
    if (!row || row.holder !== this.holder || Number(row.expires_at) <= this.now()) {
      throw new FencedError('this instance no longer holds the scheduler lease');
    }
  }

  mark() {
    return this.seq;
  }

  /** Resolves once every write made so far is stored; rejects if one made after mark failed. */
  async flush(mark = 0) {
    await this.tail;
    if (this.failedSeq > mark) throw new Error('state could not be saved to the database');
  }

  /** One-off import of a state.json (scripts/migrate-state.js); no lease check: run it with every scheduler stopped. */
  static async importState(db, state) {
    await db.transaction(async (q) => {
      for (const s of Object.values(state.schedules || {})) {
        // eslint-disable-next-line no-await-in-loop
        await q(...upsert(db, 'schedules', scheduleRow(s)));
      }
      for (const r of Object.values(state.runs || {}).flat()) {
        // eslint-disable-next-line no-await-in-loop
        await q(...upsert(db, 'runs', runRow(r)));
      }
    });
  }
}
