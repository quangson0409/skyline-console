/** Topology data: Neutron / Nova / Octavia fetch, status classification and the relational model. */
import React from 'react';
import { neutronApi } from '@/api/network/neutron';
import { novaApi } from '@/api/compute/nova';
import { octaviaApi } from '@/api/network/octavia';
import { t } from '@/core/i18n';

/* ---------------- IP & Status Classification Helpers ---------------- */
export const isExternalNetwork = (n) => !!n?.['router:external'];

export const ipToBigInt = (ip) => {
  const s = String(ip || '').trim();
  if (/^\d+\.\d+\.\d+\.\d+$/.test(s)) {
    return s.split('.').reduce((acc, p) => acc * 256n + BigInt(Number(p)), 0n);
  }
  if (!s.includes(':')) return null;
  const [head, tail] = s.split('::');
  const h = head ? head.split(':') : [];
  const tl = tail !== undefined && tail ? tail.split(':') : [];
  const fill = tail !== undefined ? Array(8 - h.length - tl.length).fill('0') : [];
  const parts = [...h, ...fill, ...tl];
  if (parts.length !== 8) return null;
  try {
    return parts.reduce((acc, p) => acc * 65536n + BigInt(parseInt(p || '0', 16)), 0n);
  } catch {
    return null;
  }
};

export const isIpInRange = (ip, start, end) => {
  const v = ipToBigInt(ip);
  const a = ipToBigInt(start);
  const b = ipToBigInt(end);
  if (v === null || a === null || b === null) return false;
  return v >= a && v <= b;
};

export const inPools = (ip, pools) => (pools || []).some((p) => isIpInRange(ip, p.start, p.end));

export const shortIp = (ip) => {
  if (!ip) return '';
  const s = String(ip).trim();
  const parts = s.split('.');
  if (parts.length === 4) return `.${parts[2]}.${parts[3]}`;
  return s.length > 12 ? `…${s.slice(-10)}` : s;
};

/**
 * Classifies an instance into 'active' | 'shutoff' | 'error'
 * Ensures SHUTOFF / STOPPED / PAUSED / SUSPENDED are never misclassified as ERROR.
 */
export const classifyServerState = (s) => {
  const rawStatus = String(s?.status || '').toUpperCase();
  const rawVmState = String(s?.vm_state || s?.['OS-EXT-STS:vm_state'] || '').toLowerCase();

  if (rawStatus === 'ERROR' || rawStatus === 'FAULT' || rawVmState === 'error' || rawVmState === 'crashed') {
    return 'error';
  }
  if (
    rawStatus === 'ACTIVE' ||
    rawStatus === 'RUNNING' ||
    rawStatus === 'BUILD' ||
    rawStatus === 'REBUILD' ||
    rawStatus === 'MIGRATING' ||
    rawStatus === 'RESIZE' ||
    rawVmState === 'active' ||
    rawVmState === 'building'
  ) {
    return 'active';
  }
  // SHUTOFF, STOPPED, PAUSED, SUSPENDED, SHELVED, SOFT_DELETED, etc.
  return 'shutoff';
};

export const classifyRouterState = (r) => {
  const st = String(r?.status || '').toUpperCase();
  if (st === 'ERROR') return 'error';
  if (st === 'ACTIVE' || st === 'BUILD') return 'active';
  return 'shutoff';
};

/** nova server -> legacy skyline extension shape */
export const normalizeServer = (s) => {
  if (Array.isArray(s.fixed_addresses)) {
    return {
      ...s,
      vm_state: s.vm_state || s['OS-EXT-STS:vm_state'] || String(s.status || '').toLowerCase(),
      image_name: s.image_name || s.image?.name || '',
    };
  }
  const fixed = [];
  const floating = [];
  Object.values(s.addresses || {}).forEach((list) =>
    (list || []).forEach((a) => {
      if (a['OS-EXT-IPS:type'] === 'floating') floating.push(a.addr);
      else fixed.push(a.addr);
    })
  );
  return {
    ...s,
    fixed_addresses: fixed,
    floating_addresses: floating,
    vm_state: s.vm_state || s['OS-EXT-STS:vm_state'] || String(s.status || '').toLowerCase(),
    image_name: s.image_name || s.image?.name || '',
  };
};

