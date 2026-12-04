import { describe, expect, it } from 'vitest';
import { HISTORY_RANGES, isUuid, vmQueries } from './vmPromql';

const UUID = '6f1c2b3a-4d5e-4f60-8a9b-0c1d2e3f4a5b';

const EXPECTED_KEYS = [
  'cpuPercent',
  'memUsedPercent',
  'memUsableBytes',
  'memMaxBytes',
  'memUsageBytesFallback',
  'memMaxBytesFallback',
  'diskReadBps',
  'diskWriteBps',
  'diskReadIops',
  'diskWriteIops',
  'diskReadTotal',
  'diskWriteTotal',
  'netRxBps',
  'netTxBps',
  'netRxPps',
  'netTxPps',
  'netRxDropPs',
  'netTxDropPs',
  'netRxErrPs',
  'netTxErrPs',
];

const count = (haystack, needle) => haystack.split(needle).length - 1;

describe('vmPromql', () => {
  it('isUuid accepts a uuid in either case', () => {
    expect(isUuid(UUID)).toBe(true);
    expect(isUuid(UUID.toUpperCase())).toBe(true);
    expect(isUuid(`${UUID}x`)).toBe(false);
    expect(isUuid(undefined)).toBe(false);
  });

  it('rejects a non-uuid', () => {
    expect(() => vmQueries('../x')).toThrow('invalid instance id');
    expect(() => vmQueries('a" or 1')).toThrow('invalid instance id');
    expect(() => vmQueries('')).toThrow('invalid instance id');
  });

  it('returns every documented key', () => {
    expect(Object.keys(vmQueries(UUID)).sort()).toEqual([...EXPECTED_KEYS].sort());
  });

  it('every query filters the job and joins openstack_info', () => {
    const queries = vmQueries(UUID);
    EXPECTED_KEYS.forEach((key) => {
      const q = queries[key];
      expect(typeof q).toBe('string');
      expect(count(q, 'job="libvirt_exporter"')).toBeGreaterThanOrEqual(2);
      expect(q).toContain('group_left(instance_id, project_id)');
      expect(q).toContain(`instance_id="${UUID}"`);
      expect(q).toContain('libvirt_domain_openstack_info');
    });
  });

  it('rates use a 5m window', () => {
    const queries = vmQueries(UUID);
    expect(queries.cpuPercent).toContain('[5m]');
    expect(queries.diskReadBps).toContain('[5m]');
    expect(queries.netTxErrPs).toContain('[5m]');
    expect(queries.diskReadTotal).not.toContain('rate(');
    expect(queries.diskWriteTotal).not.toContain('rate(');
  });

  it('net bps are bits', () => {
    const queries = vmQueries(UUID);
    expect(queries.netRxBps).toContain('* 8');
    expect(queries.netTxBps).toContain('* 8');
  });

  it('HISTORY_RANGES steps match the spec', () => {
    expect(HISTORY_RANGES).toEqual({
      '1h': { seconds: 3600, step: 15 },
      '6h': { seconds: 21600, step: 60 },
      '24h': { seconds: 86400, step: 300 },
      '7d': { seconds: 604800, step: 1800 },
    });
  });
});
