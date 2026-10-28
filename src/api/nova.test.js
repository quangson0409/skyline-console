import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.fn(() => Promise.resolve({}));
const region = { current: 'RegionOne' };
vi.mock('./client', () => ({ default: { get: (...args) => get(...args) } }));
vi.mock('@/store/authStore', () => ({
  useAuthStore: { getState: () => ({ currentRegion: region.current }) },
}));

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

const { novaApi } = await import('./nova');

describe('nova base path', () => {
  beforeEach(() => {
    get.mockClear();
    store.clear();
  });

  it('uses the catalog endpoint of the current region', async () => {
    store.set('skyline_endpoints', JSON.stringify({ nova: '/api/openstack/regiontwo/nova' }));
    await novaApi.listServers();
    expect(get.mock.calls[0][0]).toBe('/openstack/regiontwo/nova/v2.1/servers/detail');
  });

  it('falls back to the selected region without a catalog entry', async () => {
    region.current = 'HN-DC2';
    await novaApi.getServerDiagnostics('vm-1');
    expect(get.mock.calls[0][0]).toBe('/openstack/hn-dc2/nova/v2.1/servers/vm-1/diagnostics');
    expect(get.mock.calls[0][1].headers['Openstack-Api-Version']).toBe('compute 2.79');
  });
});
