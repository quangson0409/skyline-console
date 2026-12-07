/** In-memory token bucket limiter, one bucket per key. */
export class RateLimiter {
  constructor({ rate, burst, maxKeys, now = Date.now }) {
    this.rate = rate; // tokens per second
    this.burst = burst;
    this.maxKeys = maxKeys;
    this.now = now;
    this.buckets = new Map(); // key -> { tokens, ts }
  }

  get size() {
    return this.buckets.size;
  }

  #refill(b, t) {
    const elapsed = Math.max(0, t - b.ts) / 1000;
    b.tokens = Math.min(this.burst, b.tokens + elapsed * this.rate);
    b.ts = t;
  }

  #evict(t) {
    for (const [k, b] of this.buckets) {
      this.#refill(b, t);
      if (b.tokens >= this.burst) this.buckets.delete(k);
    }
    // none were full again: drop the least recently used key (take() re-inserts a key on every call)
    if (this.buckets.size >= this.maxKeys) {
      const oldest = this.buckets.keys().next().value;
      this.buckets.delete(oldest);
    }
  }

  take(key) {
    const t = this.now();
    let b = this.buckets.get(key);
    if (b) {
      this.#refill(b, t);
      this.buckets.delete(key); // move to the end: Map order is recency
      this.buckets.set(key, b);
    } else {
      if (this.buckets.size >= this.maxKeys) this.#evict(t);
      b = { tokens: this.burst, ts: t };
      this.buckets.set(key, b);
    }
    if (b.tokens >= 1) {
      b.tokens -= 1;
      return { ok: true, retryAfter: 0 };
    }
    // epsilon keeps float noise (e.g. 6.000000000000001) from adding a second
    const wait = Math.ceil((1 - b.tokens) / this.rate - 1e-9);
    return { ok: false, retryAfter: Math.max(1, wait) };
  }
}

const REPORT_EVERY_MS = 60_000;
const REPORT_MAX_KEYS = 20_000;
const reported = new Map(); // key -> last report time

/** true at most once per key per 60 s, so a flood is logged without being amplified */
export function shouldReport(key, now = Date.now()) {
  const last = reported.get(key);
  if (last !== undefined && now - last < REPORT_EVERY_MS) return false;
  if (last === undefined && reported.size >= REPORT_MAX_KEYS) {
    for (const [k, ts] of reported) if (now - ts >= REPORT_EVERY_MS) reported.delete(k);
    if (reported.size >= REPORT_MAX_KEYS) reported.delete(reported.keys().next().value);
  }
  reported.delete(key); // re-insert so insertion order follows last report
  reported.set(key, now);
  return true;
}

export function isExempt(roles, exemptRoles) {
  if (!Array.isArray(roles) || !Array.isArray(exemptRoles)) return false;
  return roles.some((r) => exemptRoles.includes(r));
}
