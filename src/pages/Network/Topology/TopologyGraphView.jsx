/**
 * Modern SVG Network Topology Graph (TopologyGraphView)
 *
 * Implements 5 Sysadmin Operational Cockpit Capabilities:
 *   1. IPAM & Subnet Capacity Metering (dynamic usage progress bar, warning/critical indicators)
 *   2. FinOps & Orphan Detection (Unassigned Floating IPs pool badge, Unattached ports alert)
 *   3. Scale-Friendly Filters (Hide Shutoff VMs, Only VMs with Public FIP, Toggle LBs)
 *   4. Interactive Packet Tracing (Click node to highlight complete path WAN -> Router -> Subnet -> VM with animated dash flow)
 *   5. 1-Click Context Ops (Right-click context menu on nodes: noVNC Console, Attach NIC, Reboot, Add Interface, Set Gateway)
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Dropdown, message, Modal, Tooltip } from 'antd';
import {
  ApiOutlined,
  CameraOutlined,
  CompassOutlined,
  DesktopOutlined,
  DownloadOutlined,
  FullscreenExitOutlined,
  FullscreenOutlined,
  GlobalOutlined,
  LinkOutlined,
  MinusOutlined,
  PlusOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import PacketProbeModal from './PacketProbeModal';
import { novaApi } from '@/api/nova';
import { connectSubnetAction, setGatewayAction } from '../Router/actions';
import { createSubnetAction } from '@/pages/Networks/NetworkParts/actions';
import { t } from '@/core/i18n';

/* ---------------- Palette Definitions ---------------- */
export const NETWORK_PALETTES = [
  {
    key: 'teal',
    fill: '#0D9488',
    halo: 'rgba(13, 148, 136, 0.08)',
    haloBorder: 'rgba(13, 148, 136, 0.22)',
    text: '#0F766E',
    glow: 'rgba(13, 148, 136, 0.25)',
  },
  {
    key: 'purple',
    fill: '#8B5CF6',
    halo: 'rgba(139, 92, 246, 0.08)',
    haloBorder: 'rgba(139, 92, 246, 0.22)',
    text: '#7C3AED',
    glow: 'rgba(139, 92, 246, 0.25)',
  },
  {
    key: 'emerald',
    fill: '#10B981',
    halo: 'rgba(16, 185, 129, 0.08)',
    haloBorder: 'rgba(16, 185, 129, 0.22)',
    text: '#059669',
    glow: 'rgba(16, 185, 129, 0.25)',
  },
  {
    key: 'amber',
    fill: '#F59E0B',
    halo: 'rgba(245, 158, 11, 0.08)',
    haloBorder: 'rgba(245, 158, 11, 0.22)',
    text: '#D97706',
    glow: 'rgba(245, 158, 11, 0.25)',
  },
  {
    key: 'rose',
    fill: '#F43F5E',
    halo: 'rgba(244, 63, 94, 0.08)',
    haloBorder: 'rgba(244, 63, 94, 0.22)',
    text: '#E11D48',
    glow: 'rgba(244, 63, 94, 0.25)',
  },
  {
    key: 'cyan',
    fill: '#06B6D4',
    halo: 'rgba(6, 182, 212, 0.08)',
    haloBorder: 'rgba(6, 182, 212, 0.22)',
    text: '#0891B2',
    glow: 'rgba(6, 182, 212, 0.25)',
  },
  {
    key: 'indigo',
    fill: '#6366F1',
    halo: 'rgba(99, 102, 241, 0.08)',
    haloBorder: 'rgba(99, 102, 241, 0.22)',
    text: '#4F46E5',
    glow: 'rgba(99, 102, 241, 0.25)',
  },
];

export const PUBLIC_PALETTE = {
  key: 'blue',
  fill: '#2563EB',
  halo: 'rgba(37, 99, 235, 0.08)',
  haloBorder: 'rgba(37, 99, 235, 0.22)',
  text: '#1D4ED8',
  glow: 'rgba(37, 99, 235, 0.25)',
};

/* ---------------- Helper Math & IPAM Calculations ---------------- */
function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

