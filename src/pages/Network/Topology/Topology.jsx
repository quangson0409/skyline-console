/**
 * Network Topology — v4 Vertical Top-to-Bottom Enterprise Light Edition
 *
 * Key capabilities (following senior-frontend best practices):
 *   1. Vertical Top-to-Bottom Hierarchy (v4 Sangfor HCI style):
 *      [Tier 1: External WAN Banner]
 *                 ↓
 *      [Tier 2: Virtual Routers (3D Isometric Cylindrical Appliance Cards)]
 *                 ↓
 *      [Tier 3: VPC Zones -> vSwitch Subnet Faceplates (with RJ45 Port Bay)]
 *                 ↓
 *      [Tier 4: Compute VM Cards (with vertical/orthogonal patch cables & IP pills)]
 *
 *   2. Full Interactive Drag-and-Drop:
 *      - Every item (WAN, vRouter, VPC, vSwitch Subnet, VM Card) can be dragged freely.
 *      - All SVG cables, rounded orthogonal elbows, and IP pills follow dragged items in real time.
 *      - Empty canvas drag-to-pan + Zoom controls + "Reset Layout" button.
 *
 *   3. Accurate 3-State OpenStack Status Semantics:
 *      - ACTIVE / RUNNING -> Emerald (#10B981)
 *      - SHUTOFF / STOPPED / PAUSED / SUSPENDED -> Slate Neutral (#64748B, never mislabeled as Error)
 *      - ERROR / FAULT -> Crimson Red (#EF4444)
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Breadcrumb,
  Modal,
  Spin,
  message,
} from 'antd';
import {
  ApartmentOutlined,
  DesktopOutlined,
  GlobalOutlined,
  } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { neutronApi } from '@/api/neutron';
import { novaApi } from '@/api/nova';
import { useAuthStore } from '@/store/authStore';
import { useThemeStore, THEMES } from '@/store/themeStore';
import useActionRunner from '@/components/Action/useActionRunner';
import { t } from '@/core/i18n';
import {
  createRouterAction,
  } from '../Router/actions';
import { checkActionPolicy, usePolicyStore } from '@/core/policy';
import {
  createNetworkAction,
  createSubnetAction,
  } from '@/pages/Networks/NetworkParts/actions';

import {
  fetchTopology,
  buildVerticalTopologyModel,
} from './topologyData';
import {
  computeVerticalV4Layout,
  } from './topologyLayout';
import TopologyHeaderBar from './TopologyHeaderBar';
import TopologySubHeader from './TopologySubHeader';
import TopologyLeftPane from './TopologyLeftPane';
import TopologyCenterPane from './TopologyCenterPane';
import TopologyRightPane from './TopologyRightPane';
import SdnLinkModal from './SdnLinkModal';

/* ---------------- Main Topology Page ---------------- */
export default function Topology() {
  const navigate = useNavigate();
  const currentProject = useAuthStore((s) => s.currentProject);
  const projectId = currentProject?.id;
  const projectName = currentProject?.name || 'default';
  const hasAdminRole = useAuthStore((s) => s.hasAdminRole);
  usePolicyStore((s) => s.rules);

  const { currentTheme } = useThemeStore();
  const isDark = currentTheme === THEMES.DARK_OPS;

  const [viewMode, setViewMode] = useState('graph');

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showInstances, setShowInstances] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [focusRouterId, setFocusRouterId] = useState('ALL');
  const [alertsOnly, setAlertsOnly] = useState(false);
  const [hideShutoff, setHideShutoff] = useState(false);
  const [onlyFip, setOnlyFip] = useState(false);
  const [showLbs, setShowLbs] = useState(true);
  const [compactMode, setCompactMode] = useState(false);
  const [expandedSubnets, setExpandedSubnets] = useState(() => new Set());
  const [collapsedSubnets, setCollapsedSubnets] = useState(() => new Set());
  const [selectedItem, setSelectedItem] = useState(null);
  const [hoveredItem, setHoveredItem] = useState(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState(null);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(1);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  const [inspectorSearch, setInspectorSearch] = useState('');
  const [inspectorPage, setInspectorPage] = useState(1);

  // Interactive Drag-and-Drop state for all canvas items
  const [nodeOffsets, setNodeOffsets] = useState({});
  const nodeOffsetsRef = useRef({});
  useEffect(() => {
    nodeOffsetsRef.current = nodeOffsets;
  }, [nodeOffsets]);
  const [draggingKey, setDraggingKey] = useState(null);
  const dragSessionRef = useRef(null);
  const canvasViewportRef = useRef(null);
  const canvasInnerRef = useRef(null);
  const panSessionRef = useRef(null);

  // Interactive SDN Connection Drawing & Provisioning State (persisted per project across F5)
  const sdnStorageKey = `skyline_sdn_links_${projectId || 'default'}`;
  const [sdnLinks, setSdnLinks] = useState(() => {
    try {
      const saved = localStorage.getItem(`skyline_sdn_links_${projectId || 'default'}`);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Movable Bézier Connection Lines State (persisted per project across sessions)
  const edgeStorageKey = `skyline_edge_offsets_${projectId || 'default'}`;
  const [edgeOffsets, setEdgeOffsets] = useState(() => {
    try {
      const saved = localStorage.getItem(`skyline_edge_offsets_${projectId || 'default'}`);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });
  const edgeOffsetsRef = useRef(edgeOffsets);
  useEffect(() => {
    edgeOffsetsRef.current = edgeOffsets;
    try {
      localStorage.setItem(edgeStorageKey, JSON.stringify(edgeOffsets));
    } catch {
      // ignore
    }
  }, [edgeOffsets, edgeStorageKey]);

  const [draggingEdgeId, setDraggingEdgeId] = useState(null);

  const resetEdgeOffset = useCallback((edgeId) => {
    setEdgeOffsets((prev) => {
      const next = { ...prev };
      delete next[edgeId];
      return next;
    });
  }, []);

  const persistSdnLinks = useCallback(
    (updater) => {
      setSdnLinks((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        try {
          localStorage.setItem(sdnStorageKey, JSON.stringify(next));
        } catch {
          // ignore storage error
        }
        return next;
      });
    },
    [sdnStorageKey]
  );
  const [sdnDraft, setSdnDraft] = useState(null);
  const sdnDraftRef = useRef(null);
  const [sdnModal, setSdnModal] = useState(null);
  const [sdnSubmitting, setSdnSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchTopology(projectId);
      setData(res);
    } catch (e) {
      message.error(e?.message || t('Operation failed'));
      setData({});
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    load();
  }, [load]);

  const { handleAction, actionModal } = useActionRunner({ onRefresh: load });

  const model = useMemo(
    () =>
      buildVerticalTopologyModel(data || {}, {
        showInstances,
        searchQuery,
        focusRouterId,
        alertsOnly,
        sdnLinks,
        hideShutoff,
        onlyFip,
        showLbs,
      }),
    [data, showInstances, searchQuery, focusRouterId, alertsOnly, sdnLinks, hideShutoff, onlyFip, showLbs]
  );

  // Auto-select first router (or first subnet) once loaded
  useEffect(() => {
    if (selectedItem) return;
    if (model.routers.length > 0) {
      setSelectedItem({ kind: 'router', id: model.routers[0].id });
    } else if (model.allSubnetsFlat.length > 0) {
      setSelectedItem({ kind: 'subnet', id: model.allSubnetsFlat[0].id });
    }
  }, [model.routers, model.allSubnetsFlat, selectedItem]);

  useEffect(() => {
    setInspectorPage(1);
    setInspectorSearch('');
  }, [selectedItem?.kind, selectedItem?.id]);

  const geometry = useMemo(
    () =>
      computeVerticalV4Layout(model, {
        expandedSubnets,
        collapsedSubnets,
        compactMode,
        nodeOffsets,
      }),
    [model, expandedSubnets, collapsedSubnets, compactMode, nodeOffsets]
  );

  // Real-time Mouse Wheel Zoom centered around cursor position
  useEffect(() => {
    const viewport = canvasViewportRef.current;
    if (!viewport) return undefined;

    const handleWheelZoom = (e) => {
      e.preventDefault();
      e.stopPropagation();

      const oldZoom = zoomRef.current;
      const step = e.deltaY < 0 ? 0.08 : -0.08;
      const nextZoom = Math.min(2.2, Math.max(0.35, Number((oldZoom + step).toFixed(2))));
      if (nextZoom === oldZoom) return;

      const rect = viewport.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      const canvasX = (viewport.scrollLeft + mouseX - 16) / oldZoom;
      const canvasY = (viewport.scrollTop + mouseY - 16) / oldZoom;

      zoomRef.current = nextZoom;
      setZoom(nextZoom);

      requestAnimationFrame(() => {
        if (!canvasViewportRef.current) return;
        canvasViewportRef.current.scrollLeft = Math.max(0, canvasX * nextZoom + 16 - mouseX);
        canvasViewportRef.current.scrollTop = Math.max(0, canvasY * nextZoom + 16 - mouseY);
      });
    };

    viewport.addEventListener('wheel', handleWheelZoom, { passive: false });
    return () => viewport.removeEventListener('wheel', handleWheelZoom);
  }, [loading]);

  // Open SDN Connection Modal (either from dragging an SDN cable or clicking "+ Connect SDN")
  const openSdnConnectModal = useCallback(
    ({ linkKind = 'vm-subnet', vmId, subnetId, routerId, wanId } = {}) => {
      const realSubnets = model.allSubnetsFlat.filter((s) => !s.isUnattachedPool);
      const defaultSubId = subnetId || realSubnets[0]?.id || '';
      const defaultVmId = vmId || model.serverItems[0]?.id || '';
      const defaultRouterId = routerId || model.allRouters[0]?.id || '';
      const defaultWanId = wanId || model.extNetworks[0]?.id || '';

      setSdnModal({
        linkKind,
        vmId: defaultVmId,
        subnetId: defaultSubId,
        routerId: defaultRouterId,
        wanId: defaultWanId,
        ipMode: 'dhcp',
        fixedIp: '',
      });
    },
    [model.allSubnetsFlat, model.serverItems, model.allRouters, model.extNetworks]
  );

  // Start dragging an SDN connection cable from a node port handle
  const startSdnCableDrag = useCallback((e, { sourceKind, sourceId, sourceName, x1, y1 }) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const draft = {
      sourceKind,
      sourceId,
      sourceName,
      x1,
      y1,
      x2: x1,
      y2: y1 + (sourceKind === 'vm' ? -28 : 28),
      targetKind: null,
      targetId: null,
      targetName: null,
    };
    sdnDraftRef.current = draft;
    setSdnDraft(draft);
  }, []);

  // Stable Node Drag-and-Drop Pointer Handler (zero dependencies via nodeOffsetsRef)
  const startNodeDrag = useCallback((e, dragKey, onClickSelect) => {
    if (e.button !== 0) return;
    if (e.target.closest('button, a, [data-sdn-port="true"]')) return;
    e.stopPropagation();

    const startX = e.clientX;
    const startY = e.clientY;
    const existing = nodeOffsetsRef.current[dragKey] || { dx: 0, dy: 0 };

    dragSessionRef.current = {
      dragKey,
      startX,
      startY,
      origDx: existing.dx,
      origDy: existing.dy,
      moved: false,
      onClickSelect,
    };
    setDraggingKey(dragKey);
  }, []);

  // Stable Connection Line Drag-and-Curve Pointer Handler
  const startEdgeDrag = useCallback((e, edgeId, onClickSelect) => {
    if (e.button !== 0) return;
    if (e.target.closest('button, a, [data-quick-delete="true"]')) return;
    e.stopPropagation();

    const startX = e.clientX;
    const startY = e.clientY;
    const existing = edgeOffsetsRef.current[edgeId] || { dx: 0, dy: 0 };

    dragSessionRef.current = {
      edgeId,
      startX,
      startY,
      origDx: existing.dx,
      origDy: existing.dy,
      moved: false,
      onClickSelect,
    };
    setDraggingEdgeId(edgeId);
  }, []);

  // Stable element selection callback (always auto-opens Right Inspector)
  const handleSelectElement = useCallback((kind, id, extra = {}) => {
    setSelectedItem({ kind, id, ...extra });
    setRightOpen(true);
  }, []);

  // Stable callbacks for memoized VmCardNode
  const handleSelectVmNode = useCallback(
    (vmId) => {
      handleSelectElement('vm', vmId);
    },
    [handleSelectElement]
  );
  const handleHoverVmNode = useCallback((vmId) => {
    setHoveredItem({ kind: 'vm', id: vmId });
  }, []);
  const handleLeaveNode = useCallback(() => {
    setHoveredItem(null);
  }, []);
  const handleOpenVmSdnModal = useCallback(
    (vmId) => {
      openSdnConnectModal({ linkKind: 'vm-subnet', vmId });
    },
    [openSdnConnectModal]
  );

  // Deletable connection lines (SDN virtual link, router-subnet interface, VM NIC port, WAN gateway)
  const handleDeleteEdge = useCallback(
    (edge) => {
      if (!edge) return;
      const isSdn =
        edge.isSdn ||
        (sdnLinks || []).some(
          (l) =>
            l.id === edge.id ||
            (l.routerId === edge.routerId && l.subnetId === edge.subnetId) ||
            (l.vmId === edge.vmId && l.subnetId === edge.subnetId)
        );

      if (isSdn) {
        const nextLinks = (sdnLinks || []).filter(
          (l) =>
            l.id !== edge.id &&
            !(l.routerId === edge.routerId && l.subnetId === edge.subnetId) &&
            !(l.vmId === edge.vmId && l.subnetId === edge.subnetId)
        );
        persistSdnLinks(nextLinks);
        if (selectedItem?.id === edge.id) setSelectedItem(null);
        message.success(t('SDN virtual link removed successfully'));
        return;
      }

      if (edge.kind === 'router-subnet') {
        Modal.confirm({
          title: t('Detach Subnet from Router'),
          content: t(
            'Are you sure you want to disconnect this subnet from the router? Instances in the subnet will lose outside routing.'
          ),
          okText: t('Confirm Detach'),
          okButtonProps: { danger: true },
          onOk: async () => {
            try {
              await neutronApi.removeRouterInterface(edge.routerId, { subnet_id: edge.subnetId });
              message.success(t('Subnet detached from router successfully'));
              if (selectedItem?.id === edge.id) setSelectedItem(null);
              load();
            } catch (err) {
              message.error(err?.message || t('Failed to detach subnet from router'));
            }
          },
        });
        return;
      }

      if (edge.kind === 'subnet-vm') {
        const port = (data?.ports || []).find(
          (p) =>
            p.device_id === edge.vmId &&
            (p.fixed_ips || []).some((f) => f.subnet_id === edge.subnetId)
        );
        Modal.confirm({
          title: t('Detach Interface from Instance'),
          content: t('Are you sure you want to detach this network interface from the instance?'),
          okText: t('Confirm Detach Interface'),
          okButtonProps: { danger: true },
          onOk: async () => {
            try {
              if (port?.id) {
                await novaApi.detachInterface(edge.vmId, port.id);
              }
              message.success(t('Interface detached from instance successfully'));
              if (selectedItem?.id === edge.id) setSelectedItem(null);
              load();
            } catch (err) {
              message.error(err?.message || t('Failed to detach interface'));
            }
          },
        });
        return;
      }

      if (edge.kind === 'wan-router') {
        Modal.confirm({
          title: t('Clear Gateway from Router'),
          content: t('Are you sure you want to clear the external gateway for this router?'),
          okText: t('Confirm Clear Gateway'),
          okButtonProps: { danger: true },
          onOk: async () => {
            try {
              await neutronApi.updateRouter(edge.routerId, { external_gateway_info: null });
              message.success(t('Gateway cleared successfully'));
              if (selectedItem?.id === edge.id) setSelectedItem(null);
              load();
            } catch (err) {
              message.error(err?.message || t('Failed to clear gateway'));
            }
          },
        });
      }
    },
    [sdnLinks, persistSdnLinks, selectedItem, data?.ports, load]
  );

  // Stencils drag-and-drop & click handlers
  const handleDragStencil = useCallback((e, kind) => {
    e.dataTransfer.setData('stencil-kind', kind);
    e.dataTransfer.effectAllowed = 'copy';
  }, []);

  const handleStencilClick = useCallback(
    (kind) => {
      if (kind === 'router') {
        handleAction(createRouterAction(), undefined);
      } else if (kind === 'vpc') {
        handleAction(
          createNetworkAction({ isAdmin: false, projectId, hasAdminRole }),
          undefined
        );
      } else if (kind === 'subnet') {
        handleAction(createSubnetAction({ isAdmin: false, projectId }), undefined);
      } else if (kind === 'vm') {
        navigate('/compute/instance/create');
      }
    },
    [handleAction, projectId, hasAdminRole, navigate]
  );

  const handleDropStencil = useCallback(
    (e) => {
      e.preventDefault();
      const kind = e.dataTransfer.getData('stencil-kind');
      if (kind) {
        handleStencilClick(kind);
      }
    },
    [handleStencilClick]
  );

  useEffect(() => {
    const onPointerMove = (e) => {
      // 0. Interactive SDN Cable Drawing
      if (sdnDraftRef.current && canvasInnerRef.current) {
        const cur = sdnDraftRef.current;
        const innerRect = canvasInnerRef.current.getBoundingClientRect();
        const cx = Math.round((e.clientX - innerRect.left) / zoomRef.current);
        const cy = Math.round((e.clientY - innerRect.top) / zoomRef.current);

        let snapX = cx;
        let snapY = cy;
        let targetKind = null;
        let targetId = null;
        let targetName = null;

        // Check compatible drop targets in geometry
        if (cur.sourceKind === 'vm') {
          const hitSub = Object.values(geometry.subnetBoxes).find(
            (sb) =>
              !sb.subnet.isUnattachedPool &&
              cx >= sb.x - 16 &&
              cx <= sb.x + sb.w + 16 &&
              cy >= sb.y - 16 &&
              cy <= sb.y + sb.h + 24
          );
          if (hitSub) {
            targetKind = 'subnet';
            targetId = hitSub.id;
            targetName = hitSub.subnet.name;
            snapX = Math.max(hitSub.x + 28, Math.min(hitSub.x + hitSub.w - 28, cur.x1));
            snapY = hitSub.y + hitSub.h;
          }
        } else if (cur.sourceKind === 'subnet') {
          const hitVm = geometry.vmBoxes.find(
            (vb) =>
              cx >= vb.x - 14 &&
              cx <= vb.x + vb.w + 14 &&
              cy >= vb.y - 20 &&
              cy <= vb.y + vb.h + 14
          );
          if (hitVm) {
            targetKind = 'vm';
            targetId = hitVm.id;
            targetName = hitVm.vm.name;
            snapX = hitVm.x + hitVm.w / 2;
            snapY = hitVm.y;
          } else {
            const hitRtr = geometry.routerBoxes.find(
              (rb) =>
                cx >= rb.x - 14 &&
                cx <= rb.x + rb.w + 14 &&
                cy >= rb.y - 14 &&
                cy <= rb.y + rb.h + 20
            );
            if (hitRtr) {
              targetKind = 'router';
              targetId = hitRtr.id;
              targetName = hitRtr.router.name;
              snapX = hitRtr.x + hitRtr.w / 2;
              snapY = hitRtr.y + hitRtr.h;
            }
          }
        } else if (cur.sourceKind === 'router') {
          const hitSub = Object.values(geometry.subnetBoxes).find(
            (sb) =>
              !sb.subnet.isUnattachedPool &&
              cx >= sb.x - 16 &&
              cx <= sb.x + sb.w + 16 &&
              cy >= sb.y - 20 &&
              cy <= sb.y + sb.h + 16
          );
          if (hitSub) {
            targetKind = 'subnet';
            targetId = hitSub.id;
            targetName = hitSub.subnet.name;
            snapX = Math.max(hitSub.x + 48, Math.min(hitSub.x + hitSub.w - 48, cur.x1));
            snapY = hitSub.y;
          } else {
            const hitWan = geometry.wanBoxes.find(
              (wb) =>
                cx >= wb.x - 14 &&
                cx <= wb.x + wb.w + 14 &&
                cy >= wb.y - 14 &&
                cy <= wb.y + wb.h + 20
            );
            if (hitWan) {
              targetKind = 'wan';
              targetId = hitWan.id;
              targetName = hitWan.network.name;
              snapX = cur.x1;
              snapY = hitWan.y + hitWan.h;
            }
          }
        }

        const nextDraft = {
          ...cur,
          x2: snapX,
          y2: snapY,
          targetKind,
          targetId,
          targetName,
        };
        sdnDraftRef.current = nextDraft;
        setSdnDraft(nextDraft);
        return;
      }

      // 1. Connection Line / Curve Dragging
      if (dragSessionRef.current?.edgeId) {
        const sess = dragSessionRef.current;
        const rawDx = e.clientX - sess.startX;
        const rawDy = e.clientY - sess.startY;
        if (!sess.moved && Math.hypot(rawDx, rawDy) >= 4) {
          sess.moved = true;
        }
        if (sess.moved) {
          const scaledDx = Math.round(rawDx / zoomRef.current);
          const scaledDy = Math.round(rawDy / zoomRef.current);
          setEdgeOffsets((prev) => ({
            ...prev,
            [sess.edgeId]: {
              dx: sess.origDx + scaledDx,
              dy: sess.origDy + scaledDy,
            },
          }));
        }
        return;
      }

      // 2. Node dragging
      if (dragSessionRef.current?.dragKey) {
        const sess = dragSessionRef.current;
        const rawDx = e.clientX - sess.startX;
        const rawDy = e.clientY - sess.startY;
        if (!sess.moved && Math.hypot(rawDx, rawDy) >= 4) {
          sess.moved = true;
        }
        if (sess.moved) {
          const scaledDx = Math.round(rawDx / zoomRef.current);
          const scaledDy = Math.round(rawDy / zoomRef.current);
          setNodeOffsets((prev) => ({
            ...prev,
            [sess.dragKey]: {
              dx: sess.origDx + scaledDx,
              dy: sess.origDy + scaledDy,
            },
          }));
        }
        return;
      }

      // 2. Canvas background panning
      if (panSessionRef.current && canvasViewportRef.current) {
        const pan = panSessionRef.current;
        canvasViewportRef.current.scrollLeft = pan.scrollLeft - (e.clientX - pan.startX);
        canvasViewportRef.current.scrollTop = pan.scrollTop - (e.clientY - pan.startY);
      }
    };

    const onPointerUp = () => {
      if (sdnDraftRef.current) {
        const finished = sdnDraftRef.current;
        sdnDraftRef.current = null;
        setSdnDraft(null);

        if (finished.sourceKind === 'vm' && finished.targetKind === 'subnet') {
          openSdnConnectModal({
            linkKind: 'vm-subnet',
            vmId: finished.sourceId,
            subnetId: finished.targetId,
          });
        } else if (finished.sourceKind === 'subnet' && finished.targetKind === 'vm') {
          openSdnConnectModal({
            linkKind: 'vm-subnet',
            vmId: finished.targetId,
            subnetId: finished.sourceId,
          });
        } else if (finished.sourceKind === 'subnet' && finished.targetKind === 'router') {
          openSdnConnectModal({
            linkKind: 'router-subnet',
            routerId: finished.targetId,
            subnetId: finished.sourceId,
          });
        } else if (finished.sourceKind === 'router' && finished.targetKind === 'subnet') {
          openSdnConnectModal({
            linkKind: 'router-subnet',
            routerId: finished.sourceId,
            subnetId: finished.targetId,
          });
        } else if (finished.sourceKind === 'router' && finished.targetKind === 'wan') {
          openSdnConnectModal({
            linkKind: 'wan-router',
            routerId: finished.sourceId,
            wanId: finished.targetId,
          });
        } else if (finished.sourceKind === 'vm') {
          // If dragged from a VM and released in open space, open SDN modal with that VM preselected
          openSdnConnectModal({
            linkKind: 'vm-subnet',
            vmId: finished.sourceId,
          });
        }
        return;
      }

      if (dragSessionRef.current) {
        const sess = dragSessionRef.current;
        if (!sess.moved && sess.onClickSelect) {
          sess.onClickSelect();
        }
        dragSessionRef.current = null;
        setDraggingKey(null);
        setDraggingEdgeId(null);
      }
      if (panSessionRef.current) {
        panSessionRef.current = null;
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [geometry, openSdnConnectModal]);

  const handleConfirmSdnConnect = useCallback(async () => {
    if (!sdnModal) return;
    setSdnSubmitting(true);
    try {
      if (sdnModal.linkKind === 'vm-subnet') {
        const sub = model.subnetById[sdnModal.subnetId];
        if (!sdnModal.vmId || !sub) {
          message.warning(t('Please select both an Instance and a Target Subnet'));
          setSdnSubmitting(false);
          return;
        }
        const fixedIp = sdnModal.ipMode === 'fixed' ? String(sdnModal.fixedIp || '').trim() : '';
        try {
          if (fixedIp) {
            const portRes = await neutronApi.createPort({
              network_id: sub.networkId,
              fixed_ips: [{ subnet_id: sub.id, ip_address: fixedIp }],
            });
            const portId = portRes?.port?.id;
            if (portId) {
              await novaApi.createServerInterfaceV(sdnModal.vmId, {
                interfaceAttachment: { port_id: portId },
              });
            }
          } else {
            await novaApi.createServerInterfaceV(sdnModal.vmId, {
              interfaceAttachment: { net_id: sub.networkId },
            });
          }
          message.success(t('SDN Interface attached to instance successfully'));
          load();
        } catch (err) {
          const errMsg = err?.response?.data?.NeutronError?.message || err?.message;
          message.warning(errMsg ? `${t('SDN Overlay link added')}: ${errMsg}` : t('SDN Virtual Link connected on topology'));
        }
        persistSdnLinks((prev) => [
          ...prev.filter(
            (l) => !(l.kind === 'vm-subnet' && l.vmId === sdnModal.vmId && l.subnetId === sub.id)
          ),
          {
            id: `sdn-vm-${sdnModal.vmId}-sub-${sub.id}`,
            kind: 'vm-subnet',
            vmId: sdnModal.vmId,
            subnetId: sub.id,
            ipAddress: fixedIp || 'DHCP (SDN)',
          },
        ]);
      } else if (sdnModal.linkKind === 'router-subnet') {
        if (!sdnModal.routerId || !sdnModal.subnetId) {
          message.warning(t('Please select both a Router and a Subnet'));
          setSdnSubmitting(false);
          return;
        }
        try {
          await neutronApi.addRouterInterface(sdnModal.routerId, {
            subnet_id: sdnModal.subnetId,
          });
          message.success(t('Router interface connected to subnet'));
          load();
        } catch (err) {
          const errMsg = err?.response?.data?.NeutronError?.message || err?.message;
          message.warning(errMsg ? `${t('SDN Overlay link added')}: ${errMsg}` : t('SDN Router-Subnet link connected on topology'));
        }
        persistSdnLinks((prev) => [
          ...prev,
          {
            id: `sdn-rtr-${sdnModal.routerId}-sub-${sdnModal.subnetId}`,
            kind: 'router-subnet',
            routerId: sdnModal.routerId,
            subnetId: sdnModal.subnetId,
          },
        ]);
      } else if (sdnModal.linkKind === 'wan-router') {
        if (!sdnModal.routerId || !sdnModal.wanId) {
          message.warning(t('Please select both an External Network and a Router'));
          setSdnSubmitting(false);
          return;
        }
        try {
          await neutronApi.updateRouter(sdnModal.routerId, {
            external_gateway_info: { network_id: sdnModal.wanId },
          });
          message.success(t('External WAN Gateway connected to router'));
          load();
        } catch (err) {
          const errMsg = err?.response?.data?.NeutronError?.message || err?.message;
          message.warning(errMsg ? `${t('SDN Overlay link added')}: ${errMsg}` : t('SDN WAN-Router link connected on topology'));
        }
        persistSdnLinks((prev) => [
          ...prev,
          {
            id: `sdn-wan-${sdnModal.wanId}-rtr-${sdnModal.routerId}`,
            kind: 'wan-router',
            wanId: sdnModal.wanId,
            routerId: sdnModal.routerId,
          },
        ]);
      }
      setSdnModal(null);
    } finally {
      setSdnSubmitting(false);
    }
  }, [sdnModal, model.subnetById, load, persistSdnLinks]);

  const handleCanvasPointerDown = (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('[data-draggable-node="true"], [data-sdn-port="true"], button, a')) return;
    if (!canvasViewportRef.current) return;
    panSessionRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: canvasViewportRef.current.scrollLeft,
      scrollTop: canvasViewportRef.current.scrollTop,
    };
  };

  // Active Path Trace computation
  const activeFocus = hoveredItem || selectedItem;
  const activeTrace = useMemo(() => {
    const routerIds = new Set();
    const subnetIds = new Set();
    const wanIds = new Set();
    const vmIds = new Set();

    if (!activeFocus) return { routerIds, subnetIds, wanIds, vmIds };

    if (activeFocus.kind === 'router') {
      const r = model.allRouters.find((it) => it.id === activeFocus.id);
      if (r) {
        routerIds.add(r.id);
        if (r.extNetId) wanIds.add(r.extNetId);
        r.connectedSubnetIds.forEach((sid) => subnetIds.add(sid));
      }
    } else if (activeFocus.kind === 'subnet') {
      const s = model.subnetById[activeFocus.id];
      if (s) {
        subnetIds.add(s.id);
        s.connectedRouterIds.forEach((rid) => {
          routerIds.add(rid);
          const r = model.allRouters.find((it) => it.id === rid);
          if (r?.extNetId) wanIds.add(r.extNetId);
        });
      }
    } else if (activeFocus.kind === 'vm') {
      vmIds.add(activeFocus.id);
      const vm = model.serverItems.find((it) => it.id === activeFocus.id);
      if (vm) {
        vm.attachedSubnetIds.forEach((sid) => {
          subnetIds.add(sid);
          const s = model.subnetById[sid];
          (s?.connectedRouterIds || []).forEach((rid) => {
            routerIds.add(rid);
            const r = model.allRouters.find((it) => it.id === rid);
            if (r?.extNetId) wanIds.add(r.extNetId);
          });
        });
      }
    } else if (activeFocus.kind === 'wan') {
      wanIds.add(activeFocus.id);
      model.allRouters
        .filter((r) => r.extNetId === activeFocus.id)
        .forEach((r) => {
          routerIds.add(r.id);
          r.connectedSubnetIds.forEach((sid) => subnetIds.add(sid));
        });
    }

    return { routerIds, subnetIds, wanIds, vmIds };
  }, [activeFocus, model]);

  const toggleSubnetExpand = useCallback((subnetId, e) => {
    if (e) e.stopPropagation();
    setExpandedSubnets((prev) => {
      const next = new Set(prev);
      if (next.has(subnetId)) next.delete(subnetId);
      else next.add(subnetId);
      return next;
    });
    setCollapsedSubnets((prev) => {
      const next = new Set(prev);
      next.delete(subnetId);
      return next;
    });
  }, []);

  const toggleSubnetCollapse = useCallback((subnetId, e) => {
    if (e) e.stopPropagation();
    setCollapsedSubnets((prev) => {
      const next = new Set(prev);
      if (next.has(subnetId)) next.delete(subnetId);
      else next.add(subnetId);
      return next;
    });
  }, []);

  const handleFoldAllToggle = useCallback(() => {
    const allIds = model.allSubnetsFlat.map((s) => s.id);
    if (collapsedSubnets.size >= allIds.length && allIds.length > 0) {
      setCollapsedSubnets(new Set());
      setCompactMode(false);
    } else {
      setCollapsedSubnets(new Set(allIds));
      setExpandedSubnets(new Set());
    }
  }, [model.allSubnetsFlat, collapsedSubnets.size]);

  const canCreateRouter = checkActionPolicy(createRouterAction());
  const canCreateNetwork = checkActionPolicy(
    createNetworkAction({ isAdmin: false, projectId, hasAdminRole })
  );
  const canCreateInstance = checkActionPolicy({ policy: 'os_compute_api:servers:create' });

  const createMenuItems = [
    canCreateRouter && {
      key: 'create-router',
      icon: <ApartmentOutlined style={{ color: '#0068FF' }} />,
      label: t('Create Router'),
      onClick: () => handleAction(createRouterAction(), undefined),
    },
    canCreateNetwork && {
      key: 'create-network',
      icon: <GlobalOutlined style={{ color: '#0284C7' }} />,
      label: t('Create Network'),
      onClick: () =>
        handleAction(createNetworkAction({ isAdmin: false, projectId, hasAdminRole }), undefined),
    },
    canCreateInstance && {
      key: 'create-instance',
      icon: <DesktopOutlined style={{ color: '#059669' }} />,
      label: t('Create Instance'),
      onClick: () => navigate('/compute/instance/create'),
    },
  ].filter(Boolean);

  // Resolve currently inspected object for Right Drawer
  const inspectedData = useMemo(() => {
    if (!selectedItem) return null;
    if (selectedItem.kind === 'router') {
      const r = model.allRouters.find((it) => it.id === selectedItem.id);
      if (!r) return null;
      const connSubnets = r.connectedSubnetIds.map((sid) => model.subnetById[sid]).filter(Boolean);
      const attachedVms = [];
      const seen = new Set();
      connSubnets.forEach((s) => {
        s.vms.forEach((vm) => {
          if (!seen.has(vm.id)) {
            seen.add(vm.id);
            attachedVms.push({ ...vm, subnetName: s.name });
          }
        });
      });
      return { kind: 'router', router: r, connSubnets, attachedVms };
    }
    if (selectedItem.kind === 'subnet') {
      const s = model.subnetById[selectedItem.id];
      if (!s) return null;
      return {
        kind: 'subnet',
        subnet: s,
        attachedVms: s.vms.map((vm) => ({ ...vm, subnetName: s.name })),
      };
    }
    if (selectedItem.kind === 'vm') {
      const vm = model.serverItems.find((it) => it.id === selectedItem.id);
      if (!vm) return null;
      const attachedSubnets = vm.attachedSubnetIds.map((sid) => model.subnetById[sid]).filter(Boolean);
      return { kind: 'vm', vm, attachedSubnets };
    }
    if (selectedItem.kind === 'wan') {
      const wan = model.extNetworks.find((it) => it.id === selectedItem.id);
      if (!wan) return null;
      const connRouters = model.allRouters.filter((r) => r.extNetId === wan.id);
      return { kind: 'wan', wan, connRouters };
    }
    if (selectedItem.kind === 'vpc') {
      const vpc = model.allVpcGroups.find((it) => it.id === selectedItem.id);
      if (!vpc) return null;
      const net = (data?.networks || []).find((n) => n.id === vpc.id) || { id: vpc.id, name: vpc.name };
      const connRouters = model.allRouters.filter((r) =>
        (vpc.subnets || []).some((s) => r.connectedSubnetIds.includes(s.id))
      );
      return { kind: 'vpc', vpc, network: net, subnets: vpc.subnets || [], connRouters };
    }
    if (selectedItem.kind === 'lb') {
      const lb = (model.loadbalancers || []).find((it) => it.id === selectedItem.id) || selectedItem.lb;
      if (!lb) return null;
      return { kind: 'lb', lb };
    }
    if (selectedItem.kind === 'edge') {
      const edge = selectedItem.edge;
      if (!edge) return null;
      let srcName = '';
      let srcKind = '';
      let tgtName = '';
      let tgtKind = '';
      if (edge.kind === 'wan-router') {
        const wan = model.extNetworks.find((w) => w.id === edge.wanId);
        const rtr = model.allRouters.find((r) => r.id === edge.routerId);
        srcName = wan?.name || 'External Network';
        srcKind = t('WAN Internet Gateway');
        tgtName = rtr?.name || 'Router';
        tgtKind = t('Router');
      } else if (edge.kind === 'router-subnet') {
        const rtr = model.allRouters.find((r) => r.id === edge.routerId);
        const sub = model.subnetById[edge.subnetId];
        srcName = rtr?.name || 'Router';
        srcKind = t('Virtual Router');
        tgtName = sub ? `${sub.name} (${sub.cidr})` : 'Subnet';
        tgtKind = t('vSwitch Subnet');
      } else if (edge.kind === 'subnet-vm') {
        const sub = model.subnetById[edge.subnetId];
        const vm = model.serverItems.find((v) => v.id === edge.vmId);
        srcName = sub ? `${sub.name} (${sub.cidr})` : 'Subnet';
        srcKind = t('vSwitch Subnet');
        tgtName = vm?.name || 'Instance';
        tgtKind = t('VM Instance');
      }
      return { kind: 'edge', edge, srcName, srcKind, tgtName, tgtKind };
    }
    return null;
  }, [selectedItem, model, data?.networks]);

  const surfaceBg = isDark ? '#111827' : '#FFFFFF';
  const canvasBg = isDark ? '#0B1120' : '#F8FAFC';
  const borderCol = isDark ? '#1E293B' : '#E2E8F0';
  const cardBorder = isDark ? '#334155' : '#CBD5E1';
  const titleText = isDark ? '#F8FAFC' : '#0F172A';
  const subText = isDark ? '#94A3B8' : '#475569';

  const hasCustomPositions = Object.keys(nodeOffsets).length > 0;
  const isEmpty =
    !loading &&
    !(data?.networks || []).length &&
    !(data?.routers || []).length &&
    !(data?.servers || []).length;

  return (
    <div style={{ maxWidth: 1680, margin: '0 auto' }}>
      <Breadcrumb
        items={[{ title: t('Network') }, { title: t('Network Topology') }]}
        style={{ marginBottom: 12, fontSize: 13 }}
      />

      {/* ================= MAIN WORKSPACE CARD (v4 Enterprise Light) ================= */}
      <div
        style={{
          background: surfaceBg,
          border: `1px solid ${borderCol}`,
          borderRadius: 12,
          overflow: 'hidden',
          boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)',
        }}
      >
        <TopologyHeaderBar
          model={model}
          borderCol={borderCol}
          createMenuItems={createMenuItems}
          hasCustomPositions={hasCustomPositions}
          isDark={isDark}
          leftOpen={leftOpen}
          load={load}
          loading={loading}
          projectName={projectName}
          rightOpen={rightOpen}
          searchQuery={searchQuery}
          setLeftOpen={setLeftOpen}
          setNodeOffsets={setNodeOffsets}
          setRightOpen={setRightOpen}
          setSearchQuery={setSearchQuery}
          setShowInstances={setShowInstances}
          showInstances={showInstances}
          subText={subText}
          surfaceBg={surfaceBg}
          titleText={titleText}
        />

        <TopologySubHeader

          model={model}
          alertsOnly={alertsOnly}
          borderCol={borderCol}
          collapsedSubnets={collapsedSubnets}
          focusRouterId={focusRouterId}
          handleFoldAllToggle={handleFoldAllToggle}
          hideShutoff={hideShutoff}
          isDark={isDark}
          onlyFip={onlyFip}
          openSdnConnectModal={openSdnConnectModal}
          setAlertsOnly={setAlertsOnly}
          setFocusRouterId={setFocusRouterId}
          setHideShutoff={setHideShutoff}
          setOnlyFip={setOnlyFip}
          setSelectedItem={setSelectedItem}
          setShowLbs={setShowLbs}
          setViewMode={setViewMode}
          showLbs={showLbs}
          viewMode={viewMode}
        />

        {/* ================= 3. THREE-PANE BODY WORKSPACE ================= */}
        <Spin spinning={loading}>
          <div style={{ display: 'flex', minHeight: 760, position: 'relative' }}>
            <TopologyLeftPane
              model={model}
              borderCol={borderCol}
              cardBorder={cardBorder}
              handleDragStencil={handleDragStencil}
              handleStencilClick={handleStencilClick}
              isDark={isDark}
              leftOpen={leftOpen}
              selectedItem={selectedItem}
              setSelectedItem={setSelectedItem}
              subText={subText}
              surfaceBg={surfaceBg}
              titleText={titleText}
              viewMode={viewMode}
            />

            <TopologyCenterPane

              model={model}
              activeTrace={activeTrace}
              borderCol={borderCol}
              canvasBg={canvasBg}
              canvasInnerRef={canvasInnerRef}
              canvasViewportRef={canvasViewportRef}
              cardBorder={cardBorder}
              data={data}
              draggingEdgeId={draggingEdgeId}
              draggingKey={draggingKey}
              edgeOffsets={edgeOffsets}
              focusRouterId={focusRouterId}
              geometry={geometry}
              handleAction={handleAction}
              handleCanvasPointerDown={handleCanvasPointerDown}
              handleDeleteEdge={handleDeleteEdge}
              handleDropStencil={handleDropStencil}
              handleHoverVmNode={handleHoverVmNode}
              handleLeaveNode={handleLeaveNode}
              handleOpenVmSdnModal={handleOpenVmSdnModal}
              handleSelectElement={handleSelectElement}
              handleSelectVmNode={handleSelectVmNode}
              hideShutoff={hideShutoff}
              hoveredEdgeId={hoveredEdgeId}
              isDark={isDark}
              isEmpty={isEmpty}
              onlyFip={onlyFip}
              openSdnConnectModal={openSdnConnectModal}
              projectId={projectId}
              sdnDraft={sdnDraft}
              searchQuery={searchQuery}
              selectedItem={selectedItem}
              setHoveredEdgeId={setHoveredEdgeId}
              setHoveredItem={setHoveredItem}
              setNodeOffsets={setNodeOffsets}
              setZoom={setZoom}
              showInstances={showInstances}
              showLbs={showLbs}
              startEdgeDrag={startEdgeDrag}
              startNodeDrag={startNodeDrag}
              startSdnCableDrag={startSdnCableDrag}
              subText={subText}
              surfaceBg={surfaceBg}
              titleText={titleText}
              toggleSubnetCollapse={toggleSubnetCollapse}
              toggleSubnetExpand={toggleSubnetExpand}
              viewMode={viewMode}
              zoom={zoom}
              zoomRef={zoomRef}
            />

            <TopologyRightPane
              borderCol={borderCol}
              edgeOffsets={edgeOffsets}
              handleAction={handleAction}
              handleDeleteEdge={handleDeleteEdge}
              handleSelectElement={handleSelectElement}
              inspectedData={inspectedData}
              inspectorPage={inspectorPage}
              inspectorSearch={inspectorSearch}
              isDark={isDark}
              openSdnConnectModal={openSdnConnectModal}
              resetEdgeOffset={resetEdgeOffset}
              rightOpen={rightOpen}
              setInspectorPage={setInspectorPage}
              setInspectorSearch={setInspectorSearch}
              setRightOpen={setRightOpen}
              subText={subText}
              surfaceBg={surfaceBg}
              titleText={titleText}
            />
          </div>
        </Spin>
      </div>

      <SdnLinkModal

        model={model}
        handleConfirmSdnConnect={handleConfirmSdnConnect}
        sdnModal={sdnModal}
        sdnSubmitting={sdnSubmitting}
        setSdnModal={setSdnModal}
      />

      {actionModal}
    </div>
  );
}
