import apiClient from '@/api/core/client';
import { glanceApi } from '@/api/storage/glance';
import { keystoneApi } from '@/api/identity/keystone';
import { serviceBase, versionHeaders } from '@/api/core/endpoints';
import { getPage, sortParams, pageParams } from '@/api/core/paging';

/** Data side of the recycle bin (legacy RecycleBinStore): soft-deleted instances read from Nova */

const serverAction = (id, body) =>
  apiClient.post(`${serviceBase('nova')}/servers/${id}/action`, body, versionHeaders('nova'));

export const recycleApi = {
  /** legacy ServerStore.restore */
  restore: (id) => serverAction(id, { restore: null }),
  /** legacy ServerStore.forceDelete */
  forceDelete: (id) => serverAction(id, { forceDelete: null }),
};

/**
 * Nova [DEFAULT] reclaim_instance_interval in seconds (lab: 604800, 7 days). Nova does not expose it, so the
 * console must be built with the same value (VITE_RECLAIM_INSTANCE_INTERVAL) to show the right expiry time.
 */
export const RECLAIM_INTERVAL_S = Number(import.meta.env.VITE_RECLAIM_INSTANCE_INTERVAL) || 604800;

const addressesOf = (server, type) =>
  Object.values(server.addresses || {})
    .flat()
    .filter((a) => (a['OS-EXT-IPS:type'] || 'fixed') === type)
    .map((a) => a.addr)
    .filter(Boolean);

/**
 * A Nova server in the shape of the skyline recycle_servers extension (the columns read that shape):
 * deleted_at = updated_at (the soft delete is the last update), reclaim_timestamp = updated_at + interval, in ms.
 */
export const toRecycleServer = (server, { images = {}, intervalS = RECLAIM_INTERVAL_S } = {}) => {
  const imageId = server.image && typeof server.image === 'object' ? server.image.id : '';
  const image = images[imageId];
  const updated = server.updated_at ? Date.parse(server.updated_at) : NaN;
  return {
    ...server,
    project_id: server.tenant_id,
    host: server['OS-EXT-SRV-ATTR:host'],
    image: imageId,
    image_name: image?.name,
    image_os_distro: image?.os_distro,
    fixed_addresses: addressesOf(server, 'fixed'),
    floating_addresses: addressesOf(server, 'floating'),
    deleted_at: server.updated_at,
    reclaim_timestamp: Number.isNaN(updated) ? undefined : updated + intervalS * 1000,
    origin_data: server,
  };
};

/** Name and os_distro of each image the servers boot from (one GET per distinct image; failures leave '-') */
const loadImages = async (servers) => {
  const ids = [...new Set(servers.map((s) => s.image?.id).filter(Boolean))];
  const settled = await Promise.allSettled(ids.map((id) => glanceApi.getImage(id)));
  return Object.fromEntries(
    settled.flatMap((r, i) => (r.status === 'fulfilled' && r.value ? [[ids[i], r.value]] : []))
  );
};

/**
 * Project names filter (admin): Nova filters by project ID only, so the name is resolved through Keystone
 * first (exact name, as the legacy filter); an empty list means no project has that name.
 */
const projectIdsByName = async (name) => {
  const res = await keystoneApi.listProjects({ name });
  return (res?.projects || []).map((p) => p.id);
};

/**
 * Soft-deleted servers straight from Nova: GET /servers/detail?deleted=true&status=SOFT_DELETED (+ all_tenants
 * on the admin page). The skyline extension (/extension/recycle_servers) answers 500 as soon as one
 * soft-deleted server exists (skyline-apiserver validates reclaim_timestamp before setting it). `deleted` is an
 * admin-only filter by default: project members need Nova policy
 * os_compute_api:servers:allow_all_filters = rule:project_member_or_admin; Nova still scopes them to their project.
 */
export const fetchRecycleServersPage = async ({ ctx = {}, limit, marker, filters = {}, sortKey, sortDir } = {}) => {
  const params = {
    deleted: true,
    status: 'SOFT_DELETED',
    ...pageParams({ limit, marker }),
    ...sortParams('nova', sortKey, sortDir),
  };
  if (ctx.isAdmin) params.all_tenants = 1;
  if (filters.name) params.name = filters.name;
  if (ctx.isAdmin && filters.project_name) {
    const ids = await projectIdsByName(filters.project_name);
    if (!ids.length) return { items: [], hasNext: false };
    [params.project_id] = ids;
  }
  const res = await getPage(`${serviceBase('nova')}/servers/detail`, {
    key: 'servers',
    params,
    config: versionHeaders('nova'),
  });
  const images = await loadImages(res.items);
  return { ...res, items: res.items.map((s) => toRecycleServer(s, { images })) };
};

/** Whole list (client-side mode): every page of the same Nova query */
export const fetchRecycleServers = async ({ isAdmin } = {}) => {
  const items = [];
  let marker;
  for (let page = 0; page < 20; page += 1) {
    // eslint-disable-next-line no-await-in-loop
    const res = await fetchRecycleServersPage({
      ctx: { isAdmin },
      limit: 100,
      marker,
      sortKey: 'updated_at',
      sortDir: 'desc',
    });
    items.push(...res.items);
    if (!res.hasNext || !res.marker) break;
    marker = res.marker;
  }
  return items;
};

export const recycleServerSide = { defaultSortKey: 'updated_at', fetchPage: fetchRecycleServersPage };
