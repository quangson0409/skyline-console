import { describe, it, expect, vi } from 'vitest';
import { neutronApi } from '@/api/network/neutron';

vi.mock('@/api/network/neutron', () => ({
  neutronApi: { resources: { logs: {} }, listSecurityGroups: vi.fn(), listPorts: vi.fn() },
}));
vi.mock('@/api/identity/keystone', () => ({ keystoneApi: {} }));
vi.mock('@/components/ResourcePage', () => ({
  IdNameCell: () => null,
  deleteAction: (o) => o,
  nameColumn: () => ({}),
  timeColumn: () => ({}),
  yesNo: (v) => v,
}));

const {
  buildCreatePayload,
  buildUpdatePayload,
  validateScope,
  formatEndpoint,
  buildEntryQuery,
  buildPortIndex,
  resolveEndpoint,
  entryExportColumns,
  isStaleSelection,
  loadProjectSgs,
  loadProjectPorts,
} = await import('./helpers.jsx');

const base = { name: 'l1', event: 'DROP', enabled: true, project_id: 'p1' };

describe('buildCreatePayload', () => {
  it('sg scope', () => {
    expect(buildCreatePayload({ ...base, scope: 'sg', resource_id: 'sg1', target_id: 'x' })).toEqual({
      name: 'l1',
      resource_type: 'security_group',
      resource_id: 'sg1',
      event: 'DROP',
      enabled: true,
      project_id: 'p1',
    });
  });
  it('port scope', () => {
    expect(buildCreatePayload({ ...base, scope: 'port', resource_id: 'sg1', target_id: 'pt1' })).toEqual({
      name: 'l1',
      resource_type: 'security_group',
      target_id: 'pt1',
      event: 'DROP',
      enabled: true,
      project_id: 'p1',
    });
  });
  it('both scope with description', () => {
    expect(
      buildCreatePayload({ ...base, description: 'd', scope: 'both', resource_id: 'sg1', target_id: 'pt1' })
    ).toEqual({
      name: 'l1',
      description: 'd',
      resource_type: 'security_group',
      resource_id: 'sg1',
      target_id: 'pt1',
      event: 'DROP',
      enabled: true,
      project_id: 'p1',
    });
  });
  it('all scope', () => {
    expect(buildCreatePayload({ ...base, description: '', scope: 'all', resource_id: 'sg1' })).toEqual({
      name: 'l1',
      resource_type: 'security_group',
      event: 'DROP',
      enabled: true,
      project_id: 'p1',
    });
  });
});

describe('buildUpdatePayload', () => {
  it('keeps only name, description, enabled', () => {
    expect(
      buildUpdatePayload({ name: 'a', description: 'd', enabled: false, event: 'DROP', resource_id: 'x' })
    ).toEqual({ name: 'a', description: 'd', enabled: false });
  });
});

describe('validateScope', () => {
  it('rejects incomplete scopes', () => {
    expect(validateScope({ scope: 'sg' })).not.toBeNull();
    expect(validateScope({ scope: 'port' })).not.toBeNull();
    expect(validateScope({ scope: 'both', resource_id: 'x' })).not.toBeNull();
    expect(validateScope({ scope: 'both', target_id: 'y' })).not.toBeNull();
    expect(validateScope({})).not.toBeNull();
  });
  it('accepts complete scopes', () => {
    expect(validateScope({ scope: 'all' })).toBeNull();
    expect(validateScope({ scope: 'both', resource_id: 'x', target_id: 'y' })).toBeNull();
  });
});

describe('formatEndpoint', () => {
  it('ipv4, ipv6 and portless packets', () => {
    expect(formatEndpoint('10.0.29.5', 80)).toBe('10.0.29.5:80');
    expect(formatEndpoint('10.0.29.5', 0)).toBe('10.0.29.5:0');
    expect(formatEndpoint('fe80::1', 22)).toBe('[fe80::1]:22');
    expect(formatEndpoint('10.0.0.67', null)).toBe('10.0.0.67');
    expect(formatEndpoint(null, 80)).toBe('-');
  });
});

describe('buildEntryQuery', () => {
  it('drops empty filters and keeps port 0', () => {
    expect(buildEntryQuery({ verdict: '', direction: undefined, ip: '  ', port: '', limit: 100 })).toEqual({
      limit: 100,
    });
    expect(buildEntryQuery({ verdict: 'drop', ip: ' 10.0.29.5 ', port: 0, before: 5 })).toEqual({
      verdict: 'drop',
      ip: '10.0.29.5',
      port: 0,
      before: 5,
    });
  });
});

describe('isStaleSelection', () => {
  it('is stale only for a non-empty value missing from the list', () => {
    expect(isStaleSelection(undefined, ['a'])).toBe(false);
    expect(isStaleSelection('', ['a'])).toBe(false);
    expect(isStaleSelection('a', ['a', 'b'])).toBe(false);
    expect(isStaleSelection('x', ['a', 'b'])).toBe(true);
    expect(isStaleSelection('x', [])).toBe(true);
  });
});

describe('project-scoped loaders', () => {
  it('reject on failure instead of resolving []', async () => {
    neutronApi.listSecurityGroups.mockRejectedValue(new Error('boom'));
    neutronApi.listPorts.mockRejectedValue(new Error('boom'));
    await expect(loadProjectSgs('p1')).rejects.toThrow('boom');
    await expect(loadProjectPorts('p1')).rejects.toThrow('boom');
  });
  it('resolve the list on success', async () => {
    neutronApi.listSecurityGroups.mockResolvedValue({ security_groups: [{ id: 's1' }] });
    neutronApi.listPorts.mockResolvedValue({});
    expect(await loadProjectSgs('p1')).toEqual([{ id: 's1' }]);
    expect(await loadProjectPorts('p1')).toEqual([]);
  });
});

