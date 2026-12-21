// Data of the instance detail page: the nova server enriched with its flavor, image,
// attached volumes, neutron ports and security groups (with their rules).
import { novaApi } from '@/api/compute/nova';
import { cinderApi } from '@/api/storage/cinder';
import { neutronApi } from '@/api/network/neutron';
import { glanceApi } from '@/api/storage/glance';
import { toSecurityGroupView } from '@/pages/Instances/detail/securityGroupRules';

async function resolveVolumes(srv, id) {
  const attached = srv['os-extended-volumes:volumes_attached'] || [];
  if (!(attached.length > 0 && srv.tenant_id)) return { attached, enrichedVolumes: [] };
  const volPromises = attached.map((v) => cinderApi.getVolume(srv.tenant_id, v.id).catch(() => null));
  const volResults = await Promise.allSettled(volPromises);
  const enrichedVolumes = volResults.map((r, i) => {
    if (r.status === 'fulfilled' && r.value?.volume) {
      const vData = r.value.volume;
      const att = (vData.attachments || []).find((a) => a.server_id === id);
      return {
        ...attached[i],
        ...vData,
        device: att?.device || '/dev/vda',
        isBootable: vData.bootable === 'true' || vData.bootable === true,
      };
    }
    return {
      ...attached[i],
      id: attached[i]?.id,
      device: '/dev/vda',
      isBootable: true,
    };
  });
  return { attached, enrichedVolumes };
}

// Resolve image from root volume if server.image is empty (boot-from-volume)
async function resolveImage(srv, enrichedVolumes, t) {
  let enrichedImage = srv.image;
  // nova returns { id, links } only: resolve name / os_distro from glance (legacy itemInList.image_name)
  if (enrichedImage && typeof enrichedImage === 'object' && enrichedImage.id && !enrichedImage.name) {
    try {
      const img = await glanceApi.getImage(enrichedImage.id);
      if (img?.id)
        enrichedImage = {
          ...enrichedImage,
          name: img.name,
          os_distro: img.os_distro,
          disk_format: img.disk_format,
        };
    } catch {
      // image deleted or not visible
    }
  }
  const rootVol = enrichedVolumes.find((v) => v.isBootable || v.device === '/dev/vda');
  if (!enrichedImage || typeof enrichedImage === 'string') {
    if (rootVol?.volume_image_metadata?.image_name) {
      enrichedImage = {
        id: rootVol.volume_image_metadata.image_id,
        name: rootVol.volume_image_metadata.image_name,
        os_distro: rootVol.volume_image_metadata.os_distro || 'linux',
        disk_format: rootVol.volume_image_metadata.disk_format,
      };
    } else if (typeof srv.image === 'string' && srv.image.length > 0) {
      enrichedImage = { id: srv.image, name: srv.image };
    } else {
      enrichedImage = { name: t('Boot from Volume'), isVolumeBacked: true };
    }
  }
  return enrichedImage;
}

async function resolveSecurityGroups(srv, enrichedPorts, secGroupsRes, t) {
  const attachedSgIds = new Set();
  enrichedPorts.forEach((p) => {
    (p.security_groups || []).forEach((sgId) => attachedSgIds.add(sgId));
  });

  let allSgs = [];
  if (secGroupsRes.status === 'fulfilled' && secGroupsRes.value?.security_groups) {
    allSgs = secGroupsRes.value.security_groups;
  }

  // For any attached security group ID not found in list, query individually
  const missingIds = [...attachedSgIds].filter((sgId) => !allSgs.some((s) => s.id === sgId));
  if (missingIds.length > 0) {
    const missingPromises = missingIds.map((sgId) => neutronApi.getSecurityGroup(sgId).catch(() => null));
    const missingResults = await Promise.allSettled(missingPromises);
    missingResults.forEach((r) => {
      if (r.status === 'fulfilled' && r.value?.security_group) {
        allSgs.push(r.value.security_group);
      }
    });
  }

  // all security groups belonging to this project, for the attach selector
  const projectSecurityGroups = allSgs.filter(
    (sg) => !srv.tenant_id || sg.project_id === srv.tenant_id || sg.tenant_id === srv.tenant_id
  );

  // security groups that strictly belong to this instance
  const matchedSgs = allSgs.filter((sg) => {
    // 1. Primary ground truth: security group attached to the instance's active network ports
    if (attachedSgIds.size > 0 && attachedSgIds.has(sg.id)) {
      return true;
    }
    // 2. Attached via Nova server metadata (MUST belong to the same project to avoid cross-tenant name collisions)
    const isSameProject = !srv.tenant_id || sg.project_id === srv.tenant_id || sg.tenant_id === srv.tenant_id;
    const matchedByName = (srv.security_groups || []).some((s) => s.name === sg.name || s.id === sg.id);
    return isSameProject && matchedByName;
  });

  const securityGroups = (
    matchedSgs.length > 0
      ? matchedSgs
      : (srv.security_groups || []).map((s) => ({ name: s.name, security_group_rules: [] }))
  ).map((sg) => toSecurityGroupView(sg, t));

  return { projectSecurityGroups, securityGroups };
}

