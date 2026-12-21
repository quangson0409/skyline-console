import { novaApi } from '@/api/compute/nova';
import { neutronApi } from '@/api/network/neutron';
import { cinderApi } from '@/api/storage/cinder';
import { glanceApi } from '@/api/storage/glance';
import { hasEndpoint } from '@/api/core/endpoints';
import { escapeRegex, isIpLike, isUuid } from './commandSearch';

/**
 * Resource lookups of the command palette. There is no search index behind skyline, so the
 * palette only asks what one call can answer: a UUID is looked up on each core resource type,
 * any other text matches instance names (Nova regex filter) or instance IPs.
 */

const detailPath = (base, id, admin) => {
  const [group, res] = base.split('/');
  return `/${group}/${res}${admin ? '-admin' : ''}/detail/${id}`;
};

/*
 * owner(obj): the project the object belongs to. shared(obj): visible to every project by design (shared or
 * external network, public image). In the project view a result must belong to the current project or be
 * shared: an admin token can read any project's resource by ID, and the project view must not show it.
 */
const neutronOwner = (o) => o.project_id || o.tenant_id;
const KINDS = [
  {
    kind: 'Instance',
    base: 'compute/instance',
    get: (id) => novaApi.getServer(id),
    pick: (r) => r?.server,
    owner: (o) => o.tenant_id,
  },
  {
    kind: 'Volume',
    base: 'storage/volume',
    service: 'cinder',
    get: (id) => cinderApi.getVolume(id),
    pick: (r) => r?.volume,
    owner: (o) => o['os-vol-tenant-attr:tenant_id'],
  },
  {
    kind: 'Network',
    base: 'network/networks',
    get: (id) => neutronApi.getNetwork(id),
    pick: (r) => r?.network,
    owner: neutronOwner,
    shared: (o) => o.shared === true || o['router:external'] === true,
  },
  {
    kind: 'Router',
    base: 'network/router',
    get: (id) => neutronApi.getRouter(id),
    pick: (r) => r?.router,
    owner: neutronOwner,
  },
  {
    kind: 'Port',
    base: 'network/port',
    get: (id) => neutronApi.getPort(id),
    pick: (r) => r?.port,
    owner: neutronOwner,
  },
  {
    kind: 'Floating IP',
    base: 'network/floatingip',
    get: (id) => neutronApi.getFloatingIp(id),
    pick: (r) => r?.floatingip,
    name: (o) => o.floating_ip_address,
    owner: neutronOwner,
  },
  {
    kind: 'Security Group',
    base: 'network/security-group',
    get: (id) => neutronApi.getSecurityGroup(id),
    pick: (r) => r?.security_group,
    owner: neutronOwner,
  },
  {
    kind: 'Image',
    base: 'compute/image',
    service: 'glance',
    get: (id) => glanceApi.getImage(id),
    pick: (r) => r,
    owner: (o) => o.owner,
    shared: (o) => o.visibility === 'public' || o.visibility === 'community',
  },
];

/**
 * Whether the project view may show this object. An owner the API did not return (a non-admin token: the API
 * already scoped the answer) is trusted; without a known current project nothing owned is shown.
 */
export const visibleInProject = (kindDef, obj, projectId) => {
  if (kindDef.shared?.(obj)) return true;
  const owner = kindDef.owner?.(obj);
  if (owner === undefined || owner === null || owner === '') return true;
  return Boolean(projectId) && owner === projectId;
};

const toResult = (kindDef, obj, admin) => ({
  id: `res:${kindDef.kind}:${obj.id}`,
  type: 'resource',
  kind: kindDef.kind,
  title: (kindDef.name ? kindDef.name(obj) : obj.name) || obj.id,
  subtitle: obj.id,
  status: obj.status,
  path: detailPath(kindDef.base, obj.id, admin),
});

const serverIps = (server) =>
  Object.values(server.addresses || {})
    .flat()
    .map((a) => a.addr)
    .filter(Boolean);

const lookupUuid = async (id, admin, projectId) => {
  const kinds = KINDS.filter((k) => !k.service || hasEndpoint(k.service));
  const settled = await Promise.allSettled(kinds.map((k) => k.get(id)));
  return settled.flatMap((s, i) => {
    const obj = s.status === 'fulfilled' ? kinds[i].pick(s.value) : null;
    if (!obj?.id) return [];
    if (!admin && !visibleInProject(kinds[i], obj, projectId)) return [];
    return [toResult(kinds[i], obj, admin)];
  });
};

const searchServers = async (query, admin, projectId) => {
  const q = query.trim();
  const filter = isIpLike(q) ? { ip: `^${escapeRegex(q)}` } : { name: escapeRegex(q) };
  const res = await novaApi.listServers({ ...filter, limit: 8, ...(admin ? { all_tenants: 1 } : {}) });
  return (res?.servers || [])
    .filter((server) => admin || visibleInProject(KINDS[0], server, projectId))
    .map((server) => ({
      ...toResult(KINDS[0], server, admin),
      subtitle: serverIps(server).join(', ') || server.id,
    }));
};

/**
 * Resource matches for a palette query; never throws (a failed service just adds nothing).
 * admin: search every project (the caller must have checked the admin page role). Otherwise only resources of
 * projectId, plus shared networks and public images, are returned.
 */
export const searchResources = async (query, { admin = false, projectId = '' } = {}) => {
  const q = (query || '').trim();
  if (q.length < 2) return [];
  try {
    return isUuid(q) ? await lookupUuid(q, admin, projectId) : await searchServers(q, admin, projectId);
  } catch {
    return [];
  }
};
