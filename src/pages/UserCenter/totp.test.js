import { afterEach, describe, expect, it, vi } from 'vitest';
import { base32Decode, base32Encode, generateTotpSeed, hmacSha1, totpAt, verifyTotpCode } from './totp';

const ascii = (s) => new TextEncoder().encode(s);
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
// RFC 6238 appendix B, SHA-1 key
const RFC_KEY = ascii('12345678901234567890');

describe('base32', () => {
  it('round-trips and matches RFC 4648', () => {
    expect(base32Encode(ascii('foobar'))).toBe('MZXW6YTBOI');
    expect(Array.from(base32Decode('MZXW6YTBOI'))).toEqual(Array.from(ascii('foobar')));
    expect(Array.from(base32Decode('mzxw 6ytb oi=='))).toEqual(Array.from(ascii('foobar')));
  });

  it('makes a 32-character seed of 20 bytes', () => {
    const seed = generateTotpSeed();
    expect(seed).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(seed)).toHaveLength(20);
  });
});

describe('HMAC-SHA1 fallback', () => {
  it('matches RFC 2202 test cases', () => {
    expect(hex(hmacSha1(new Uint8Array(20).fill(0x0b), ascii('Hi There')))).toBe(
      'b617318655057264e28bc0b6fb378c8ef146be00'
    );
    expect(hex(hmacSha1(ascii('Jefe'), ascii('what do ya want for nothing?')))).toBe(
      'effcdf6ae5eb2fa2d27416d5f184df9c259a7c79'
    );
    // key longer than the block size
    expect(
      hex(hmacSha1(new Uint8Array(80).fill(0xaa), ascii('Test Using Larger Than Block-Size Key - Hash Key First')))
    ).toBe('aa4ae5e15272d00e95705637ce8a3b55ed402112');
  });
});

describe('TOTP', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('gives the RFC 6238 codes (last 6 digits)', async () => {
    expect(await totpAt(RFC_KEY, Math.floor(59 / 30))).toBe('287082');
    expect(await totpAt(RFC_KEY, Math.floor(1111111109 / 30))).toBe('081804');
    expect(await totpAt(RFC_KEY, Math.floor(20000000000 / 30))).toBe('353130');
  });

  it('gives the same codes without crypto.subtle (plain HTTP)', async () => {
    vi.stubGlobal('crypto', { getRandomValues: (a) => a });
    expect(await totpAt(RFC_KEY, Math.floor(1234567890 / 30))).toBe('005924');
  });

  it('accepts the current step and one step of drift, nothing else', async () => {
    const seed = base32Encode(RFC_KEY);
    const now = 1111111109 * 1000;
    expect(await verifyTotpCode(seed, '081804', now)).toBe(true);
    expect(await verifyTotpCode(seed, '081804', now + 30000)).toBe(true);
    expect(await verifyTotpCode(seed, '081804', now + 90000)).toBe(false);
    expect(await verifyTotpCode(seed, '12345', now)).toBe(false);
    expect(await verifyTotpCode(seed, 'abcdef', now)).toBe(false);
  });
});
