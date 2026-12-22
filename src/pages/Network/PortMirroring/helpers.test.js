import { describe, it, expect } from 'vitest';
import {
  explainTaasCreateError,
  taasBackend,
  buildDirections,
  buildTapFlowPayload,
  buildTapMirrorPayload,
  buildTapServicePayload,
  buildUpdatePayload,
  decorateTapFlow,
  directionsError,
  formatDirections,
  isMirrorablePort,
  isTaasTransition,
  normalizeVlanFilter,
  portLabel,
  remoteIpError,
  tunnelIdError,
  vlanFilterError,
} from './helpers';

describe('vlanFilterError', () => {
  it('accepts empty, single ids, ranges and spaces', () => {
    expect(vlanFilterError(undefined)).toBeNull();
    expect(vlanFilterError('')).toBeNull();
    expect(vlanFilterError('9,18,27-36')).toBeNull();
    expect(vlanFilterError(' 0 , 4094 ,10-10')).toBeNull();
  });

  it('rejects malformed parts', () => {
    for (const bad of ['a', '9,', ',9', '1-', '-1', '1-2-3', '1;2', '1.5']) {
      expect(vlanFilterError(bad)).toMatch(/comma/);
    }
  });

  it('rejects ids above 4094', () => {
    expect(vlanFilterError('4095')).toMatch(/4094/);
    expect(vlanFilterError('10-5000')).toMatch(/4094/);
  });

  it('rejects reversed ranges', () => {
    expect(vlanFilterError('36-27')).toMatch(/36-27/);
  });

  it('normalizes whitespace', () => {
    expect(normalizeVlanFilter(' 9, 18 ,27 - 36 ')).toBe('9,18,27-36');
    expect(normalizeVlanFilter(null)).toBe('');
  });
});

describe('tap mirror directions', () => {
  it('keeps only the directions with a tunnel id, as integers', () => {
    expect(buildDirections({ direction_in: 99, direction_out: '100' })).toEqual({ IN: 99, OUT: 100 });
    expect(buildDirections({ direction_in: 0 })).toEqual({ IN: 0 });
    expect(buildDirections({ direction_in: '', direction_out: null })).toEqual({});
  });

  it('requires at least one direction', () => {
    expect(directionsError({})).toMatch(/IN, OUT/);
    expect(directionsError({ direction_out: 5 })).toBeNull();
  });

  it('validates tunnel ids', () => {
    expect(tunnelIdError(undefined)).toBeNull();
    expect(tunnelIdError(0)).toBeNull();
    expect(tunnelIdError(4294967295)).toBeNull();
    expect(tunnelIdError(-1)).toMatch(/integer/);
    expect(tunnelIdError(1.5)).toMatch(/integer/);
    expect(tunnelIdError(4294967296)).toMatch(/integer/);
  });

  it('formats directions', () => {
    expect(formatDirections({ IN: 99, OUT: 100 })).toBe('IN: 99, OUT: 100');
    expect(formatDirections({ BOTH: null })).toBe('BOTH');
    expect(formatDirections(undefined)).toBe('-');
  });
});

describe('remoteIpError', () => {
  it('accepts IPv4 and IPv6', () => {
    expect(remoteIpError('100.109.0.142')).toBeNull();
    expect(remoteIpError(' 2001:db8::1 ')).toBeNull();
    expect(remoteIpError('')).toBeNull();
  });

  it('rejects anything else', () => {
    expect(remoteIpError('300.1.1.1')).toMatch(/IPv4 or IPv6/);
    expect(remoteIpError('host.example')).toMatch(/IPv4 or IPv6/);
  });
});

