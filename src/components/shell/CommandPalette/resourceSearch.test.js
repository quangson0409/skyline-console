import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getServer: vi.fn(),
  listServers: vi.fn(),
  getVolume: vi.fn(),
  getNetwork: vi.fn(),
  getRouter: vi.fn(),
  getPort: vi.fn(),
  getFloatingIp: vi.fn(),
  getSecurityGroup: vi.fn(),
  getImage: vi.fn(),
}));

vi.mock('@/api/compute/nova', () => ({ novaApi: { getServer: api.getServer, listServers: api.listServers } }));
vi.mock('@/api/storage/cinder', () => ({ cinderApi: { getVolume: api.getVolume } }));
vi.mock('@/api/network/neutron', () => ({
  neutronApi: {
    getNetwork: api.getNetwork,
    getRouter: api.getRouter,
    getPort: api.getPort,
    getFloatingIp: api.getFloatingIp,
    getSecurityGroup: api.getSecurityGroup,
  },
}));
vi.mock('@/api/storage/glance', () => ({ glanceApi: { getImage: api.getImage } }));
vi.mock('@/api/core/endpoints', () => ({ hasEndpoint: () => true }));

const { searchResources } = await import('./resourceSearch');

const ID = '11111111-2222-3333-4444-555555555555';
const MINE = 'p-mine';
const OTHER = 'p-other';
const notFound = () => Promise.reject(new Error('404'));

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset().mockImplementation(notFound));
});

describe('searchResources by UUID', () => {
  it('hides another project instance in the project view', async () => {
    api.getServer.mockResolvedValue({ server: { id: ID, name: 'vm-x', tenant_id: OTHER } });
    expect(await searchResources(ID, { projectId: MINE })).toEqual([]);
  });

  it('shows an instance of the current project in the project view', async () => {
    api.getServer.mockResolvedValue({ server: { id: ID, name: 'vm-x', tenant_id: MINE } });
    const res = await searchResources(ID, { projectId: MINE });
    expect(res.map((r) => r.path)).toEqual([`/compute/instance/detail/${ID}`]);
  });

  it('shows another project instance in the admin view, on the admin page', async () => {
    api.getServer.mockResolvedValue({ server: { id: ID, name: 'vm-x', tenant_id: OTHER } });
    const res = await searchResources(ID, { admin: true, projectId: MINE });
    expect(res.map((r) => r.path)).toEqual([`/compute/instance-admin/detail/${ID}`]);
  });

  it('keeps a shared network and an external network of another project', async () => {
    api.getNetwork.mockResolvedValue({ network: { id: ID, name: 'ext', project_id: OTHER, 'router:external': true } });
    expect(await searchResources(ID, { projectId: MINE })).toHaveLength(1);
    api.getNetwork.mockResolvedValue({ network: { id: ID, name: 'sh', project_id: OTHER, shared: true } });
    expect(await searchResources(ID, { projectId: MINE })).toHaveLength(1);
    api.getNetwork.mockResolvedValue({ network: { id: ID, name: 'priv', project_id: OTHER, shared: false } });
    expect(await searchResources(ID, { projectId: MINE })).toEqual([]);
  });

  it('keeps a public image but hides a private image of another project', async () => {
    api.getImage.mockResolvedValue({ id: ID, name: 'ubuntu', owner: OTHER, visibility: 'public' });
    expect(await searchResources(ID, { projectId: MINE })).toHaveLength(1);
    api.getImage.mockResolvedValue({ id: ID, name: 'secret', owner: OTHER, visibility: 'private' });
    expect(await searchResources(ID, { projectId: MINE })).toEqual([]);
  });

  it('hides another project volume, port, router, floating IP and security group', async () => {
    api.getVolume.mockResolvedValue({ volume: { id: ID, 'os-vol-tenant-attr:tenant_id': OTHER } });
    api.getPort.mockResolvedValue({ port: { id: ID, project_id: OTHER } });
    api.getRouter.mockResolvedValue({ router: { id: ID, tenant_id: OTHER } });
    api.getFloatingIp.mockResolvedValue({ floatingip: { id: ID, project_id: OTHER } });
    api.getSecurityGroup.mockResolvedValue({ security_group: { id: ID, project_id: OTHER } });
    expect(await searchResources(ID, { projectId: MINE })).toEqual([]);
  });

  it('trusts an answer without an owner field (non-admin token, already scoped by the API)', async () => {
    api.getVolume.mockResolvedValue({ volume: { id: ID, name: 'v' } });
    expect(await searchResources(ID, { projectId: MINE })).toHaveLength(1);
  });

  it('shows nothing owned when the current project is unknown', async () => {
    api.getServer.mockResolvedValue({ server: { id: ID, tenant_id: MINE } });
    expect(await searchResources(ID, {})).toEqual([]);
  });
});

describe('searchResources by name', () => {
  it('asks Nova for every project only in the admin view', async () => {
    api.listServers.mockResolvedValue({ servers: [] });
    await searchResources('web', { projectId: MINE });
    expect(api.listServers.mock.calls[0][0]).not.toHaveProperty('all_tenants');
    await searchResources('web', { admin: true, projectId: MINE });
    expect(api.listServers.mock.calls[1][0]).toMatchObject({ all_tenants: 1 });
  });

  it('drops instances of other projects in the project view', async () => {
    api.listServers.mockResolvedValue({
      servers: [
        { id: 'a', name: 'web-1', tenant_id: MINE },
        { id: 'b', name: 'web-2', tenant_id: OTHER },
      ],
    });
    const res = await searchResources('web', { projectId: MINE });
    expect(res.map((r) => r.title)).toEqual(['web-1']);
  });
});
