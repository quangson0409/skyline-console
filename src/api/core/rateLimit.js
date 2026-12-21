// Shared 429 back-off state: while paused, background polling is skipped.
const DEFAULT_RETRY_SECONDS = 10;

let pausedUntil = 0;

/** Retry-After is delta-seconds or an HTTP date. Returns whole seconds, at least 1. */
export const parseRetryAfter = (value, now = Date.now()) => {
  const text = String(value ?? '').trim();
  if (/^\d+$/.test(text)) return Math.max(1, Number(text));
  const date = text ? Date.parse(text) : NaN;
  if (Number.isNaN(date)) return DEFAULT_RETRY_SECONDS;
  return Math.max(1, Math.ceil((date - now) / 1000));
};

export const noteRateLimited = (seconds, now = Date.now()) => {
  pausedUntil = Math.max(pausedUntil, now + seconds * 1000);
};

/** Milliseconds left of the pause, 0 when free. */
export const rateLimitedFor = (now = Date.now()) => Math.max(0, pausedUntil - now);

/** true for an axios error answered with 429 (client.js already showed the back-off warning) */
export const isRateLimitedError = (err) => err?.response?.status === 429;
