import { describe, expect, it } from 'vitest';

const { parseRetryAfter, noteRateLimited, rateLimitedFor, isRateLimitedError } = await import('./rateLimit');

describe('parseRetryAfter', () => {
  it('reads seconds', () => {
    expect(parseRetryAfter('7')).toBe(7);
    expect(parseRetryAfter(7)).toBe(7);
  });

  it('clamps to at least 1 second', () => {
    expect(parseRetryAfter('0')).toBe(1);
  });

  it('defaults to 10 when unparsable', () => {
    expect(parseRetryAfter('abc')).toBe(10);
    expect(parseRetryAfter(undefined)).toBe(10);
  });

  it('reads an HTTP date', () => {
    const s = parseRetryAfter(new Date(Date.now() + 30000).toUTCString());
    expect(s).toBeGreaterThanOrEqual(29);
    expect(s).toBeLessThanOrEqual(31);
  });
});

describe('rateLimitedFor', () => {
  it('reports the remaining pause', () => {
    noteRateLimited(5, 1000);
    expect(rateLimitedFor(3000)).toBe(3000);
    expect(rateLimitedFor(7000)).toBe(0);
  });

  it('never shortens an existing pause', () => {
    noteRateLimited(10, 1000);
    noteRateLimited(1, 2000);
    expect(rateLimitedFor(3000)).toBe(8000);
  });
});

describe('isRateLimitedError', () => {
  it('is true only for a 429 response', () => {
    expect(isRateLimitedError({ response: { status: 429 } })).toBe(true);
    expect(isRateLimitedError({ response: { status: 500 } })).toBe(false);
    expect(isRateLimitedError(new Error('x'))).toBe(false);
    expect(isRateLimitedError(undefined)).toBe(false);
  });
});
