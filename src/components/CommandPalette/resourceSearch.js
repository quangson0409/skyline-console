import { novaApi } from '@/api/nova';
import { neutronApi } from '@/api/neutron';
import { cinderApi } from '@/api/cinder';
import { glanceApi } from '@/api/glance';
import { hasEndpoint } from '@/api/endpoints';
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

const KINDS = [
  { kind: 'Instance', base: 'compute/instance', get: (id) => novaApi.getServer(id), pick: (r) => r?.server },
  {
    kind: 'Volume',
    base: 'storage/volume',
    service: 'cinder',
    get: (id) => cinderApi.getVolume(id),
    pick: (r) => r?.volume,
  },
  { kind: 'Network', base: 'network/networks', get: (id) => neutronApi.getNetwork(id), pick: (r) => r?.network },
  { kind: 'Router', base: 'network/router', get: (id) => neutronApi.getRouter(id), pick: (r) => r?.router },
  { kind: 'Port', base: 'network/port', get: (id) => neutronApi.getPort(id), pick: (r) => r?.port },
  {
    kind: 'Floating IP',
    base: 'network/floatingip',
    get: (id) => neutronApi.getFloatingIp(id),
    pick: (r) => r?.floatingip,
    name: (o) => o.floating_ip_address,
  },
  {
    kind: 'Security Group',
    base: 'network/security-group',
    get: (id) => neutronApi.getSecurityGroup(id),
    pick: (r) => r?.security_group,
  },
  { kind: 'Image', base: 'compute/image', service: 'glance', get: (id) => glanceApi.getImage(id), pick: (r) => r },
];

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

const lookupUuid = async (id, admin) => {
  const kinds = KINDS.filter((k) => !k.service || hasEndpoint(k.service));
  const settled = await Promise.allSettled(kinds.map((k) => k.get(id)));
  return settled.flatMap((s, i) => {
    const obj = s.status === 'fulfilled' ? kinds[i].pick(s.value) : null;
    return obj?.id ? [toResult(kinds[i], obj, admin)] : [];
  });
};

const searchServers = async (query, admin) => {
  const q = query.trim();
  const filter = isIpLike(q) ? { ip: `^${escapeRegex(q)}` } : { name: escapeRegex(q) };
  const res = await novaApi.listServers({ ...filter, limit: 8, ...(admin ? { all_tenants: 1 } : {}) });
  return (res?.servers || []).map((server) => ({
    ...toResult(KINDS[0], server, admin),
    subtitle: serverIps(server).join(', ') || server.id,
  }));
};

/** Resource matches for a palette query; never throws (a failed service just adds nothing) */
export const searchResources = async (query, { admin = false } = {}) => {
  const q = (query || '').trim();
  if (q.length < 2) return [];
  try {
    return isUuid(q) ? await lookupUuid(q, admin) : await searchServers(q, admin);
  } catch {
    return [];
  }
};