/**
 * Load everything the instance detail shows.
 * Resolves to one of:
 * - `{ instance: null }` when nova returned no server;
 * - `{ softDeletedId }` when `redirectSoftDeleted` is set and the server is soft deleted
 *   (legacy: a soft-deleted server is shown in the recycle bin detail);
 * - `{ instance, volumes, ports, projectSecurityGroups, serverGroupId }`.
 * Rejects when the server itself cannot be read.
 */
export async function loadInstanceDetail(id, { t, fallbackProjectId, redirectSoftDeleted }) {
  // microversion 2.79: embedded flavor (original_name, vcpus, ram) like legacy
  const res = await novaApi.getServerV(id);
  const srv = res?.server || res;
  if (!srv) return { instance: null };
  if (redirectSoftDeleted && String(srv.status).toLowerCase() === 'soft_deleted') {
    return { softDeletedId: srv.id || id };
  }

  const instanceProjectId = srv.tenant_id || srv.project_id || fallbackProjectId;

  // Concurrently query flavor list, neutron ports, security groups scoped to project
  const [flavorsRes, portsRes, secGroupsRes] = await Promise.allSettled([
    novaApi.listFlavorsV(),
    neutronApi.listPorts({ device_id: id }),
    neutronApi.listSecurityGroups(instanceProjectId ? { project_id: instanceProjectId } : {}),
  ]);

  // Enrich flavor information
  let enrichedFlavor = srv.flavor || {};
  if (flavorsRes.status === 'fulfilled' && flavorsRes.value?.flavors) {
    const match = flavorsRes.value.flavors.find((f) => String(f.id) === String(srv.flavor?.id));
    if (match) {
      enrichedFlavor = {
        ...enrichedFlavor,
        ...match,
        original_name: match.name,
      };
    }
  }

  const { attached, enrichedVolumes } = await resolveVolumes(srv, id);
  const enrichedImage = await resolveImage(srv, enrichedVolumes, t);

  let enrichedPorts = [];
  if (portsRes.status === 'fulfilled' && portsRes.value?.ports) {
    enrichedPorts = portsRes.value.ports;
  }

  const { projectSecurityGroups, securityGroups } = await resolveSecurityGroups(srv, enrichedPorts, secGroupsRes, t);

  return {
    instance: {
      ...srv,
      flavor: enrichedFlavor,
      image: enrichedImage,
      raw: srv,
      volumesAttached: enrichedVolumes.length > 0 ? enrichedVolumes : attached,
      security_groups: securityGroups,
    },
    volumes: enrichedVolumes,
    ports: enrichedPorts,
    projectSecurityGroups,
    // legacy serverGroupCard
    serverGroupId: (srv.server_groups || [])[0] || null,
  };
}

/** Network Info rows: one per address of the server, matched to its neutron port by MAC */
export function buildNetworkList(instance, ports) {
  if (!instance) return [];
  const addresses = instance.addresses || {};
  const list = [];
  Object.entries(addresses).forEach(([netName, addrs]) => {
    if (Array.isArray(addrs)) {
      addrs.forEach((a) => {
        const matchedPort = ports.find(
          (p) => p.mac_address?.toLowerCase() === a['OS-EXT-IPS-MAC:mac_addr']?.toLowerCase()
        );
        list.push({
          networkName: netName,
          ip: a.addr,
          type: a['OS-EXT-IPS:type'] || 'fixed',
          mac: a['OS-EXT-IPS-MAC:mac_addr'] || '-',
          portId: matchedPort?.id || '-',
          portStatus: matchedPort?.status || 'ACTIVE',
        });
      });
    }
  });
  return list;
}
