import { describe, expect, it } from 'vitest';
import { formatFullTime, formatTick } from '@/components/charts/format';

const SEC = 1796350830;
const HOUR = 3600000;
const pad = (n) => String(n).padStart(2, '0');

// Expected strings rebuilt from local-time Date getters, the same output Monitor Center's lib.js produced.
const d = new Date(SEC * 1000);
const hms = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const mdhm = `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const full = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hms}`;

describe('format', () => {
  it('formatTick and formatFullTime keep the Monitor Center output', () => {
    expect(formatTick(SEC, HOUR)).toBe(hms);
    expect(formatTick(SEC, 7 * 86400000)).toBe(mdhm);
    expect(formatTick(String(SEC), HOUR)).toBe(hms);
    expect(formatFullTime(SEC)).toBe(full);
    expect(formatFullTime(String(SEC))).toBe(full);
  });
});
