import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.fn(() => Promise.resolve({}));
const post = vi.fn(() => Promise.resolve({}));
const del = vi.fn(() => Promise.resolve({}));
const region = { current: 'RegionOne' };
vi.mock('../core/client', () => ({
  default: {
    get: (...args) => get(...args),
    post: (...args) => post(...args),
    delete: (...args) => del(...args),
  },
}));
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

// A multiattach volume needs compute >= 2.60; without the header Nova falls back to 2.1 and rejects it.
describe('nova volume attachments send the compute microversion', () => {
  beforeEach(() => {
    get.mockClear();
    post.mockClear();
    del.mockClear();
    store.clear();
    store.set('skyline_endpoints', JSON.stringify({ nova: '/api/openstack/regionone/nova' }));
  });

  it('attachVolume keeps URL and payload, adds compute 2.79', async () => {
    await novaApi.attachVolume('vm-1', 'vol-1');
    const [url, body, config] = post.mock.calls[0];
    expect(url).toBe('/openstack/regionone/nova/v2.1/servers/vm-1/os-volume_attachments');
    expect(body).toEqual({ volumeAttachment: { volumeId: 'vol-1' } });
    expect(config.headers['Openstack-Api-Version']).toBe('compute 2.79');
  });

  it('detachVolume adds compute 2.79', async () => {
    await novaApi.detachVolume('vm-1', 'vol-1');
    const [url, config] = del.mock.calls[0];
    expect(url).toBe('/openstack/regionone/nova/v2.1/servers/vm-1/os-volume_attachments/vol-1');
    expect(config.headers['Openstack-Api-Version']).toBe('compute 2.79');
  });

  it('listAttachedVolumes adds compute 2.79', async () => {
    await novaApi.listAttachedVolumes('vm-1');
    const [url, config] = get.mock.calls[0];
    expect(url).toBe('/openstack/regionone/nova/v2.1/servers/vm-1/os-volume_attachments');
    expect(config.headers['Openstack-Api-Version']).toBe('compute 2.79');
  });
});

describe('evacuateServer', () => {
  it('posts evacuate with microversion 2.95 headers', async () => {
    await novaApi.evacuateServer('srv-1', { host: 'lab-compute-01' });
    const [url, body, conf] = post.mock.calls.at(-1);
    expect(url).toMatch(/\/servers\/srv-1\/action$/);
    expect(body).toEqual({ evacuate: { host: 'lab-compute-01' } });
    expect(conf.headers['OpenStack-API-Version']).toBe('compute 2.95');
    expect(conf.headers['X-OpenStack-Nova-API-Version']).toBe('2.95');
    expect(Object.keys(conf.headers).filter((k) => /^openstack-api-version$/i.test(k))).toHaveLength(1);
  });

  it('null microversion keeps default headers', async () => {
    await novaApi.evacuateServer('srv-1', {}, null);
    const conf = post.mock.calls.at(-1)[2];
    expect(conf.headers['Openstack-Api-Version']).toBe('compute 2.79');
  });
});
