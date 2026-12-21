import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ getPage: vi.fn(), getImage: vi.fn(), listProjects: vi.fn(), post: vi.fn() }));

vi.mock('@/api/core/client', () => ({ default: { post: m.post } }));
vi.mock('@/api/storage/glance', () => ({ glanceApi: { getImage: m.getImage } }));
vi.mock('@/api/identity/keystone', () => ({ keystoneApi: { listProjects: m.listProjects } }));
vi.mock('@/api/core/endpoints', () => ({
  serviceBase: () => '/openstack/regionone/nova/v2.1',
  versionHeaders: () => ({ headers: { 'Openstack-Api-Version': 'compute 2.79' } }),
}));
vi.mock('@/api/core/paging', async (orig) => ({ ...(await orig()), getPage: m.getPage }));

const { fetchRecycleServersPage, toRecycleServer } = await import('./recycleData');

const server = {
  id: 'c07d4122-5d52-4b56-af92-d1b7e7be67b9',
  name: 'rb-test-soft',
  status: 'SOFT_DELETED',
  tenant_id: 'p1',
  updated_at: '2026-12-08T10:00:00Z',
  'OS-EXT-SRV-ATTR:host': 'lab-compute-01',
  image: { id: 'img-1' },
  flavor: { original_name: 'm1.small' },
  addresses: {
    'test-net': [
      { addr: '192.168.0.5', 'OS-EXT-IPS:type': 'fixed' },
      { addr: '10.0.26.40', 'OS-EXT-IPS:type': 'floating' },
    ],
  },
};

beforeEach(() => {
  Object.values(m).forEach((fn) => fn.mockReset());
  m.getPage.mockResolvedValue({ items: [server], hasNext: false });
  m.getImage.mockResolvedValue({ id: 'img-1', name: 'cirros-raw', os_distro: 'cirros' });
});

describe('toRecycleServer', () => {
  it('maps a Nova server to the recycle bin row', () => {
    const row = toRecycleServer(server, { images: { 'img-1': { name: 'cirros-raw', os_distro: 'cirros' } } });
    expect(row).toMatchObject({
      project_id: 'p1',
      host: 'lab-compute-01',
      image: 'img-1',
      image_name: 'cirros-raw',
      image_os_distro: 'cirros',
      fixed_addresses: ['192.168.0.5'],
      floating_addresses: ['10.0.26.40'],
      deleted_at: '2026-12-08T10:00:00Z',
      reclaim_timestamp: Date.parse('2026-12-08T10:00:00Z') + 604800 * 1000,
    });
  });

  it('uses the given interval and handles a volume-booted server without image', () => {
    const row = toRecycleServer({ ...server, image: '' }, { intervalS: 86400 });
    expect(row.image).toBe('');
    expect(row.image_name).toBeUndefined();
    expect(row.reclaim_timestamp).toBe(Date.parse('2026-12-08T10:00:00Z') + 86400 * 1000);
  });
});

describe('fetchRecycleServersPage', () => {
  it('asks Nova for soft-deleted servers of the current project', async () => {
    const res = await fetchRecycleServersPage({ limit: 10, sortKey: 'updated_at', sortDir: 'desc' });
    const [url, { key, params }] = m.getPage.mock.calls[0];
    expect(url).toBe('/openstack/regionone/nova/v2.1/servers/detail');
    expect(key).toBe('servers');
    expect(params).toEqual({
      deleted: true,
      status: 'SOFT_DELETED',
      limit: 10,
      sort_key: 'updated_at',
      sort_dir: 'desc',
    });
    expect(res.items[0].image_name).toBe('cirros-raw');
  });

  it('lists every project on the admin page and passes the name filter', async () => {
    await fetchRecycleServersPage({ ctx: { isAdmin: true }, limit: 10, filters: { name: 'rb' } });
    expect(m.getPage.mock.calls[0][1].params).toMatchObject({ all_tenants: 1, name: 'rb' });
  });

  it('never sends all_tenants outside the admin page', async () => {
    await fetchRecycleServersPage({ limit: 10, filters: { project_name: 'admin' } });
    expect(m.getPage.mock.calls[0][1].params).not.toHaveProperty('all_tenants');
    expect(m.getPage.mock.calls[0][1].params).not.toHaveProperty('project_id');
    expect(m.listProjects).not.toHaveBeenCalled();
  });

  it('resolves the project name filter to a project ID (admin)', async () => {
    m.listProjects.mockResolvedValue({ projects: [{ id: 'p1', name: 'admin' }] });
    await fetchRecycleServersPage({ ctx: { isAdmin: true }, limit: 10, filters: { project_name: 'admin' } });
    expect(m.getPage.mock.calls[0][1].params).toMatchObject({ project_id: 'p1' });
  });

  it('returns an empty page when no project has that name', async () => {
    m.listProjects.mockResolvedValue({ projects: [] });
    const res = await fetchRecycleServersPage({ ctx: { isAdmin: true }, limit: 10, filters: { project_name: 'x' } });
    expect(res.items).toEqual([]);
    expect(m.getPage).not.toHaveBeenCalled();
  });

  it('still lists the servers when an image lookup fails', async () => {
    m.getImage.mockRejectedValue(new Error('404'));
    const res = await fetchRecycleServersPage({ limit: 10 });
    expect(res.items).toHaveLength(1);
    expect(res.items[0].image_name).toBeUndefined();
  });
});
