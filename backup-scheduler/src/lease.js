/**
 * Leader election through one row of the leases table (active/passive scheduler on the controllers).
 *
 * Every renewMs each instance tries, in one transaction under a row lock, to take or extend the lease: it succeeds
 * when the row is free, expired or already its own. The holder runs the runner and serves the API; the others answer
 * 503. GET_LOCK is not used because Galera does not replicate it.
 *
 * Times are epoch ms from each node's clock (the controllers run NTP); a skew far below ttlMs is harmless.
 * A leader that cannot renew steps down at once, and also when its last successful renewal is older than
 * ttlMs - renewMs (a hung database call), so it stops before another node may take over.
 */
export class LeaseKeeper {
  constructor({ db, name = 'scheduler', holder, ttlMs, renewMs, log, onAcquire, onLose, now = Date.now }) {
    Object.assign(this, { db, name, holder, ttlMs, renewMs, log, onAcquire, onLose, now });
    this.leader = false;
    this.validUntil = 0;
    this.stopped = false;
    this.timer = null;
    this.watchdog = null;
  }

  isLeader(now = this.now()) {
    return this.leader && now < this.validUntil;
  }

  start() {
    this.watchdog = setInterval(() => {
      if (this.leader && !this.isLeader()) this.stepDown('lease renewal overdue');
    }, 1000);
    this.loop();
  }

  loop() {
    this.step()
      .catch((e) => this.log('error', `lease step failed: ${e.message}`))
      .finally(() => {
        if (!this.stopped) this.timer = setTimeout(() => this.loop(), this.renewMs);
      });
  }

  /** Take or extend the lease; true when this instance holds it until now + ttlMs. */
  async renew(now = this.now()) {
    return this.db.transaction(async (q) => {
      const [row] = await q(`SELECT holder, expires_at FROM leases WHERE name = ?${this.db.forUpdate}`, [this.name]);
      const expires = now + this.ttlMs;
      if (!row) {
        await q('INSERT INTO leases (name, holder, expires_at) VALUES (?, ?, ?)', [this.name, this.holder, expires]);
        return true;
      }
      if (row.holder !== this.holder && Number(row.expires_at) > now) return false;
      await q('UPDATE leases SET holder = ?, expires_at = ? WHERE name = ?', [this.holder, expires, this.name]);
      return true;
    });
  }

  async step(now = this.now()) {
    // expired in our own view (the watchdog had no chance yet): step down so a renewal reloads the state
    if (this.leader && !this.isLeader(now)) this.stepDown('lease renewal overdue');
    let held = false;
    try {
      held = await this.renew(now);
    } catch (e) {
      this.log('error', `lease renewal failed: ${e.message}`);
    }
    if (this.stopped) return;
    if (!held) {
      this.stepDown('lease lost');
      return;
    }
    // valid for less than the database expiry: this node stops before any other node may take over
    this.validUntil = now + this.ttlMs - this.renewMs;
    if (this.leader) return;
    try {
      await this.onAcquire();
      this.leader = true;
      this.log('info', `became leader (${this.holder})`);
    } catch (e) {
      this.log('error', `cannot take over as leader: ${e.message}`);
      await this.release();
    }
  }

  stepDown(reason) {
    if (!this.leader) return;
    this.leader = false;
    this.validUntil = 0;
    this.log('info', `stepping down: ${reason}`);
    this.onLose();
  }

  /** Give the lease up so another instance can take over at once (shutdown, failed takeover). */
  async release() {
    try {
      await this.db.query('UPDATE leases SET expires_at = 0 WHERE name = ? AND holder = ?', [this.name, this.holder]);
    } catch (e) {
      this.log('error', `lease release failed: ${e.message}`);
    }
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    clearInterval(this.watchdog);
    this.stepDown('shutting down');
    await this.release();
  }
}
