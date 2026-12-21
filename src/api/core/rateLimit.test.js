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
    const now = Date.parse('2026-01-01T00:00:00Z');
    expect(parseRetryAfter('Thu, 01 Jan 2026 00:00:30 GMT', now)).toBe(30);
    expect(parseRetryAfter('Wed, 31 Dec 2025 23:59:00 GMT', now)).toBe(1);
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