describe('payloads', () => {
  it('tap service: port from the select table, description only when set', () => {
    expect(buildTapServicePayload({ name: 'ts1', port_id: ['p1'] })).toEqual({ name: 'ts1', port_id: 'p1' });
    expect(buildTapServicePayload({ name: 'ts1', description: 'd', port_id: 'p1' })).toEqual({
      name: 'ts1',
      description: 'd',
      port_id: 'p1',
    });
  });

  it('tap flow: vlan_filter normalized and omitted when empty', () => {
    const values = { name: 'tf1', tap_service_id: 's1', source_port: ['p2'], direction: 'BOTH' };
    expect(buildTapFlowPayload(values)).toEqual({
      name: 'tf1',
      tap_service_id: 's1',
      source_port: 'p2',
      direction: 'BOTH',
    });
    expect(buildTapFlowPayload({ ...values, vlan_filter: ' 9, 27-36 ' }).vlan_filter).toBe('9,27-36');
    expect(buildTapFlowPayload({ ...values, vlan_filter: '  ' })).not.toHaveProperty('vlan_filter');
  });

  it('tap mirror: matches the API reference request', () => {
    expect(
      buildTapMirrorPayload({
        name: 'mirror2',
        description: 'Two direction mirror',
        port_id: ['c63e'],
        mirror_type: 'erspanv1',
        remote_ip: ' 100.109.0.142 ',
        direction_in: 99,
        direction_out: 100,
      })
    ).toEqual({
      name: 'mirror2',
      description: 'Two direction mirror',
      port_id: 'c63e',
      mirror_type: 'erspanv1',
      remote_ip: '100.109.0.142',
      directions: { IN: 99, OUT: 100 },
    });
  });

  it('update: name and description only, a cleared description is sent empty', () => {
    expect(buildUpdatePayload({ name: 'n', description: undefined, port_id: 'x' })).toEqual({
      name: 'n',
      description: '',
    });
  });
});

describe('ports and decoration', () => {
  it('network-owned ports cannot be mirrored', () => {
    expect(isMirrorablePort({ device_owner: 'compute:nova' })).toBe(true);
    expect(isMirrorablePort({ device_owner: '' })).toBe(true);
    expect(isMirrorablePort({ device_owner: 'network:router_interface' })).toBe(false);
  });

  it('labels a port by name, then fixed IPs, then id', () => {
    expect(portLabel({ id: 'p', name: 'web' })).toBe('web');
    expect(portLabel({ id: 'p', name: '', fixed_ips: [{ ip_address: '10.0.0.5' }] })).toBe('10.0.0.5');
    expect(portLabel({ id: 'p' })).toBe('p');
    expect(portLabel(undefined)).toBeUndefined();
  });

  it('adds tap service and source port names to a flow', () => {
    const flow = { id: 'f', tap_service_id: 's', source_port: 'p' };
    expect(decorateTapFlow(flow, { services: { s: { name: 'svc' } }, ports: { p: { id: 'p', name: 'vm' } } })).toEqual({
      ...flow,
      tap_service_name: 'svc',
      source_port_name: 'vm',
    });
    expect(decorateTapFlow(flow)).toEqual({ ...flow, tap_service_name: undefined, source_port_name: undefined });
  });

  it('polls only while BUILD', () => {
    expect(isTaasTransition({ status: 'BUILD' })).toBe(true);
    expect(isTaasTransition({ status: 'DOWN' })).toBe(false);
  });
});

describe('TaaS OVN driver', () => {
  it('guesses the driver from the agent types', () => {
    expect(taasBackend([{ agent_type: 'OVN Controller agent' }, { agent_type: 'OVN Metadata agent' }])).toBe('ovn');
    expect(taasBackend([{ agent_type: 'Open vSwitch agent' }, { agent_type: 'L3 agent' }])).toBe('ovs');
    expect(taasBackend([{ agent_type: 'OVN Controller agent' }, { agent_type: 'Open vSwitch agent' }])).toBe('ovs');
    expect(taasBackend([])).toBeNull();
    expect(taasBackend(undefined)).toBeNull();
  });

  it('explains a server failure on create and leaves other errors alone', () => {
    const server = { response: { status: 500, data: { NeutronError: { message: 'Request Failed' } } } };
    const explained = explainTaasCreateError(server);
    expect(explained.message).toContain('HTTP 500');
    expect(explained.message).toContain('Tap Mirrors');
    expect(explained.cause).toBe(server);
    const bad = { response: { status: 400 } };
    expect(explainTaasCreateError(bad)).toBe(bad);
  });
});