export const fetchTopology = async (projectId) => {
  const safe = (p) => p.catch(() => ({}));
  const params = { project_id: projectId };
  // Only the networks the topology draws (own, shared, external): an unfiltered list returns every
  // project's networks for an admin token.
  const [ownNetRes, sharedNetRes, extNetRes, ownSubnetRes, routerRes, portRes, lbRes, fipRes, sgRes] =
    await Promise.all([
      safe(neutronApi.listNetworks(params)),
      safe(neutronApi.listNetworks({ shared: true })),
      safe(neutronApi.listNetworks({ 'router:external': true })),
      safe(neutronApi.listSubnets(params)),
      safe(neutronApi.listRouters(params)),
      safe(neutronApi.listPorts(params)),
      safe(octaviaApi.listLoadBalancers(params)),
      safe(neutronApi.listFloatingIps(params)),
      safe(neutronApi.listSecurityGroups(params)),
    ]);
  let servers = [];
  try {
    servers = (await neutronApi.skylineExtension('servers'))?.servers;
    if (!Array.isArray(servers)) throw new Error('no servers');
  } catch {
    servers = (await safe(novaApi.listServers()))?.servers || [];
  }
  const networkMap = new Map();
  [ownNetRes, sharedNetRes, extNetRes].forEach((res) => (res?.networks || []).forEach((n) => networkMap.set(n.id, n)));
  const networks = [...networkMap.values()].filter(
    (n) => isExternalNetwork(n) || n.shared || n.project_id === projectId || n.tenant_id === projectId
  );
  // subnets of shared / external networks belong to other projects
  const foreignNetIds = networks.filter((n) => n.project_id !== projectId).map((n) => n.id);
  const foreignSubnetRes = foreignNetIds.length
    ? await safe(neutronApi.listSubnets({ network_id: foreignNetIds }))
    : {};
  const subnetMap = new Map();
  [ownSubnetRes, foreignSubnetRes].forEach((res) => (res?.subnets || []).forEach((sn) => subnetMap.set(sn.id, sn)));

  // Router interface and gateway ports often have empty or system project_id, so query by device_id to ensure completeness
  const routers = routerRes?.routers || [];
  let allPorts = portRes?.ports || [];
  const existingPortIds = new Set(allPorts.map((p) => p.id));
  try {
    const routerPortsList = await Promise.all(routers.map((r) => safe(neutronApi.listPorts({ device_id: r.id }))));
    routerPortsList.forEach((res) => {
      (res?.ports || []).forEach((p) => {
        if (!existingPortIds.has(p.id)) {
          existingPortIds.add(p.id);
          allPorts.push(p);
        }
      });
    });
  } catch {
    // fallback to portRes
  }

  return {
    networks,
    subnets: [...subnetMap.values()],
    routers,
    ports: allPorts,
    servers: (servers || []).map(normalizeServer),
    loadbalancers: lbRes?.loadbalancers || [],
    floatingIps: fipRes?.floatingips || [],
    securityGroups: sgRes?.security_groups || [],
  };
};

/* ---------------- Relational Model Builder ---------------- */
export const DEFAULT_VMS_PER_SUBNET = 6;
export const VM_COLS_PER_ROW = 2;

