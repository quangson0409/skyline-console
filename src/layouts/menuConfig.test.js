import { describe, expect, it } from 'vitest';
import { filterMenuByEndpoints, getAdminMenu, getRequiredEndpoint } from './menuConfig';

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
