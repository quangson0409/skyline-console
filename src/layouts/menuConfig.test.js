import { describe, expect, it } from 'vitest';
import {
  filterMenuByEndpoints,
  filterMenuBySearch,
  firstMenuPath,
  findMenuSelection,
  getAdminMenu,
  getRequiredEndpoint,
  getTenantMenu,
} from './menuConfig';

describe('getRequiredEndpoint', () => {
  it('matches exact paths and sub paths', () => {
    expect(getRequiredEndpoint('/storage/volume')).toBe('cinder');
    expect(getRequiredEndpoint('/storage/volume/detail/abc')).toBe('cinder');
    expect(getRequiredEndpoint('/optimization/audits-admin')).toBe('watcher');
  });

  it('does not match on a bare prefix', () => {
    expect(getRequiredEndpoint('/storage/volumes-x')).toBeNull();
    expect(getRequiredEndpoint('/compute/instance')).toBeNull();
  });

  it('prefers the longest key', () => {
    expect(getRequiredEndpoint('/network/firewall-policy-admin')).toBe('neutron_firewall');
  });
});

describe('filterMenuByEndpoints', () => {
  const labels = (menu) => menu.map((m) => m.key);

  it('drops the Optimization group without Watcher', () => {
    const menu = filterMenuByEndpoints(getAdminMenu(), (svc) => svc !== 'watcher');
    expect(labels(menu)).not.toContain('optimizationAdmin');
  });

  it('keeps the Optimization group with Watcher', () => {
    const menu = filterMenuByEndpoints(getAdminMenu(), () => true);
    expect(labels(menu)).toContain('optimizationAdmin');
  });
});

describe('findMenuSelection', () => {
  const tenant = getTenantMenu();
  const admin = getAdminMenu();

  it('selects the list entry and opens its group', () => {
    expect(findMenuSelection(tenant, '/compute/instance')).toEqual({
      selectedKey: '/compute/instance',
      openKey: 'compute',
    });
  });

  it('keeps the list highlighted on detail and create pages', () => {
    expect(findMenuSelection(tenant, '/network/networks/detail/abc').selectedKey).toBe('/network/networks');
    expect(findMenuSelection(tenant, '/compute/instance/create').selectedKey).toBe('/compute/instance');
    expect(findMenuSelection(admin, '/storage/volume-admin/detail/x').selectedKey).toBe('/storage/volume-admin');
  });

  it('does not confuse sibling paths sharing a prefix', () => {
    expect(findMenuSelection(tenant, '/compute/instance-snapshot/detail/1').selectedKey).toBe(
      '/compute/instance-snapshot'
    );
  });

  it('maps pages living under another URL to their menu entry', () => {
    expect(findMenuSelection(tenant, '/network/firewall-rule/edit/1').selectedKey).toBe('/network/firewall');
    expect(findMenuSelection(tenant, '/compute/ironic-instance/create').selectedKey).toBe('/compute/instance');
  });

  it('selects a top-level leaf without opening a group', () => {
    expect(findMenuSelection(tenant, '/base/overview')).toEqual({ selectedKey: '/base/overview', openKey: null });
  });

  it('returns nulls for unknown pages', () => {
    expect(findMenuSelection(tenant, '/user/center')).toEqual({ selectedKey: null, openKey: null });
  });
});

describe('service list (legacy GlobalNav)', () => {
  const menu = [
    { key: 'home', path: '/base/overview', label: 'Home' },
    {
      key: 'network',
      label: 'Network',
      children: [
        { key: 'nets', path: '/network/networks', label: 'Networks' },
        { key: 'sg', path: '/network/security-group', label: 'Security Groups' },
      ],
    },
    { key: 'compute', label: 'Compute', children: [{ key: 'vm', path: '/compute/instance', label: 'Instances' }] },
  ];

  it('opens the first page of a group', () => {
    expect(firstMenuPath(menu[1])).toBe('/network/networks');
    expect(firstMenuPath(menu[0])).toBe('/base/overview');
  });

  it('keeps a whole group when its name matches, else only the matching pages', () => {
    expect(filterMenuBySearch(menu, '')).toBe(menu);
    expect(filterMenuBySearch(menu, ' NETWORK ').map((it) => it.key)).toEqual(['network']);
    expect(filterMenuBySearch(menu, 'network')[0].children).toHaveLength(2);
    const security = filterMenuBySearch(menu, 'security');
    expect(security.map((it) => it.key)).toEqual(['network']);
    expect(security[0].children.map((it) => it.key)).toEqual(['sg']);
    expect(filterMenuBySearch(menu, 'home').map((it) => it.key)).toEqual(['home']);
    expect(filterMenuBySearch(menu, 'zzz')).toEqual([]);
  });
});
