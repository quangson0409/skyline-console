import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/store/authStore', () => ({
  useAuthStore: { getState: () => ({ currentRegion: 'RegionOne', currentProject: { id: 'p1' } }) },
}));

const { hasEndpoint, saveEndpoints, serviceBase, serviceEndpoint } = await import('./endpoints');

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

describe('service endpoints', () => {
  beforeEach(() => store.clear());

  it('strips the /api prefix of profile endpoints', () => {
    saveEndpoints({ nova: '/api/openstack/regionone/nova' });
    expect(serviceEndpoint('nova')).toBe('/openstack/regionone/nova');
    expect(serviceBase('nova')).toBe('/openstack/regionone/nova/v2.1');
  });

  it('falls back to the current region when the service is unknown', () => {
    saveEndpoints({ nova: '/api/openstack/regionone/nova' });
    expect(serviceEndpoint('octavia')).toBe('/openstack/regionone/octavia');
  });

  it('is optimistic when the catalog is not loaded', () => {
    expect(hasEndpoint('anything')).toBe(true);
  });

  it('reports missing services', () => {
    saveEndpoints({ nova: '/api/openstack/regionone/nova' });
    expect(hasEndpoint('nova')).toBe(true);
    expect(hasEndpoint('manilav2')).toBe(false);
    expect(hasEndpoint('watcher')).toBe(false);
  });

  it.each([['watcher'], ['infra-optim']])('resolves Watcher published as "%s"', (key) => {
    saveEndpoints({ nova: '/api/openstack/regionone/nova', [key]: `/api/openstack/regionone/${key}` });
    expect(hasEndpoint('watcher')).toBe(true);
    expect(serviceBase('watcher')).toBe(`/openstack/regionone/${key}/v1`);
  });
});
