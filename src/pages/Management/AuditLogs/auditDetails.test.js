import { describe, expect, it } from 'vitest';
import { detailPairs, detailSummary } from './auditDetails';

describe('audit details', () => {
  it('unwraps the single resource key and flattens nested values', () => {
    const details = {
      security_group_rule: {
        direction: 'ingress',
        protocol: 'tcp',
        port_range_min: 22,
        remote_ip_prefix: '0.0.0.0/0',
        admin_password: '***',
      },
    };
    expect(detailPairs(details)).toEqual([
      ['direction', 'ingress'],
      ['protocol', 'tcp'],
      ['port_range_min', '22'],
      ['remote_ip_prefix', '0.0.0.0/0'],
      ['admin_password', '***'],
    ]);
    expect(detailSummary(details)).toBe(
      'direction: ingress · protocol: tcp · port_range_min: 22 · remote_ip_prefix: 0.0.0.0/0 · admin_password: ***'
    );
  });

  it('keeps several top-level keys, joins scalar lists, summarizes object lists and counts the rest', () => {
    const details = { server: { name: 'vm' }, tags: ['a', 'b'], networks: [{ uuid: 'n' }], a: 1, b: 2, c: 3, d: 4 };
    expect(detailPairs(details).slice(0, 3)).toEqual([
      ['server.name', 'vm'],
      ['tags', 'a, b'],
      ['networks', '[1]'],
    ]);
    expect(detailSummary(details)).toMatch(/· \+1$/);
  });

  it('handles nothing and text cut by the column limit', () => {
    expect(detailSummary(null)).toBe('');
    expect(detailSummary({})).toBe('');
    expect(detailSummary('{"a":1')).toBe('{"a":1');
  });
});