export function buildVerticalTopologyModel(
  data,
  {
    showInstances,
    searchQuery,
    focusRouterId,
    alertsOnly,
    sdnLinks = [],
    hideShutoff = false,
    onlyFip = false,
    showLbs = true,
  }
) {
  const {
    networks = [],
    subnets = [],
    routers = [],
    ports = [],
    servers = [],
    loadbalancers = [],
    floatingIps = [],
    securityGroups = [],
  } = data || {};
  const q = String(searchQuery || '')
    .trim()
    .toLowerCase();
  const matchesQuery = (arr) => Boolean(q && arr.some((item) => item && String(item).toLowerCase().includes(q)));

  const subnetMap = Object.fromEntries(subnets.map((s) => [s.id, s]));
  const extNetworksRaw = networks.filter(isExternalNetwork);
  const extNetworks = extNetworksRaw.length
    ? extNetworksRaw.map((n) => ({
        ...n,
        subnetObjs: (n.subnets || []).map((sid) => subnetMap[sid]).filter(Boolean),
      }))
    : [
        {
          id: 'ext-default',
          name: t('External Network'),
          'router:external': true,
          subnetObjs: [],
        },
      ];

  routers.forEach((r) => {
    const nid = r?.external_gateway_info?.network_id;
    if (nid && !extNetworks.some((en) => en.id === nid)) {
      extNetworks.push({
        id: nid,
        name: r.external_gateway_info?.network_name || nid.slice(0, 12),
        'router:external': true,
        subnetObjs: [],
      });
    }
  });

  // Map router -> connected subnet IDs and gateway IPs (including interactive SDN links)
  const routerGatewayIpBySubnet = {};
  const routerNodes = routers.map((r) => {
    const sdnWanLink = sdnLinks.find((l) => l.kind === 'wan-router' && l.routerId === r.id);
    const extNetId =
      sdnWanLink?.wanId ||
      r?.external_gateway_info?.network_id ||
      (r?.external_gateway_info ? extNetworks[0]?.id : null);
    const extFixedIps = (r?.external_gateway_info?.external_fixed_ips || []).map((ip) => ip.ip_address).filter(Boolean);
    const routerPorts = ports.filter((p) => p.device_id === r.id);
    const connectedSubnetIds = [];
    routerPorts.forEach((p) => {
      (p.fixed_ips || []).forEach((fip) => {
        if (fip.subnet_id && !connectedSubnetIds.includes(fip.subnet_id)) {
          connectedSubnetIds.push(fip.subnet_id);
          if (fip.ip_address) {
            routerGatewayIpBySubnet[`${r.id}:${fip.subnet_id}`] = fip.ip_address;
          }
        }
      });
    });

    sdnLinks
      .filter((l) => l.kind === 'router-subnet' && l.routerId === r.id)
      .forEach((l) => {
        if (l.subnetId && !connectedSubnetIds.includes(l.subnetId)) {
          connectedSubnetIds.push(l.subnetId);
        }
      });

    const stateCategory = classifyRouterState(r);
    return {
      id: r.id,
      name: r.name || r.id.slice(0, 10),
      status: r.status || 'UNKNOWN',
      stateCategory,
      healthy: stateCategory === 'active',
      isError: stateCategory === 'error',
      extNetId,
      extFixedIps,
      snatEnabled: r?.external_gateway_info?.enable_snat !== false,
      connectedSubnetIds,
      raw: { ...r, subnets: connectedSubnetIds },
    };
  });

  // Map servers -> attached subnets and IP addresses
  const internalNetworks = networks.filter((n) => !isExternalNetwork(n));
  const extSubnetIds = new Set();
  extNetworks.forEach((en) => (en.subnets || []).forEach((sid) => extSubnetIds.add(sid)));

  const serverItems = showInstances
    ? servers
        .map((s) => {
          const subnetIps = {};
          const addSubIp = (sid, ipAddr) => {
            if (!sid) return;
            if (!subnetIps[sid]) subnetIps[sid] = [];
            if (ipAddr && !subnetIps[sid].includes(ipAddr)) subnetIps[sid].push(ipAddr);
          };

          const sPorts = ports.filter((p) => p.device_id === s.id && p.fixed_ips?.length);
          sPorts.forEach((p) => {
            (p.fixed_ips || []).forEach((fip) => {
              if (!extSubnetIds.has(fip.subnet_id)) {
                addSubIp(fip.subnet_id, fip.ip_address);
              }
            });
          });

          const fixedNetIds = sPorts.map((p) => p.network_id);
          (s.fixed_addresses || []).forEach((addr) => {
            internalNetworks.forEach((n) => {
              if (fixedNetIds.length && !fixedNetIds.includes(n.id)) return;
              (n.subnets || []).forEach((sid) => {
                if (inPools(addr, subnetMap[sid]?.allocation_pools)) {
                  addSubIp(sid, addr);
                }
              });
            });
          });

          // Merge SDN connections drawn on topology canvas
          const vmSdnLinks = sdnLinks.filter((l) => l.kind === 'vm-subnet' && l.vmId === s.id);
          vmSdnLinks.forEach((l) => {
            addSubIp(l.subnetId, l.ipAddress || 'DHCP (SDN)');
          });

          const attachedSubnetIds = Object.keys(subnetIps);
          const stateCategory = classifyServerState(s);
          const displayStatus = String(
            s.status || s.vm_state || (stateCategory === 'shutoff' ? 'SHUTOFF' : 'ACTIVE')
          ).toUpperCase();

          const realNicCount = Math.max(attachedSubnetIds.length, sPorts.length, (s.fixed_addresses || []).length);

          return {
            id: s.id,
            name: s.name || s.id.slice(0, 10),
            status: displayStatus,
            stateCategory, // 'active' | 'shutoff' | 'error'
            healthy: stateCategory === 'active',
            isShutoff: stateCategory === 'shutoff',
            isError: stateCategory === 'error',
            fixedAddresses: s.fixed_addresses || [],
            floatingAddresses: s.floating_addresses || [],
            subnetIps,
            attachedSubnetIds,
            hasNic: realNicCount > 0,
            nicCount: realNicCount,
            hasSdnOverlayLink: vmSdnLinks.length > 0,
            raw: s,
          };
        })
        .filter((vm) => {
          if (hideShutoff && vm.isShutoff) return false;
          if (onlyFip && vm.floatingAddresses.length === 0) return false;
          return true;
        })
    : [];

  // Build VPC containers -> Subnets -> VMs
  const vpcGroups = [];
  const placedServerIds = new Set();

  internalNetworks.forEach((net, netIdx) => {
    const netSubnets = (net.subnets || []).map((sid) => subnetMap[sid]).filter(Boolean);

    const subnetCards = netSubnets.map((sub, subIdx) => {
      const connectedRouters = routerNodes.filter((r) => r.connectedSubnetIds.includes(sub.id));
      const attachedVms = serverItems
        .filter((vm) => vm.attachedSubnetIds.includes(sub.id))
        .map((vm) => {
          placedServerIds.add(vm.id);
          const ipInSub = vm.subnetIps[sub.id]?.[0] || vm.fixedAddresses[0] || '';
          const isMatched = matchesQuery([vm.name, vm.id, ...vm.fixedAddresses, ...vm.floatingAddresses]);
          return {
            ...vm,
            ipInSubnet: ipInSub,
            isSearchMatch: isMatched,
          };
        })
        // Sort order: Search match -> Error -> Active (with FIP first) -> Shutoff
        .sort((a, b) => {
          if (a.isSearchMatch !== b.isSearchMatch) return a.isSearchMatch ? -1 : 1;
          const rank = (v) => (v.isError ? 0 : v.healthy ? 1 : 2);
          if (rank(a) !== rank(b)) return rank(a) - rank(b);
          if (a.floatingAddresses.length > 0 !== b.floatingAddresses.length > 0) {
            return a.floatingAddresses.length > 0 ? -1 : 1;
          }
          return String(a.name).localeCompare(String(b.name));
        });

      const errorVmCount = attachedVms.filter((v) => v.isError).length;
      const shutoffVmCount = attachedVms.filter((v) => v.isShutoff).length;
      const activeVmCount = attachedVms.filter((v) => v.healthy).length;
      const subnetMatch = matchesQuery([sub.name, sub.id, sub.cidr, sub.gateway_ip, net.name]);

      return {
        id: sub.id,
        code: `vSW-0${subIdx + 1}`,
        name: sub.name || sub.id.slice(0, 10),
        cidr: sub.cidr || '',
        gatewayIp:
          connectedRouters.map((r) => routerGatewayIpBySubnet[`${r.id}:${sub.id}`]).find(Boolean) ||
          sub.gateway_ip ||
          '-',
        dhcpEnabled: sub.enable_dhcp !== false,
        networkId: net.id,
        networkName: net.name || net.id.slice(0, 10),
        accentIndex: (netIdx + subIdx) % 2, // 0 = Skyline Blue (#0068FF), 1 = Sky Blue (#0284C7)
        connectedRouterIds: connectedRouters.map((r) => r.id),
        vms: attachedVms,
        activeVmCount,
        shutoffVmCount,
        errorVmCount,
        isSearchMatch: subnetMatch || attachedVms.some((v) => v.isSearchMatch),
        raw: sub,
        networkRaw: net,
      };
    });

    const allRouterIdsForVpc = [...new Set(subnetCards.flatMap((sc) => sc.connectedRouterIds))];
    const totalVms = subnetCards.reduce((acc, sc) => acc + sc.vms.length, 0);
    const totalErrors = subnetCards.reduce((acc, sc) => acc + sc.errorVmCount, 0);
    const totalShutoff = subnetCards.reduce((acc, sc) => acc + sc.shutoffVmCount, 0);

    vpcGroups.push({
      id: net.id,
      name: net.name || net.id.slice(0, 10),
      shared: !!net.shared,
      status: net.status || 'UNKNOWN',
      segType: net['provider:network_type'] || '',
      segId: net['provider:segmentation_id'] || '',
      routerIds: allRouterIdsForVpc,
      subnets: subnetCards,
      totalVms,
      totalErrors,
      totalShutoff,
      raw: net,
    });
  });

  // Unattached / No-NIC VMs (SDN Pool)
  const unplacedVms = serverItems.filter((vm) => !placedServerIds.has(vm.id));
  if (unplacedVms.length > 0) {
    const formattedUnplaced = unplacedVms.map((vm) => ({
      ...vm,
      isUnattachedVm: true,
      ipInSubnet: vm.fixedAddresses[0] || vm.floatingAddresses[0] || '',
      isSearchMatch: matchesQuery([vm.name, vm.id, ...vm.fixedAddresses, ...vm.floatingAddresses]),
    }));
    vpcGroups.push({
      id: 'vpc-unattached',
      name: t('Unattached / SDN Instance Pool'),
      isUnattachedPool: true,
      shared: false,
      status: 'ACTIVE',
      segType: 'SDN',
      segId: 'POOL',
      routerIds: [],
      subnets: [
        {
          id: 'sub-unattached',
          code: 'SDN-BUS',
          name: t('No-NIC / Unattached SDN Bus'),
          isUnattachedPool: true,
          cidr: 'SDN Ready',
          gatewayIp: '-',
          dhcpEnabled: false,
          networkId: 'vpc-unattached',
          networkName: t('Unattached / SDN Instance Pool'),
          accentIndex: 1,
          connectedRouterIds: [],
          vms: formattedUnplaced,
          activeVmCount: formattedUnplaced.filter((v) => v.healthy).length,
          shutoffVmCount: formattedUnplaced.filter((v) => v.isShutoff).length,
          errorVmCount: formattedUnplaced.filter((v) => v.isError).length,
          isSearchMatch: formattedUnplaced.some((v) => v.isSearchMatch),
          raw: { id: 'sub-unattached', name: t('No-NIC / Unattached SDN Bus') },
          networkRaw: { id: 'vpc-unattached', name: t('Unattached / SDN Instance Pool') },
        },
      ],
      totalVms: formattedUnplaced.length,
      totalErrors: formattedUnplaced.filter((v) => v.isError).length,
      totalShutoff: formattedUnplaced.filter((v) => v.isShutoff).length,
      raw: { id: 'vpc-unattached', name: t('Unattached / SDN Instance Pool') },
    });
  }

  const allSubnetsFlat = vpcGroups.flatMap((v) => v.subnets);
  const subnetById = Object.fromEntries(allSubnetsFlat.map((s) => [s.id, s]));

  routerNodes.forEach((r) => {
    const rSubs = r.connectedSubnetIds.map((sid) => subnetById[sid]).filter(Boolean);
    const vmIdSet = new Set();
    let errCount = r.isError ? 1 : 0;
    let shutCount = 0;
    rSubs.forEach((s) => {
      s.vms.forEach((v) => {
        if (!vmIdSet.has(v.id)) {
          vmIdSet.add(v.id);
          if (v.isError) errCount += 1;
          if (v.isShutoff) shutCount += 1;
        }
      });
    });
    r.totalVms = vmIdSet.size;
    r.errorCount = errCount;
    r.shutoffCount = shutCount;
    r.isSearchMatch = matchesQuery([r.name, r.id, ...r.extFixedIps]);
  });

  // Apply Focus Router & Alerts Only filters
  let filteredRouters = routerNodes;
  let filteredVpcs = vpcGroups;

  if (focusRouterId && focusRouterId !== 'ALL') {
    filteredRouters = routerNodes.filter((r) => r.id === focusRouterId);
    filteredVpcs = vpcGroups
      .map((vpc) => ({
        ...vpc,
        subnets: vpc.subnets.filter((s) => s.connectedRouterIds.includes(focusRouterId)),
      }))
      .filter((vpc) => vpc.subnets.length > 0);
  }

  if (alertsOnly) {
    filteredVpcs = filteredVpcs
      .map((vpc) => ({
        ...vpc,
        subnets: vpc.subnets.filter(
          (s) =>
            s.errorVmCount > 0 ||
            s.connectedRouterIds.some((rid) => {
              const rn = routerNodes.find((r) => r.id === rid);
              return rn && rn.isError;
            })
        ),
      }))
      .filter((vpc) => vpc.subnets.length > 0);
    const activeRouterIds = new Set(filteredVpcs.flatMap((v) => v.subnets.flatMap((s) => s.connectedRouterIds)));
    filteredRouters = filteredRouters.filter((r) => r.isError || r.errorCount > 0 || activeRouterIds.has(r.id));
  }

  const totalInstances = serverItems.length;
  const activeInstances = serverItems.filter((s) => s.healthy).length;
  const shutoffInstances = serverItems.filter((s) => s.isShutoff).length;
  const errorInstances = serverItems.filter((s) => s.isError).length;
  const errorRouters = routerNodes.filter((r) => r.isError).length;

  return {
    networks,
    extNetworks,
    routers: filteredRouters,
    allRouters: routerNodes,
    vpcGroups: filteredVpcs,
    allVpcGroups: vpcGroups,
    allSubnetsFlat,
    subnetById,
    serverItems,
    loadbalancers: showLbs ? loadbalancers : [],
    floatingIps,
    securityGroups,
    allPorts: ports,
    stats: {
      totalRouters: routerNodes.length,
      totalSubnets: subnets.length,
      totalInstances,
      activeInstances,
      shutoffInstances,
      totalErrors: errorInstances + errorRouters,
    },
  };
}
