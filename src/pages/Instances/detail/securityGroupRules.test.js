import { describe, expect, it } from 'vitest';
import { buildRulePayload, ruleToFormValues, toRuleRow, DEFAULT_RULE_VALUES } from './securityGroupRules';

const t = (s) => s;

describe('buildRulePayload', () => {
  it('maps a custom TCP range', () => {
    expect(
      buildRulePayload(
        { ...DEFAULT_RULE_VALUES, ruleType: 'custom_tcp', port_min: 8000, port_max: 8080, description: 'web' },
        'sg-1'
      )
    ).toEqual({
      security_group_id: 'sg-1',
      direction: 'ingress',
      ethertype: 'IPv4',
      description: 'web',
      protocol: 'tcp',
      port_range_min: 8000,
      port_range_max: 8080,
      remote_ip_prefix: '0.0.0.0/0',
    });
  });

  it('uses port_min as port_range_max for a single custom UDP port', () => {
    const body = buildRulePayload({ ...DEFAULT_RULE_VALUES, ruleType: 'custom_udp', port_max: null }, 'sg');
    expect(body).toMatchObject({ protocol: 'udp', port_range_min: 80, port_range_max: 80 });
  });

  it('omits protocol and ports for all traffic, and ports for ICMP', () => {
    const any = buildRulePayload({ ...DEFAULT_RULE_VALUES, ruleType: 'all_traffic' }, 'sg');
    expect(any).not.toHaveProperty('protocol');
    expect(any).not.toHaveProperty('port_range_min');
    const icmp = buildRulePayload({ ...DEFAULT_RULE_VALUES, ruleType: 'custom_icmp' }, 'sg');
    expect(icmp.protocol).toBe('icmp');
    expect(icmp).not.toHaveProperty('port_range_min');
  });

  it('maps presets and falls back to tcp without ports', () => {
    expect(buildRulePayload({ ...DEFAULT_RULE_VALUES, ruleType: 'rdp' }, 'sg')).toMatchObject({
      protocol: 'tcp',
      port_range_min: 3389,
      port_range_max: 3389,
    });
    const unknown = buildRulePayload({ ...DEFAULT_RULE_VALUES, ruleType: 'nope' }, 'sg');
    expect(unknown.protocol).toBe('tcp');
    expect(unknown).not.toHaveProperty('port_range_min');
  });

  it('uses a remote group, or the default CIDR of the ether type', () => {
    expect(buildRulePayload({ ...DEFAULT_RULE_VALUES, remoteType: 'sg', remote_group_id: 'g1' }, 'sg')).toMatchObject({
      remote_group_id: 'g1',
    });
    const v6 = buildRulePayload({ ...DEFAULT_RULE_VALUES, ethertype: 'IPv6', remote_ip_prefix: '' }, 'sg');
    expect(v6.remote_ip_prefix).toBe('::/0');
  });
});

describe('ruleToFormValues', () => {
  it('round-trips a neutron rule through the rule row', () => {
    const row = toRuleRow(
      { id: 'r', direction: 'ingress', protocol: 'tcp', port_range_min: 443, port_range_max: 443 },
      t
    );
    expect(ruleToFormValues(row)).toMatchObject({ ruleType: 'https', port_min: 443, port_max: 443 });
  });

  it('detects ranges, any protocol and remote groups', () => {
    expect(ruleToFormValues({ protocol: 'UDP', portRange: '1 - 65535', remote: '10.0.0.0/8' })).toMatchObject({
      ruleType: 'all_udp',
      remoteType: 'cidr',
      remote_ip_prefix: '10.0.0.0/8',
    });
    expect(ruleToFormValues({ protocol: 'ANY', portRange: 'All Ports', remote: 'Group: abcd1234...' })).toMatchObject({
      ruleType: 'all_traffic',
      remoteType: 'sg',
      remote_ip_prefix: '0.0.0.0/0',
    });
  });
});