function ipToNum(ip) {
  const parts = String(ip || '').split('.').map(Number);
  if (parts.length !== 4) return 0;
  return (parts[0] << 24) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

function countSubnetCapacity(subnet) {
  if (subnet?.allocation_pools && subnet.allocation_pools.length > 0) {
    let count = 0;
    subnet.allocation_pools.forEach((pool) => {
      const s = ipToNum(pool.start);
      const e = ipToNum(pool.end);
      if (e >= s && s > 0) count += (e - s + 1);
    });
    if (count > 0) return count;
  }
  const prefix = Number(String(subnet?.cidr || '').split('/')[1]);
  if (!isNaN(prefix) && prefix >= 0 && prefix <= 32) {
    return Math.max(1, Math.pow(2, 32 - prefix) - 2);
  }
  return 254;
}

export default function TopologyGraphView({
  model,
  projectId: propProjectId,
  selectedItem,
  onSelectItem,
  onAction,
  onOpenSdnModal,
  searchQuery = '',
  focusRouterId = 'ALL',
  showInstances = true,
  hideShutoff = false,
  onlyFip = false,
  showLbs = true,
  floatingIps = [],
  securityGroups = [],
  ports = [],
  subnets = [],
  networks = [],
  isDark = false,
  containerRef,
}) {
  const navigate = useNavigate();
  const svgRef = useRef(null);
  const graphViewportRef = useRef(null);

  // Pan & Zoom state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hoveredNodeId, setHoveredNodeId] = useState(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState(null);

  // Context Menu State for 1-Click Ops
  const [contextMenu, setContextMenu] = useState(null);
  const [probeModalNode, setProbeModalNode] = useState(null);

  // Drag-and-drop node positions (persisted per project in localStorage)
  const currentProjectId = propProjectId || model?.projectId || 'default';
  const posStorageKey = `skyline_topology_graph_positions_${currentProjectId}`;
  const [customPositions, setCustomPositions] = useState(() => {
    try {
      const saved = localStorage.getItem(posStorageKey);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const saveCustomPositions = useCallback(
    (newPositions) => {
      setCustomPositions(newPositions);
      try {
        localStorage.setItem(posStorageKey, JSON.stringify(newPositions));
      } catch {
        // ignore
      }
    },
    [posStorageKey]
  );

  const resetAllPositions = useCallback(() => {
    setCustomPositions({});
    try {
      localStorage.removeItem(posStorageKey);
    } catch {
      // ignore
    }
    message.success(t('Positions reset to default layout'));
  }, [posStorageKey]);

  // Drag tracking refs
  const dragRef = useRef({
    active: false,
    nodeId: null,
    startX: 0,
    startY: 0,
    initNodeX: 0,
    initNodeY: 0,
    hasMoved: false,
  });

  // Pan tracking refs
  const panRef = useRef({
    active: false,
    startX: 0,
    startY: 0,
    initPanX: 0,
    initPanY: 0,
    hasMoved: false,
  });

  /* ---------------- Build Graph Model & Layout with IPAM & FinOps ---------------- */
  const layout = useMemo(() => {
    const extNets = model?.extNetworks || [];
    const allRouters = (model?.allRouters || []).filter(
      (r) => focusRouterId === 'ALL' || r.id === focusRouterId
    );
    const vpcGroups = model?.allVpcGroups || [];
    let serverItems = showInstances ? model?.serverItems || [] : [];
    const loadbalancers = showLbs ? model?.loadbalancers || [] : [];

    // Scale Filters
    if (hideShutoff) {
      serverItems = serverItems.filter((vm) => vm.stateCategory !== 'shutoff');
    }
    if (onlyFip) {
      serverItems = serverItems.filter((vm) => (vm.floatingAddresses || []).length > 0);
    }

    // Filter by search query if any
    const q = String(searchQuery || '').trim().toLowerCase();
    const isMatched = (text) => !q || (text && String(text).toLowerCase().includes(q));

    // Calculate canvas width based on number of networks
    const tenantNetCount = Math.max(1, vpcGroups.length);
    const colSpacing = 360;
    const canvasWidth = Math.max(1240, tenantNetCount * colSpacing + 320);
    const canvasHeight = 880;
    const cx = canvasWidth / 2;

    const nodes = [];
    const edges = [];
    const nodeMap = {};
    const placedVmIds = new Set();

    // 1. External Networks (Top Center)
    const extNetY = 140;
    const extCount = Math.max(1, extNets.length);
    extNets.forEach((en, idx) => {
      const x = extCount === 1 ? cx : cx - ((extCount - 1) * 280) / 2 + idx * 280;
      const y = extNetY;
      const nodeId = `wan-${en.id}`;
      const custom = customPositions[nodeId];
      const posX = custom ? custom.x : x;
      const posY = custom ? custom.y : y;

      const nodeObj = {
        id: nodeId,
        rawId: en.id,
        kind: 'wan',
        label: en.name || 'public',
        subLabel: en['router:external'] ? t('External WAN') : '',
        x: posX,
        y: posY,
        radius: 26,
        haloRadius: 95,
        palette: PUBLIC_PALETTE,
        matched: isMatched(en.name) || isMatched(en.id),
        raw: en,
      };
      nodes.push(nodeObj);
      nodeMap[nodeId] = nodeObj;
    });

    // 1B. FinOps: Unassigned Floating IPs Pool
    const unassignedFips = (floatingIps || []).filter((f) => !f.port_id);
    if (unassignedFips.length > 0) {
      const primaryWan = nodes.find((n) => n.kind === 'wan');
      const fipPoolX = primaryWan ? primaryWan.x + 145 : cx + 180;
      const fipPoolY = primaryWan ? primaryWan.y - 10 : extNetY;
      const fipNodeId = 'finops-unassigned-fips';
      const customFip = customPositions[fipNodeId];

      const fipNodeObj = {
        id: fipNodeId,
        rawId: 'unassigned-fips',
        kind: 'unassigned-fips',
        label: `${unassignedFips.length} ${t('Unassigned FIPs')}`,
        subLabel: t('FinOps Waste'),
        x: customFip ? customFip.x : fipPoolX,
        y: customFip ? customFip.y : fipPoolY,
        count: unassignedFips.length,
        fipList: unassignedFips,
        raw: unassignedFips,
      };
      nodes.push(fipNodeObj);
      nodeMap[fipNodeId] = fipNodeObj;

      if (primaryWan) {
        edges.push({
          id: 'edge-wan-unassigned-fips',
          kind: 'wan-fip-pool',
          sourceId: primaryWan.id,
          targetId: fipNodeId,
          source: primaryWan,
          target: fipNodeObj,
          stroke: '#F59E0B',
          strokeWidth: 1.5,
          dashed: true,
        });
      }
    }

    // 2. Routers (Middle Tier)
    const routerY = 285;
    const routerCount = Math.max(1, allRouters.length);
    allRouters.forEach((r, idx) => {
      const x = routerCount === 1 ? cx : cx - ((routerCount - 1) * 280) / 2 + idx * 280;
      const y = routerY;
      const nodeId = `router-${r.id}`;
      const custom = customPositions[nodeId];
      const posX = custom ? custom.x : x;
      const posY = custom ? custom.y : y;

      const nodeObj = {
        id: nodeId,
        rawId: r.id,
        kind: 'router',
        label: r.name || 'router',
        subLabel: r.status,
        x: posX,
        y: posY,
        size: 32, // diamond size
        status: r.status,
        isError: r.isError,
        matched: isMatched(r.name) || isMatched(r.id),
        raw: r,
      };
      nodes.push(nodeObj);
      nodeMap[nodeId] = nodeObj;

      // Edge from Router to External Gateway
      const extNetId = r.extNetId || (extNets[0] && extNets[0].id);
      const wanNode = nodeMap[`wan-${extNetId}`] || nodes.find((n) => n.kind === 'wan');
      if (wanNode) {
        edges.push({
          id: `edge-wan-${r.id}`,
          kind: 'wan-router',
          sourceId: wanNode.id,
          targetId: nodeId,
          source: wanNode,
          target: nodeObj,
          stroke: isDark ? '#64748B' : '#94A3B8',
          strokeWidth: 2.2,
          dashed: false,
        });
      }
    });

    // 3. Internal Networks (Bottom Tier) with IPAM Subnet Capacity
    const netY = 480;
    const vpcXStart = cx - ((tenantNetCount - 1) * colSpacing) / 2;

    vpcGroups.forEach((vpc, idx) => {
      const defaultX = vpcXStart + idx * colSpacing;
      const defaultY = netY;
      const nodeId = `vpc-${vpc.id}`;
      const custom = customPositions[nodeId];
      const posX = custom ? custom.x : defaultX;
      const posY = custom ? custom.y : defaultY;
      const palette = NETWORK_PALETTES[idx % NETWORK_PALETTES.length];

      // Find all subnets of this network
      const vpcSubnets = vpc.subnets || [];
      const vpcSubnetIds = new Set(vpcSubnets.map((s) => s.id));

      // Calculate IPAM stats across subnets in this network
      let vpcUsedIps = 0;
      let vpcTotalIps = 0;
      vpcSubnets.forEach((s) => {
        const cap = countSubnetCapacity(s);
        vpcTotalIps += cap;
        const used = ports.filter((p) => (p.fixed_ips || []).some((f) => f.subnet_id === s.id)).length;
        vpcUsedIps += used;
      });
      const ipPercent = vpcTotalIps > 0 ? Math.min(100, Math.round((vpcUsedIps / vpcTotalIps) * 100)) : 0;
      const ipStatus = ipPercent >= 85 ? 'critical' : ipPercent >= 70 ? 'warning' : 'normal';

      // Attached VMs
      const attachedVms = serverItems.filter((vm) =>
        vm.attachedSubnetIds.some((sid) => vpcSubnetIds.has(sid))
      );

      // Connected Routers
      const connectedRouters = allRouters.filter((r) =>
        r.connectedSubnetIds.some((sid) => vpcSubnetIds.has(sid))
      );

      // Calculate dynamic halo radius based on attached VMs
      const vmCount = attachedVms.length;
      const dynamicHalo = Math.max(105, Math.min(185, 100 + vmCount * 14));

      const nodeObj = {
        id: nodeId,
        rawId: vpc.id,
        kind: 'vpc',
        label: vpc.name || `network-${idx + 1}`,
        subLabel: vpcSubnets.map((s) => s.cidr).join(', ') || '',
        x: posX,
        y: posY,
        radius: 26,
        haloRadius: dynamicHalo,
        palette,
        attachedVms,
        connectedRouters,
        ipam: {
          used: vpcUsedIps,
          total: vpcTotalIps,
          percent: ipPercent,
          status: ipStatus,
        },
        matched: isMatched(vpc.name) || isMatched(vpc.id),
        raw: vpc,
      };
      nodes.push(nodeObj);
      nodeMap[nodeId] = nodeObj;

      // Edges: Router <-> Internal Network
      connectedRouters.forEach((r) => {
        const rNode = nodeMap[`router-${r.id}`];
        if (rNode) {
          edges.push({
            id: `edge-rtr-net-${r.id}-${vpc.id}`,
            kind: 'router-subnet',
            sourceId: rNode.id,
            targetId: nodeId,
            source: rNode,
            target: nodeObj,
            stroke: isDark ? '#64748B' : '#94A3B8',
            strokeWidth: 2.2,
            dashed: false,
          });
        }
      });

      // 4. Compute Instances (VMs) orbiting this network
      attachedVms.forEach((vm, vmIdx) => {
        const vmNodeId = `vm-${vm.id}`;

        // Multi-homed VM handling (already placed under another network)
        if (placedVmIds.has(vm.id)) {
          const existingVm = nodeMap[vmNodeId];
          if (existingVm) {
            edges.push({
              id: `edge-net-vm-cross-${vpc.id}-${vm.id}`,
              kind: 'subnet-vm',
              sourceId: nodeId,
              targetId: vmNodeId,
              source: nodeObj,
              target: existingVm,
              stroke: palette.fill,
              strokeWidth: 1.8,
              dashed: true, // Cross-network dashed cable
            });
          }
          return;
        }

        placedVmIds.add(vm.id);

        let defaultVmX = posX;
        let defaultVmY = posY + 115;

        // Radial fanning out below the network hub
        if (vmCount === 1) {
          defaultVmX = posX;
          defaultVmY = posY + 115;
        } else if (vmCount === 2) {
          const offsets = [-72, 72];
          defaultVmX = posX + offsets[vmIdx];
          defaultVmY = posY + 96;
        } else if (vmCount === 3) {
          const xOffsets = [-86, 0, 86];
          const yOffsets = [82, 116, 82];
          defaultVmX = posX + xOffsets[vmIdx];
          defaultVmY = posY + yOffsets[vmIdx];
        } else if (vmCount === 4) {
          const xOffsets = [-105, -35, 35, 105];
          const yOffsets = [78, 116, 116, 78];
          defaultVmX = posX + xOffsets[vmIdx];
          defaultVmY = posY + yOffsets[vmIdx];
        } else {
          const angleStep = Math.PI / (vmCount + 1);
          const angle = Math.PI * 0.15 + (vmIdx + 1) * (angleStep * 0.7);
          const r = Math.min(150, 95 + vmCount * 6);
          defaultVmX = posX + r * Math.cos(angle);
          defaultVmY = posY + r * Math.sin(angle);
        }

        const customVm = customPositions[vmNodeId];
        const vX = customVm ? customVm.x : defaultVmX;
        const vY = customVm ? customVm.y : defaultVmY;

        // Lookup Security Groups for this VM's ports
        const vmPorts = ports.filter((p) => p.device_id === vm.id);
        const vmSgIds = new Set();
        vmPorts.forEach((p) => (p.security_groups || []).forEach((sgId) => vmSgIds.add(sgId)));
        const vmSgNames = Array.from(vmSgIds)
          .map((id) => (securityGroups || []).find((g) => g.id === id)?.name || id.slice(0, 8))
          .join(', ');

        const vmObj = {
          id: vmNodeId,
          rawId: vm.id,
          kind: 'vm',
          label: vm.name || `instance-${vmIdx + 1}`,
          subLabel: vm.fixedAddresses?.[0] || '',
          x: vX,
          y: vY,
          width: 36,
          height: 32,
          status: vm.status,
          stateCategory: vm.stateCategory,
          floatingAddresses: vm.floatingAddresses || [],
          fixedAddresses: vm.fixedAddresses || [],
          securityGroupNames: vmSgNames,
          portSecurityEnabled: vmPorts.every((p) => p.port_security_enabled !== false),
          macAddresses: vmPorts.map((p) => p.mac_address).filter(Boolean),
          matched:
            isMatched(vm.name) ||
            isMatched(vm.id) ||
            (vm.floatingAddresses || []).some(isMatched) ||
            (vm.fixedAddresses || []).some(isMatched),
          raw: vm,
        };
        nodes.push(vmObj);
        nodeMap[vmNodeId] = vmObj;

        // Edge: Network -> VM (matching network palette color)
        edges.push({
          id: `edge-net-vm-${vpc.id}-${vm.id}`,
          kind: 'subnet-vm',
          sourceId: nodeId,
          targetId: vmNodeId,
          source: nodeObj,
          target: vmObj,
          stroke: palette.fill,
          strokeWidth: 2,
          dashed: false,
        });

        // 5. Floating IP Link: VM -> External WAN (Dashed Amber with Pill Badge)
        if (vm.floatingAddresses && vm.floatingAddresses.length > 0) {
          const primaryExt = nodes.find((n) => n.kind === 'wan');
          if (primaryExt) {
            const fip = vm.floatingAddresses[0];
            edges.push({
              id: `edge-fip-${vm.id}-${primaryExt.id}`,
              kind: 'fip',
              sourceId: vmNodeId,
              targetId: primaryExt.id,
              source: vmObj,
              target: primaryExt,
              stroke: '#D97706',
              strokeWidth: 1.8,
              dashed: true,
              fipText: `${fip} → ${vm.name}`,
              fipAddress: fip,
              vmName: vm.name,
            });
          }
        }
      });
    });

    // 5. Load Balancers (Octavia)
    loadbalancers.forEach((lb, lbIdx) => {
      const vipSubnetId = lb.vip_subnet_id;
      const parentVpc =
        vpcGroups.find((v) => (v.subnets || []).some((s) => s.id === vipSubnetId)) || vpcGroups[0];
      const parentNodeId = parentVpc ? `vpc-${parentVpc.id}` : null;
      const parentNode = parentNodeId ? nodeMap[parentNodeId] : null;

      const defaultX = parentNode ? parentNode.x + (lbIdx % 2 === 0 ? 115 : -115) : cx + 220;
      const defaultY = parentNode ? parentNode.y - 75 : routerY + 60;
      const nodeId = `lb-${lb.id}`;
      const custom = customPositions[nodeId];
      const posX = custom ? custom.x : defaultX;
      const posY = custom ? custom.y : defaultY;

      const isOnline = lb.operating_status === 'ONLINE';
      const isLbError = lb.operating_status === 'ERROR' || lb.provisioning_status === 'ERROR';

      const nodeObj = {
        id: nodeId,
        rawId: lb.id,
        kind: 'lb',
        label: lb.name || `lb-${lb.id.slice(0, 8)}`,
        subLabel: lb.vip_address ? `VIP: ${lb.vip_address}` : '',
        x: posX,
        y: posY,
        status: lb.operating_status || lb.provisioning_status,
        isOnline,
        isError: isLbError,
        raw: lb,
        matched: isMatched(lb.name) || isMatched(lb.id) || isMatched(lb.vip_address),
      };
      nodes.push(nodeObj);
      nodeMap[nodeId] = nodeObj;

      // Edge from Parent VPC to LB
      if (parentNode) {
        edges.push({
          id: `edge-net-lb-${parentVpc ? parentVpc.id : 'default'}-${lb.id}`,
          kind: 'net-lb',
          sourceId: parentNode.id,
          targetId: nodeId,
          source: parentNode,
          target: nodeObj,
          stroke: '#6366F1',
          strokeWidth: 2,
          dashed: false,
        });
      }
    });

    return {
      width: canvasWidth,
      height: canvasHeight,
      nodes,
      edges,
      nodeMap,
      unassignedFips,
    };
  }, [
    model,
    focusRouterId,
    showInstances,
    hideShutoff,
    onlyFip,
    showLbs,
    searchQuery,
    customPositions,
    floatingIps,
    securityGroups,
    ports,
    isDark,
  ]);

  /* ---------------- Interactive Packet Tracing Calculation ---------------- */
  const activeTracedPath = useMemo(() => {
    const activeTargetId = selectedItem?.id || hoveredNodeId;
    if (!activeTargetId) return null;

    const tracedNodes = new Set();
    const tracedEdges = new Set();

    // Check if target is a VM
    const vmNode = layout.nodes.find(
      (n) => n.kind === 'vm' && (n.rawId === activeTargetId || n.id === activeTargetId)
    );

    if (vmNode) {
      tracedNodes.add(vmNode.id);

      // Find all connected edges
      layout.edges.forEach((edge) => {
        if (edge.sourceId === vmNode.id || edge.targetId === vmNode.id) {
          tracedEdges.add(edge.id);
          const otherNodeId = edge.sourceId === vmNode.id ? edge.targetId : edge.sourceId;
          tracedNodes.add(otherNodeId);

          // If connected to a VPC, trace up to Router and WAN
          const vpcNode = layout.nodes.find((n) => n.id === otherNodeId && n.kind === 'vpc');
          if (vpcNode) {
            layout.edges.forEach((e2) => {
              if (e2.targetId === vpcNode.id && e2.kind === 'router-subnet') {
                tracedEdges.add(e2.id);
                tracedNodes.add(e2.sourceId);

                // From router to WAN
                layout.edges.forEach((e3) => {
                  if (e3.targetId === e2.sourceId && e3.kind === 'wan-router') {
                    tracedEdges.add(e3.id);
                    tracedNodes.add(e3.sourceId);
                  }
                });
              }
            });
          }
        }
      });
      return {
        tracedNodes,
        tracedEdges,
        targetNode: vmNode,
        vmNode,
      };
    }

    // Check if target is a Router
    const rNode = layout.nodes.find(
      (n) => n.kind === 'router' && (n.rawId === activeTargetId || n.id === activeTargetId)
    );
    if (rNode) {
      tracedNodes.add(rNode.id);
      layout.edges.forEach((edge) => {
        if (edge.sourceId === rNode.id || edge.targetId === rNode.id) {
          tracedEdges.add(edge.id);
          tracedNodes.add(edge.sourceId);
          tracedNodes.add(edge.targetId);
        }
      });
      return {
        tracedNodes,
        tracedEdges,
        targetNode: rNode,
        routerNode: rNode,
      };
    }

    return null;
  }, [selectedItem?.id, hoveredNodeId, layout]);

  /* ---------------- Interactive Wheel Zoom ---------------- */
  useEffect(() => {
    const el = graphViewportRef.current;
    if (!el) return undefined;

    const onWheel = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const zoomFactor = e.deltaY < 0 ? 1.08 : 0.92;
      setZoom((prev) => clamp(Number((prev * zoomFactor).toFixed(3)), 0.35, 2.5));
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  /* ---------------- Fit to View Center ---------------- */
  const handleFitView = useCallback(() => {
    if (!layout.nodes.length) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    layout.nodes.forEach((n) => {
      minX = Math.min(minX, n.x - (n.haloRadius || 50));
      maxX = Math.max(maxX, n.x + (n.haloRadius || 50));
      minY = Math.min(minY, n.y - (n.haloRadius || 50));
      maxY = Math.max(maxY, n.y + (n.haloRadius || 50));
    });

    const padding = 60;
    const boxW = Math.max(200, maxX - minX + padding * 2);
    const boxH = Math.max(200, maxY - minY + padding * 2);

    const vpW = graphViewportRef.current?.clientWidth || 1000;
    const vpH = graphViewportRef.current?.clientHeight || 650;

    const scale = clamp(Math.min(vpW / boxW, vpH / boxH), 0.5, 1.25);
    const targetCenterX = (minX + maxX) / 2;
    const targetCenterY = (minY + maxY) / 2;

    setZoom(scale);
    setPan({
      x: vpW / 2 - targetCenterX * scale,
      y: vpH / 2 - targetCenterY * scale,
    });
  }, [layout.nodes]);

  // Initial fit once per project, as soon as the layout has nodes
  const fittedProjectRef = useRef(null);
  useEffect(() => {
    if (fittedProjectRef.current === currentProjectId || !layout.nodes.length) return;
    fittedProjectRef.current = currentProjectId;
    handleFitView();
  }, [currentProjectId, handleFitView, layout.nodes.length]);

  /* ---------------- Pointer Handlers for Node Dragging ---------------- */
  const handleNodePointerDown = (e, node) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);

    dragRef.current = {
      active: true,
      nodeId: node.id,
      startX: e.clientX,
      startY: e.clientY,
      initNodeX: node.x,
      initNodeY: node.y,
      hasMoved: false,
    };
  };

  const handleNodePointerMove = (e) => {
    if (!dragRef.current.active) return;
    e.stopPropagation();
    const dx = (e.clientX - dragRef.current.startX) / zoom;
    const dy = (e.clientY - dragRef.current.startY) / zoom;

    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      dragRef.current.hasMoved = true;
    }

    const nextX = Math.round(dragRef.current.initNodeX + dx);
    const nextY = Math.round(dragRef.current.initNodeY + dy);

    setCustomPositions((prev) => ({
      ...prev,
      [dragRef.current.nodeId]: { x: nextX, y: nextY },
    }));
  };

  const handleNodePointerUp = (e, node) => {
    if (!dragRef.current.active) return;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (!dragRef.current.hasMoved) {
      // It was a click -> select element
      onSelectItem(node.kind, node.rawId, { raw: node.raw });
    } else {
      // Save dragged positions to storage
      saveCustomPositions({
        ...customPositions,
        [node.id]: {
          x: Math.round(dragRef.current.initNodeX + (e.clientX - dragRef.current.startX) / zoom),
          y: Math.round(dragRef.current.initNodeY + (e.clientY - dragRef.current.startY) / zoom),
        },
      });
    }

    dragRef.current.active = false;
  };

  // Double Click Node to Navigate directly to its detail page
  const handleNodeDoubleClick = (e, node) => {
    e.stopPropagation();
    if (node.kind === 'vm') {
      navigate(`/compute/instance/detail/${node.rawId}`);
    } else if (node.kind === 'router') {
      navigate(`/network/router/detail/${node.rawId}`);
    } else if (node.kind === 'vpc') {
      navigate(`/network/networks/detail/${node.rawId}`);
    } else if (node.kind === 'lb') {
      navigate(`/network/loadbalancers/detail/${node.rawId}`);
    }
  };

  // Right-Click Context Menu for 1-Click Ops
  const handleNodeContextMenu = (e, node) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      node,
    });
  };

  const getContextMenuItems = (node) => {
    if (!node) return [];

    if (node.kind === 'vm') {
      return [
        {
          key: 'probe',
          icon: <ThunderboltOutlined style={{ color: '#0068FF' }} />,
          label: t('Test Packet Path & Bandwidth Probe'),
          onClick: () => setProbeModalNode(node),
        },
        { type: 'divider' },
        {
          key: 'vnc',
          icon: <DesktopOutlined />,
          label: t('Open Web Console (noVNC)'),
          onClick: async () => {
            try {
              message.loading(t('Retrieving VNC Console URL...'), 1);
              const res = await novaApi.getVncConsole(node.rawId);
              const url = res?.console?.url;
              if (url) {
                window.open(url, '_blank');
              } else {
                message.error(t('Unable to retrieve console URL'));
              }
            } catch (err) {
              message.error(err?.message || t('Failed to open console'));
            }
          },
        },
        {
          key: 'nic',
          icon: <ApiOutlined />,
          label: t('Attach SDN NIC'),
          onClick: () => onOpenSdnModal?.({ linkKind: 'vm-subnet', vmId: node.rawId }),
        },
        {
          key: 'reboot',
          icon: <ReloadOutlined />,
          label: t('Reboot Instance (Soft)'),
          onClick: () => {
            Modal.confirm({
              title: t('Reboot Instance'),
              content: t('Are you sure you want to soft reboot {name}?', { name: node.label }),
              okText: t('Reboot'),
              okType: 'danger',
              onOk: async () => {
                try {
                  await novaApi.rebootServer(node.rawId, 'SOFT');
                  message.success(t('Reboot signal sent successfully'));
                } catch (e) {
                  message.error(e?.message || t('Failed to reboot'));
                }
              },
            });
          },
        },
        { type: 'divider' },
        {
          key: 'detail',
          icon: <LinkOutlined />,
          label: t('Open Instance Detail'),
          onClick: () => navigate(`/compute/instance/detail/${node.rawId}`),
        },
      ];
    }

    if (node.kind === 'router') {
      return [
        {
          key: 'connect-sub',
          icon: <ApiOutlined />,
          label: t('Add Interface (Connect Subnet)'),
          onClick: () => onAction?.(connectSubnetAction({ isAdmin: false }), node.raw),
        },
        {
          key: 'set-gw',
          icon: <GlobalOutlined />,
          label: t('Set External Gateway'),
          onClick: () => onAction?.(setGatewayAction({ isAdmin: false }), node.raw),
        },
        { type: 'divider' },
        {
          key: 'detail',
          icon: <LinkOutlined />,
          label: t('Open Router Detail'),
          onClick: () => navigate(`/network/router/detail/${node.rawId}`),
        },
      ];
    }

    if (node.kind === 'vpc') {
      return [
        {
          key: 'create-sub',
          icon: <PlusOutlined />,
          label: t('Add Subnet'),
          onClick: () => onAction?.(createSubnetAction({ isAdmin: false }), node.raw),
        },
        { type: 'divider' },
        {
          key: 'detail',
          icon: <LinkOutlined />,
          label: t('Open Network Detail'),
          onClick: () => navigate(`/network/networks/detail/${node.rawId}`),
        },
      ];
    }

    if (node.kind === 'lb') {
      return [
        {
          key: 'detail',
          icon: <LinkOutlined />,
          label: t('Open Load Balancer Detail'),
          onClick: () => navigate(`/network/loadbalancers/detail/${node.rawId}`),
        },
      ];
    }

    return [];
  };

  /* ---------------- Canvas Pan Handlers ---------------- */
  const handleCanvasPointerDown = (e) => {
    if (e.button !== 0) return;
    panRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      initPanX: pan.x,
      initPanY: pan.y,
      hasMoved: false,
    };
  };

  const handleCanvasPointerMove = (e) => {
    if (!panRef.current.active) return;
    const dx = e.clientX - panRef.current.startX;
    const dy = e.clientY - panRef.current.startY;

    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
      panRef.current.hasMoved = true;
    }

    setPan({
      x: panRef.current.initPanX + dx,
      y: panRef.current.initPanY + dy,
    });
  };

  const handleCanvasPointerUp = () => {
    panRef.current.active = false;
  };

  /* ---------------- Export SVG & PNG ---------------- */
  const exportSvg = () => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const serializer = new XMLSerializer();
    let source = serializer.serializeToString(svgEl);
    if (!source.match(/^<svg[^>]+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)) {
      source = source.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `network-topology-${Date.now()}.svg`;
    link.click();
    URL.revokeObjectURL(url);
    message.success(t('Exported SVG successfully'));
  };

  const exportPng = () => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const serializer = new XMLSerializer();
    let source = serializer.serializeToString(svgEl);
    if (!source.match(/^<svg[^>]+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)) {
      source = source.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    const svgBlob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const scale = 2; // high resolution retina
      canvas.width = (svgEl.clientWidth || layout.width) * scale;
      canvas.height = (svgEl.clientHeight || layout.height) * scale;
      const ctx = canvas.getContext('2d');
      ctx.scale(scale, scale);
      ctx.fillStyle = isDark ? '#0B1120' : '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, svgEl.clientWidth || layout.width, svgEl.clientHeight || layout.height);
      URL.revokeObjectURL(url);
      const pngUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = pngUrl;
      link.download = `network-topology-${Date.now()}.png`;
      link.click();
      message.success(t('Exported PNG successfully'));
    };
    img.src = url;
  };

  // Fullscreen toggle
  const toggleFullscreen = () => {
    const target = containerRef?.current || graphViewportRef.current;
    if (!target) return;
    if (!document.fullscreenElement) {
      target.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const hasCustomOffsets = Object.keys(customPositions).length > 0;

  return (
    <div
      ref={graphViewportRef}
      onPointerDown={handleCanvasPointerDown}
      onPointerMove={handleCanvasPointerMove}
      onPointerUp={handleCanvasPointerUp}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        minHeight: 700,
        background: isDark ? '#0B1120' : '#FFFFFF',
        overflow: 'hidden',
        cursor: panRef.current.active ? 'grabbing' : 'default',
        userSelect: 'none',
      }}
    >
      {/* ================= SVG CANVAS LAYER ================= */}
      <svg
        ref={svgRef}
        width="100%"
        height="100%"
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
          overflow: 'visible',
        }}
      >
        <defs>
          <style>{`
            @keyframes traceFlow {
              from { stroke-dashoffset: 20; }
              to { stroke-dashoffset: 0; }
            }
            .traced-packet-cable {
              stroke-dasharray: 6 3 !important;
              animation: traceFlow 0.8s linear infinite !important;
            }
          `}</style>

          {/* Subtle drop shadow filter for floating elements */}
          <filter id="rassvet-pill-shadow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="2" stdDeviation="3" floodOpacity="0.08" />
          </filter>
          <filter id="rassvet-node-shadow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="2" stdDeviation="4" floodOpacity="0.1" />
          </filter>

          {/* Router Diamond Gradient */}
          <linearGradient id="rassvet-router-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={isDark ? '#334155' : '#1E293B'} />
            <stop offset="100%" stopColor={isDark ? '#0F172A' : '#0F172A'} />
          </linearGradient>
        </defs>

        {/* Global Transform: Pan & Zoom */}
        <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
          {/* ---------------- LAYER 1: NETWORK HALO ZONES (CIRCLES) ---------------- */}
          {layout.nodes
            .filter((n) => n.kind === 'wan' || n.kind === 'vpc')
            .map((net) => {
              const r = net.haloRadius || 110;
              return (
                <g key={`halo-${net.id}`} style={{ pointerEvents: 'none' }}>
                  <circle
                    cx={net.x}
                    cy={net.y}
                    r={r}
                    fill={net.palette.halo}
                    stroke={net.palette.haloBorder}
                    strokeWidth={1}
                  />
                </g>
              );
            })}

          {/* ---------------- LAYER 2: CONNECTION EDGES ---------------- */}
          {layout.edges.map((edge) => {
            const isFip = edge.kind === 'fip';
            const x1 = edge.source.x;
            const y1 = edge.source.y;
            const x2 = edge.target.x;
            const y2 = edge.target.y;

            const isHovered = hoveredEdgeId === edge.id;
            const isTraced = activeTracedPath?.tracedEdges.has(edge.id);
            const isDimmed = activeTracedPath && !isTraced;

            // Floating IP Pill coordinates (approx 45% along line, offset perpendicular)
            let fipBadgeX = 0;
            let fipBadgeY = 0;
            if (isFip) {
              const mx = x1 + (x2 - x1) * 0.45;
              const my = y1 + (y2 - y1) * 0.45;
              fipBadgeX = mx - 75;
              fipBadgeY = my - 12;
            }

            return (
              <g
                key={edge.id}
                onMouseEnter={() => setHoveredEdgeId(edge.id)}
                onMouseLeave={() => setHoveredEdgeId(null)}
                style={{ cursor: 'pointer' }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectItem(edge.kind, edge.id, { edge });
                }}
              >
                {/* Invisible wide stroke for easier clicking */}
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="transparent"
                  strokeWidth={16}
                />

                {/* Main Visible Line */}
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  className={isTraced ? 'traced-packet-cable' : undefined}
                  stroke={isTraced ? '#0068FF' : isHovered ? '#0068FF' : edge.stroke}
                  strokeWidth={
                    isTraced ? 3.4 : isHovered ? edge.strokeWidth + 1.2 : edge.strokeWidth
                  }
                  strokeDasharray={isTraced ? '6,3' : edge.dashed ? '5,4' : undefined}
                  strokeLinecap="round"
                  opacity={isDimmed ? 0.15 : 1}
                />

                {/* Live Throughput & Animated Traveling Packet Pulse on Traced Cable */}
                {isTraced && edge.kind === 'subnet-vm' && (
                  <g>
                    {/* Animated Traveling Packet Pulse along cable */}
                    <circle r={5} fill="#60A5FA" opacity={0.95}>
                      <animateMotion
                        path={`M ${x1} ${y1} L ${x2} ${y2}`}
                        dur="1.3s"
                        repeatCount="indefinite"
                      />
                    </circle>
                    <circle r={9} fill="none" stroke="#0068FF" strokeWidth={1.8} opacity={0.65}>
                      <animateMotion
                        path={`M ${x1} ${y1} L ${x2} ${y2}`}
                        dur="1.3s"
                        repeatCount="indefinite"
                      />
                    </circle>

                    {/* Probe badge: opens the Packet Probe modal */}
                    <g
                      transform={`translate(${(x1 + x2) / 2 - 50}, ${(y1 + y2) / 2 - 12})`}
                      style={{ pointerEvents: 'auto', cursor: 'pointer' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setProbeModalNode(activeTracedPath?.targetNode || activeTracedPath?.vmNode);
                      }}
                    >
                      <rect
                        width={100}
                        height={23}
                        rx={11.5}
                        fill="#0068FF"
                        stroke="#60A5FA"
                        strokeWidth={1.4}
                        filter="drop-shadow(0 2px 8px rgba(0, 104, 255, 0.5))"
                      />
                      <text
                        x={50}
                        y={15.5}
                        textAnchor="middle"
                        fill="#FFFFFF"
                        fontSize={11}
                        fontWeight={700}
                        fontFamily="'JetBrains Mono', monospace"
                      >
                        ⚡ {t('Probe')}
                      </text>
                    </g>
                  </g>
                )}

                {/* Floating IP Badge Pill */}
                {isFip && edge.fipText && (
                  <g
                    transform={`translate(${fipBadgeX}, ${fipBadgeY})`}
                    style={{ pointerEvents: 'auto', cursor: 'pointer' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectItem('fip', edge.id, { edge });
                    }}
                  >
                    <rect
                      x={0}
                      y={0}
                      width={Math.max(130, edge.fipText.length * 7.5 + 18)}
                      height={24}
                      rx={6}
                      fill={isDark ? '#78350F' : '#FEF3C7'}
                      stroke={isDark ? '#F59E0B' : '#FDE68A'}
                      strokeWidth={1}
                      filter="url(#rassvet-pill-shadow)"
                      opacity={isDimmed ? 0.25 : 1}
                    />
                    <text
                      x={Math.max(130, edge.fipText.length * 7.5 + 18) / 2}
                      y={16}
                      textAnchor="middle"
                      fill={isDark ? '#FEF3C7' : '#92400E'}
                      fontSize={11.5}
                      fontWeight={700}
                      fontFamily="'JetBrains Mono', monospace"
                      opacity={isDimmed ? 0.25 : 1}
                    >
                      {edge.fipText}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* ---------------- LAYER 3: NODES ---------------- */}
          {layout.nodes.map((node) => {
            const isSelected = selectedItem?.id === node.rawId;
            const isTraced = activeTracedPath?.tracedNodes.has(node.id);
            const isDimmed = activeTracedPath && !isTraced && !isSelected;

            return (
              <g
                key={node.id}
                transform={`translate(${node.x}, ${node.y})`}
                onPointerDown={(e) => handleNodePointerDown(e, node)}
                onPointerMove={handleNodePointerMove}
                onPointerUp={(e) => handleNodePointerUp(e, node)}
                onDoubleClick={(e) => handleNodeDoubleClick(e, node)}
                onContextMenu={(e) => handleNodeContextMenu(e, node)}
                onMouseEnter={() => setHoveredNodeId(node.id)}
                onMouseLeave={() => setHoveredNodeId(null)}
                style={{
                  cursor: dragRef.current.active ? 'grabbing' : 'grab',
                  opacity: isDimmed ? 0.22 : 1,
                  transition: dragRef.current.active ? 'none' : 'opacity 0.15s ease',
                }}
              >
                {/* ================= 3A. EXTERNAL WAN & INTERNAL NETWORK NODES ================= */}
                {(node.kind === 'wan' || node.kind === 'vpc') && (
                  <g>
                    {/* Traced or Selected Active Glowing Ring */}
                    {(isSelected || isTraced) && (
                      <circle
                        cx={0}
                        cy={0}
                        r={node.radius + 6}
                        fill="none"
                        stroke="#0068FF"
                        strokeWidth={2.8}
                        strokeDasharray="4,3"
                      />
                    )}

                    {/* Central Solid Circle */}
                    <circle
                      cx={0}
                      cy={0}
                      r={node.radius}
                      fill={node.palette.fill}
                      filter="url(#rassvet-node-shadow)"
                    />

                    {/* Inner Network Icon / Dot */}
                    <circle cx={0} cy={0} r={4.5} fill="#FFFFFF" opacity={0.9} />

                    {/* Node Label underneath */}
                    <text
                      x={0}
                      y={node.radius + 18}
                      textAnchor="middle"
                      fill={isDark ? '#F1F5F9' : '#0F172A'}
                      fontSize={13.5}
                      fontWeight={600}
                      fontFamily="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
                    >
                      {node.label}
                    </text>

                    {/* Sub-label (CIDR) */}
                    {node.subLabel && (
                      <text
                        x={0}
                        y={node.radius + 32}
                        textAnchor="middle"
                        fill={isDark ? '#94A3B8' : '#64748B'}
                        fontSize={11}
                        fontWeight={500}
                        fontFamily="'JetBrains Mono', monospace"
                      >
                        {node.subLabel}
                      </text>
                    )}

                    {/* 📊 IPAM Meter: Subnet IP Capacity Bar (Under VPC Network) */}
                    {node.ipam && node.ipam.total > 0 && (
                      <g transform={`translate(-38, ${node.radius + 38})`}>
                        {/* Background Bar */}
                        <rect
                          x={0}
                          y={0}
                          width={76}
                          height={4}
                          rx={2}
                          fill={isDark ? '#334155' : '#E2E8F0'}
                        />
                        {/* Filled Usage Bar */}
                        <rect
                          x={0}
                          y={0}
                          width={Math.max(4, 76 * (node.ipam.percent / 100))}
                          height={4}
                          rx={2}
                          fill={
                            node.ipam.status === 'critical'
                              ? '#EF4444'
                              : node.ipam.status === 'warning'
                              ? '#F59E0B'
                              : '#10B981'
                          }
                        />
                        {/* Usage Counter Pill */}
                        <text
                          x={38}
                          y={13}
                          textAnchor="middle"
                          fill={
                            node.ipam.status === 'critical'
                              ? '#EF4444'
                              : isDark
                              ? '#94A3B8'
                              : '#64748B'
                          }
                          fontSize={9.5}
                          fontWeight={600}
                          fontFamily="'JetBrains Mono', monospace"
                        >
                          {node.ipam.used}/{node.ipam.total} ({node.ipam.percent}%)
                        </text>
                      </g>
                    )}
                  </g>
                )}

                {/* ================= 3B. VIRTUAL ROUTER (DIAMOND) ================= */}
                {node.kind === 'router' && (
                  <g>
                    {/* Traced or Selected Active Glowing Ring */}
                    {(isSelected || isTraced) && (
                      <polygon
                        points="0,-24 24,0 0,24 -24,0"
                        fill="none"
                        stroke="#0068FF"
                        strokeWidth={2.8}
                        strokeDasharray="4,3"
                      />
                    )}

                    {/* Solid Dark Diamond */}
                    <polygon
                      points="0,-18 18,0 0,18 -18,0"
                      fill={node.isError ? '#EF4444' : 'url(#rassvet-router-grad)'}
                      stroke={isDark ? '#475569' : '#334155'}
                      strokeWidth={1.5}
                      filter="url(#rassvet-node-shadow)"
                    />

                    {/* Diamond Inner Accent */}
                    <circle
                      cx={0}
                      cy={0}
                      r={3.2}
                      fill={node.isError ? '#FFFFFF' : '#38BDF8'}
                    />

                    {/* Router Label placed to the right (Rassvet exact) */}
                    <text
                      x={26}
                      y={5}
                      textAnchor="start"
                      fill={isDark ? '#F8FAFC' : '#0F172A'}
                      fontSize={13.5}
                      fontWeight={700}
                      fontFamily="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
                    >
                      {node.label}
                    </text>
                  </g>
                )}

                {/* ================= 3C. COMPUTE INSTANCE (ROUNDED RECT CARD) ================= */}
                {node.kind === 'vm' && (
                  <g>
                    {/* Traced or Selected Active Glowing Ring */}
                    {(isSelected || isTraced) && (
                      <rect
                        x={-node.width / 2 - 4}
                        y={-node.height / 2 - 4}
                        width={node.width + 8}
                        height={node.height + 8}
                        rx={10}
                        fill="none"
                        stroke="#0068FF"
                        strokeWidth={2.8}
                        strokeDasharray="4,3"
                      />
                    )}

                    {/* VM Card Base */}
                    <rect
                      x={-node.width / 2}
                      y={-node.height / 2}
                      width={node.width}
                      height={node.height}
                      rx={7}
                      fill={isDark ? '#1E293B' : '#FFFFFF'}
                      stroke={
                        node.stateCategory === 'error'
                          ? '#EF4444'
                          : isDark
                          ? '#475569'
                          : '#64748B'
                      }
                      strokeWidth={1.8}
                      filter="url(#rassvet-node-shadow)"
                    />

                    {/* Monitor / Server Screen Icon inside */}
                    <rect
                      x={-9}
                      y={-9}
                      width={18}
                      height={12}
                      rx={2}
                      fill="none"
                      stroke={isDark ? '#94A3B8' : '#475569'}
                      strokeWidth={1.5}
                    />
                    {/* Screen Stand */}
                    <line
                      x1={0}
                      y1={3}
                      x2={0}
                      y2={6}
                      stroke={isDark ? '#94A3B8' : '#475569'}
                      strokeWidth={1.5}
                    />
                    <line
                      x1={-4}
                      y1={6}
                      x2={4}
                      y2={6}
                      stroke={isDark ? '#94A3B8' : '#475569'}
                      strokeWidth={1.5}
                      strokeLinecap="round"
                    />

                    {/* Status Pip (Active = Green, Shutoff = Slate, Error = Red) */}
                    <circle
                      cx={node.width / 2 - 4}
                      cy={-node.height / 2 + 4}
                      r={3.2}
                      fill={
                        node.stateCategory === 'error'
                          ? '#EF4444'
                          : node.stateCategory === 'shutoff'
                          ? '#64748B'
                          : '#10B981'
                      }
                    />

                    {/* VM Name Label underneath */}
                    <text
                      x={0}
                      y={node.height / 2 + 15}
                      textAnchor="middle"
                      fill={isDark ? '#E2E8F0' : '#334155'}
                      fontSize={12}
                      fontWeight={600}
                      fontFamily="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
                    >
                      {node.label}
                    </text>
                  </g>
                )}

                {/* ================= 3D. LOAD BALANCER (OCTAVIA HEXAGON) ================= */}
                {node.kind === 'lb' && (
                  <g>
                    {/* Selected Glow */}
                    {(isSelected || isTraced) && (
                      <polygon
                        points="0,-24 21,-12 21,12 0,24 -21,12 -21,-12"
                        fill="none"
                        stroke="#0068FF"
                        strokeWidth={2.8}
                        strokeDasharray="4,3"
                      />
                    )}

                    {/* Solid Hexagon Badge */}
                    <polygon
                      points="0,-18 16,-9 16,9 0,18 -16,9 -16,-9"
                      fill={node.isError ? '#EF4444' : isDark ? '#312E81' : '#4F46E5'}
                      stroke={isDark ? '#6366F1' : '#4338CA'}
                      strokeWidth={1.5}
                      filter="url(#rassvet-node-shadow)"
                    />
                    <text
                      x={0}
                      y={4.5}
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontSize={9.5}
                      fontWeight={800}
                      fontFamily="-apple-system, BlinkMacSystemFont, sans-serif"
                    >
                      LB
                    </text>

                    {/* Status Pip */}
                    <circle
                      cx={12}
                      cy={-10}
                      r={3.2}
                      fill={node.isError ? '#EF4444' : node.isOnline ? '#10B981' : '#94A3B8'}
                    />

                    {/* LB Label underneath */}
                    <text
                      x={0}
                      y={30}
                      textAnchor="middle"
                      fill={isDark ? '#F1F5F9' : '#0F172A'}
                      fontSize={12.5}
                      fontWeight={600}
                      fontFamily="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
                    >
                      {node.label}
                    </text>

                    {node.subLabel && (
                      <text
                        x={0}
                        y={43}
                        textAnchor="middle"
                        fill={isDark ? '#94A3B8' : '#64748B'}
                        fontSize={10.5}
                        fontWeight={500}
                        fontFamily="'JetBrains Mono', monospace"
                      >
                        {node.subLabel}
                      </text>
                    )}
                  </g>
                )}

                {/* ================= 3E. FINOPS: UNASSIGNED FIPs POOL CARD ================= */}
                {node.kind === 'unassigned-fips' && (
                  <g>
                    <rect
                      x={-60}
                      y={-18}
                      width={120}
                      height={36}
                      rx={8}
                      fill={isDark ? '#78350F' : '#FFFBEB'}
                      stroke="#F59E0B"
                      strokeWidth={1.5}
                      strokeDasharray="4,3"
                      filter="url(#rassvet-node-shadow)"
                    />
                    <text
                      x={0}
                      y={-1}
                      textAnchor="middle"
                      fill={isDark ? '#FEF3C7' : '#B45309'}
                      fontSize={11.5}
                      fontWeight={700}
                      fontFamily="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
                    >
                      📦 {node.label}
                    </text>
                    <text
                      x={0}
                      y={12}
                      textAnchor="middle"
                      fill={isDark ? '#FDE68A' : '#D97706'}
                      fontSize={9.5}
                      fontWeight={600}
                    >
                      {t('Quota Leakage')}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </g>
      </svg>

      {/* ================= FLOATING TOP-RIGHT CONTROL STACK ================= */}
      <div
        style={{
          position: 'absolute',
          top: 20,
          right: 20,
          display: 'flex',
          flexDirection: 'column',
          background: isDark ? '#1E293B' : '#FFFFFF',
          borderRadius: 8,
          border: `1px solid ${isDark ? '#334155' : '#E2E8F0'}`,
          boxShadow: '0 4px 16px rgba(0, 0, 0, 0.08)',
          overflow: 'hidden',
          zIndex: 20,
        }}
      >
        {/* Zoom In */}
        <Tooltip title={t('Zoom In')} placement="left">
          <button
            onClick={() => setZoom((z) => clamp(Number((z + 0.12).toFixed(2)), 0.35, 2.5))}
            style={actionButtonStyle(isDark)}
          >
            <PlusOutlined style={{ fontSize: 13 }} />
          </button>
        </Tooltip>

        <div style={{ height: 1, background: isDark ? '#334155' : '#E2E8F0' }} />

        {/* Zoom Out */}
        <Tooltip title={t('Zoom Out')} placement="left">
          <button
            onClick={() => setZoom((z) => clamp(Number((z - 0.12).toFixed(2)), 0.35, 2.5))}
            style={actionButtonStyle(isDark)}
          >
            <MinusOutlined style={{ fontSize: 13 }} />
          </button>
        </Tooltip>

        <div style={{ height: 1, background: isDark ? '#334155' : '#E2E8F0' }} />

        {/* Center / Fit View */}
        <Tooltip title={t('Center & Fit View')} placement="left">
          <button onClick={handleFitView} style={actionButtonStyle(isDark)}>
            <CompassOutlined style={{ fontSize: 14 }} />
          </button>
        </Tooltip>

        <div style={{ height: 1, background: isDark ? '#334155' : '#E2E8F0' }} />

        {/* Fullscreen Toggle */}
        <Tooltip title={isFullscreen ? t('Exit Fullscreen') : t('Fullscreen')} placement="left">
          <button onClick={toggleFullscreen} style={actionButtonStyle(isDark)}>
            {isFullscreen ? (
              <FullscreenExitOutlined style={{ fontSize: 14 }} />
            ) : (
              <FullscreenOutlined style={{ fontSize: 14 }} />
            )}
          </button>
        </Tooltip>

        <div style={{ height: 1, background: isDark ? '#334155' : '#E2E8F0' }} />

        {/* Export Dropdown */}
        <Dropdown
          placement="bottomRight"
          menu={{
            items: [
              {
                key: 'svg',
                icon: <DownloadOutlined />,
                label: t('Export as SVG'),
                onClick: exportSvg,
              },
              {
                key: 'png',
                icon: <CameraOutlined />,
                label: t('Export as PNG (High-Res)'),
                onClick: exportPng,
              },
              ...(hasCustomOffsets
                ? [
                    { type: 'divider' },
                    {
                      key: 'reset',
                      icon: <ReloadOutlined />,
                      label: t('Reset Node Positions'),
                      onClick: resetAllPositions,
                    },
                  ]
                : []),
            ],
          }}
          trigger={['click']}
        >
          <Tooltip title={t('Export Diagram')} placement="left">
            <button style={actionButtonStyle(isDark)}>
              <DownloadOutlined style={{ fontSize: 14 }} />
            </button>
          </Tooltip>
        </Dropdown>
      </div>

      {/* ================= CONTEXT MENU FOR 1-CLICK OPS ================= */}
      {contextMenu && (
        <div
          style={{
            position: 'fixed',
            left: contextMenu.x,
            top: contextMenu.y,
            zIndex: 1000,
          }}
        >
          <Dropdown
            open
            onOpenChange={(open) => {
              if (!open) setContextMenu(null);
            }}
            menu={{
              items: getContextMenuItems(contextMenu.node),
              onClick: () => setContextMenu(null),
            }}
          >
            <div style={{ width: 1, height: 1 }} />
          </Dropdown>
        </div>
      )}

      {/* ================= FLOATING FOOTER STATUS BAR ================= */}
      <div
        style={{
          position: 'absolute',
          bottom: 16,
          left: 20,
          background: isDark ? 'rgba(30, 41, 59, 0.88)' : 'rgba(255, 255, 255, 0.92)',
          backdropFilter: 'blur(8px)',
          border: `1px solid ${isDark ? '#334155' : '#E2E8F0'}`,
          borderRadius: 20,
          padding: '5px 14px',
          fontSize: 12,
          fontWeight: 600,
          color: isDark ? '#94A3B8' : '#64748B',
          boxShadow: '0 2px 10px rgba(0,0,0,0.06)',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <span>{Math.round(zoom * 100)}%</span>
        <span>·</span>
        <span style={{ color: activeTracedPath ? '#0068FF' : undefined }}>
          {activeTracedPath
            ? t('Active Packet Path Traced')
            : t('Right-click node for 1-Click Ops · Double-click to inspect · Click VM to trace path')}
        </span>
        {activeTracedPath && (
          <button
            type="button"
            onClick={() =>
              setProbeModalNode(activeTracedPath.targetNode || activeTracedPath.vmNode)
            }
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              background: '#0068FF',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: 12,
              padding: '2px 10px',
              fontSize: 11,
              fontWeight: 700,
              cursor: 'pointer',
              marginLeft: 4,
            }}
          >
            <ThunderboltOutlined />
            <span>{t('Test Packet & Bandwidth Probe')}</span>
          </button>
        )}
      </div>

      {/* ================= PACKET PROBE & BANDWIDTH DIAGNOSTIC MODAL ================= */}
      <PacketProbeModal
        open={!!probeModalNode}
        onClose={() => setProbeModalNode(null)}
        targetNode={probeModalNode}
        tracedData={activeTracedPath}
        ports={ports}
        securityGroups={securityGroups}
        networks={networks}
        isDark={isDark}
      />
    </div>
  );
}

function actionButtonStyle(isDark) {
  return {
    width: 36,
    height: 36,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    border: 'none',
    background: 'transparent',
    color: isDark ? '#E2E8F0' : '#475569',
    cursor: 'pointer',
    transition: 'background 0.15s ease',
  };
}
