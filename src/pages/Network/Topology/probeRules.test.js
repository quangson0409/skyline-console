import { describe, expect, it } from 'vitest';
import { ethertypeOf, evaluateIngress, ruleSource } from './probeRules';

const rule = (o) => ({
  id: 'r1234567890',
  direction: 'ingress',
  ethertype: 'IPv4',
  protocol: null,
  port_range_min: null,
  port_range_max: null,
  ...o,
});
const sg = (name, rules, id = name) => ({ id, name, security_group_rules: rules });
const port = { id: 'p1', port_security_enabled: true, security_groups: ['web'] };
const run = (groups, protocol, portNumber, { ethertype = 'IPv4', p = port } = {}) =>
  evaluateIngress({ port: p, groups, protocol, portNumber, ethertype });

describe('evaluateIngress', () => {
  it('is unknown without a port', () => {
    expect(run([], 'tcp', 22, { p: null })).toMatchObject({ verdict: 'unknown', reason: 'no-port' });
  });

  it('allows everything when port security is disabled', () => {
    expect(run([], 'tcp', 22, { p: { ...port, port_security_enabled: false } })).toMatchObject({
      verdict: 'allowed',
      reason: 'port-security-disabled',
    });
  });

  it('drops everything when port security is on and there is no group', () => {
    expect(run([], 'tcp', 22)).toMatchObject({ verdict: 'blocked', reason: 'no-groups' });
  });

  it('matches tcp port ranges', () => {
    const groups = [sg('web', [rule({ protocol: 'tcp', port_range_min: 22, port_range_max: 22 })])];
    expect(run(groups, 'tcp', 22).verdict).toBe('allowed');
    expect(run(groups, 'tcp', 80)).toMatchObject({ verdict: 'blocked', reason: 'no-rule' });
  });

  it('treats a missing port_range_max as a single port', () => {
    expect(run([sg('web', [rule({ protocol: 'tcp', port_range_min: 22 })])], 'tcp', 22).verdict).toBe('allowed');
  });

  it('accepts protocol numbers', () => {
    const groups = [sg('web', [rule({ protocol: '6', port_range_min: 1, port_range_max: 1024 })])];
    expect(run(groups, 'tcp', 443).verdict).toBe('allowed');
  });

  it('does not let a udp rule allow tcp', () => {
    expect(run([sg('web', [rule({ protocol: 'udp' })])], 'tcp', 53).verdict).toBe('blocked');
  });

  it('lets a protocol-less rule allow anything', () => {
    expect(run([sg('web', [rule({})])], 'udp', 9999).verdict).toBe('allowed');
  });

  it('ignores egress rules and other ethertypes', () => {
    expect(run([sg('web', [rule({ direction: 'egress' })])], 'tcp', 22).verdict).toBe('blocked');
    expect(run([sg('web', [rule({ ethertype: 'IPv6' })])], 'tcp', 22).verdict).toBe('blocked');
  });

  it('matches ICMP echo by type', () => {
    expect(run([sg('web', [rule({ protocol: 'icmp' })])], 'icmp', null).verdict).toBe('allowed');
    expect(run([sg('web', [rule({ protocol: 'icmp', port_range_min: 8 })])], 'icmp', null).verdict).toBe('allowed');
    expect(run([sg('web', [rule({ protocol: 'icmp', port_range_min: 0 })])], 'icmp', null).verdict).toBe('blocked');
  });

  it('uses ipv6-icmp for IPv6 targets', () => {
    const groups = [sg('web', [rule({ ethertype: 'IPv6', protocol: 'ipv6-icmp' })])];
    expect(run(groups, 'icmp', null, { ethertype: 'IPv6' }).verdict).toBe('allowed');
  });

  it('returns the matching rule and group', () => {
    const r = rule({ protocol: 'tcp', port_range_min: 80, port_range_max: 80 });
    const groups = [sg('default', []), sg('web', [r])];
    expect(run(groups, 'tcp', 80)).toMatchObject({ reason: 'rule', rule: r, group: { name: 'web' } });
  });
});

describe('ruleSource', () => {
  it('prefers the remote CIDR', () => {
    expect(ruleSource(rule({ remote_ip_prefix: '10.0.0.0/8' }))).toBe('10.0.0.0/8');
  });

  it('names the remote group', () => {
    expect(ruleSource(rule({ remote_group_id: 'g1' }), [sg('default', [], 'g1')])).toBe('SG default');
  });

  it('falls back to any address of the ethertype', () => {
    expect(ruleSource(rule({}))).toBe('0.0.0.0/0');
    expect(ruleSource(rule({}), [], 'IPv6')).toBe('::/0');
  });
});

describe('ethertypeOf', () => {
  it('detects IPv6 addresses', () => {
    expect(ethertypeOf('fd00::5')).toBe('IPv6');
    expect(ethertypeOf('192.168.1.5')).toBe('IPv4');
    expect(ethertypeOf(null)).toBe('IPv4');
  });
});
