import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync, openSync, fsyncSync, closeSync } from 'node:fs';
import { join } from 'node:path';

export const MAX_RUNS = 50;

/**
 * Schedules and runs held in memory. Reads never wait; every change is handed to write(change), which a subclass
 * persists. put / delete return the promise of that write, so an API handler can wait for it; the runner does not.
 */
export class CachedStore {
  constructor() {
    this.state = { schedules: {}, runs: {} };
  }

  listSchedules() {
    return Object.values(this.state.schedules);
  }

  getSchedule(id) {
    return this.state.schedules[id] || null;
  }

  putSchedule(s) {
    this.state.schedules[s.id] = s;
    return this.write({ type: 'schedule', schedule: s });
  }

  deleteSchedule(id) {
    delete this.state.schedules[id];
    delete this.state.runs[id];
    return this.write({ type: 'delete', id });
  }

  /** newest first */
  listRuns(scheduleId) {
    return [...(this.state.runs[scheduleId] || [])].reverse();
  }

  /** Insert or replace a run (by id); keeps the last MAX_RUNS. */
  putRun(run) {
    const list = (this.state.runs[run.schedule_id] ||= []);
    const i = list.findIndex((r) => r.id === run.id);
    if (i >= 0) list[i] = run;
    else list.push(run);
    const dropped = list.length > MAX_RUNS ? list.splice(0, list.length - MAX_RUNS).map((r) => r.id) : [];
    return this.write({ type: 'run', run, dropped });
  }

  allRuns() {
    return Object.values(this.state.runs).flat();
  }

  /** A position in the write sequence; flush(mark) fails if a write made after it failed. */
  mark() {
    return 0;
  }

  async flush() {}
}

/** JSON file state with atomic writes (tmp + rename). Single process only: STORE=file (dev, tests, one node). */
export class Store extends CachedStore {
  constructor(dir) {
    super();
    this.dir = dir;
    this.file = join(dir, 'state.json');
    mkdirSync(dir, { recursive: true });
    if (existsSync(this.file)) {
      this.state = { schedules: {}, runs: {}, ...JSON.parse(readFileSync(this.file, 'utf8')) };
    }
  }

  write() {
    this.save();
    return Promise.resolve();
  }

  save() {
    const tmp = `${this.file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state), { mode: 0o600 });
    const fd = openSync(tmp, 'r+');
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, this.file);
  }
}