describe('buildEntryQuery time range', () => {
  it('passes from / to', () => {
    expect(buildEntryQuery({ from: 'a', to: 'b', from_unused: 1 })).toEqual({ from: 'a', to: 'b' });
  });
});

describe('buildPortIndex / resolveEndpoint', () => {
  const index = buildPortIndex({
    ports: [
      {
        id: 'pv1',
        mac_address: 'FA:16:3E:00:00:01',
        device_owner: 'compute:nova',
        device_id: 's1',
        project_id: 'pr1',
        network_id: 'n1',
        fixed_ips: [{ ip_address: '192.168.0.5' }],
      },
      {
        id: 'pv2',
        mac_address: 'fa:16:3e:00:00:02',
        device_owner: 'compute:nova',
        device_id: 's2',
        project_id: 'pr2',
        network_id: 'n2',
        fixed_ips: [{ ip_address: '192.168.0.5' }],
      },
      {
        id: 'pr',
        mac_address: 'fa:16:3e:00:00:0r',
        device_owner: 'network:router_interface',
        device_id: 'r1',
        project_id: 'pr1',
        fixed_ips: [{ ip_address: '192.168.0.1' }],
      },
      {
        id: 'pd',
        mac_address: 'fa:16:3e:00:00:0d',
        device_owner: 'network:distributed',
        fixed_ips: [{ ip_address: '192.168.0.2' }],
      },
      {
        id: 'pu',
        mac_address: 'fa:16:3e:00:00:0u',
        device_owner: '',
        name: 'spare',
        fixed_ips: [{ ip_address: '10.9.9.9' }],
      },
    ],
    servers: [
      { id: 's1', name: 'bench-vm-01' },
      { id: 's2', name: 'web-2' },
    ],
    routers: [{ id: 'r1', name: 'rt1' }],
    projects: [{ id: 'pr1', name: 'project-test' }],
    networks: [{ id: 'n1', name: 'test-net' }],
  });

  it('resolves a VM by MAC even when its IP exists in two networks', () => {
    expect(resolveEndpoint(index, 'fa:16:3e:00:00:01', '192.168.0.5')).toMatchObject({
      kind: 'vm',
      name: 'bench-vm-01',
      link: '/compute/instance-admin/detail/s1',
      project_name: 'project-test',
      network_name: 'test-net',
    });
    expect(resolveEndpoint(index, 'fa:16:3e:00:00:02', '192.168.0.5')).toMatchObject({
      name: 'web-2',
      project_name: 'pr2',
    });
  });
  it('an ambiguous IP without a known MAC stays unresolved', () => {
    expect(resolveEndpoint(index, 'fa:16:3e:ff:ff:ff', '192.168.0.5')).toBeNull();
  });
  it('a unique IP resolves without a MAC', () => {
    expect(resolveEndpoint(index, undefined, '10.9.9.9')).toMatchObject({ kind: 'port', name: 'spare' });
  });
  it('a remote IP behind the router MAC is "via" the router', () => {
    expect(resolveEndpoint(index, 'fa:16:3e:00:00:0r', '91.189.91.111')).toMatchObject({
      kind: 'router',
      name: 'rt1',
      via: true,
    });
    expect(resolveEndpoint(index, 'fa:16:3e:00:00:0r', '192.168.0.1').via).toBeUndefined();
  });
  it('metadata port and no index', () => {
    expect(resolveEndpoint(index, 'fa:16:3e:00:00:0d', '192.168.0.2')).toMatchObject({
      kind: 'dhcp',
      name: 'Metadata',
    });
    expect(resolveEndpoint(null, 'x', 'y')).toBeNull();
  });
});

describe('entryExportColumns', () => {
  const index = buildPortIndex({
    ports: [
      {
        id: 'p1',
        mac_address: 'fa:16:3e:00:00:01',
        device_owner: 'compute:nova',
        device_id: 's1',
        project_id: 'pr1',
        fixed_ips: [{ ip_address: '192.168.0.5' }],
      },
      {
        id: 'pr',
        mac_address: 'fa:16:3e:00:00:0r',
        device_owner: 'network:router_interface',
        device_id: 'r1',
        fixed_ips: [{ ip_address: '192.168.0.1' }],
      },
    ],
    servers: [{ id: 's1', name: 'vm1' }],
    routers: [{ id: 'r1', name: 'rt1' }],
    projects: [{ id: 'pr1', name: 'project-test' }],
  });
  const row = {
    ts: 'T',
    host: 'c1',
    verdict: 'allow',
    direction: 'to-lport',
    protocol: 'udp',
    src_ip: '91.189.91.111',
    src_port: 123,
    src_mac: 'fa:16:3e:00:00:0r',
    dst_ip: '192.168.0.5',
    dst_port: 33933,
    dst_mac: 'fa:16:3e:00:00:01',
    tcp_flags: null,
    icmp_type: 0,
    icmp_code: 0,
  };
  it('one value per column, IP and port apart, owners resolved', () => {
    const cols = entryExportColumns(index, (v) => `t:${v}`);
    const out = Object.fromEntries(cols.map((c) => [c.title, c.exportRender(undefined, row)]));
    expect(out).toMatchObject({
      Time: 't:T',
      Direction: 'Ingress',
      'Source IP': '91.189.91.111',
      'Source Port': 123,
      Source: 'via Router rt1',
      'Source Project': '',
      'Destination Port': 33933,
      Destination: 'Instance vm1',
      'Destination Project': 'project-test',
      'ICMP Type/Code': '0/0',
    });
  });
});
