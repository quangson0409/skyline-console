/** Top-to-bottom v4 layout engine: node sizes, coordinates (with drag offsets) and connection geometry. */
import React from 'react';

import {
  shortIp,
  DEFAULT_VMS_PER_SUBNET,
  VM_COLS_PER_ROW,
  } from './topologyData';

export const activeShadowColor = 'rgba(0, 104, 255, 0.18)';
export const errorShadowColor = 'rgba(239, 68, 68, 0.24)';
export const errorStrokeColor = '#EF4444';

/* ---------------- Top-to-Bottom Vertical v4 Layout Engine (with Drag Offsets) ---------------- */
export const WAN_H = 76;
export const ROUTER_W = 244;
export const ROUTER_H = 98;
export const SWITCH_W = 508;
export const SWITCH_H = 58;
export const VM_CARD_W = 236;
export const VM_CARD_H = 80;
export const VM_GAP_X = 20;
export const VM_GAP_Y = 24;
export const VPC_PAD_X = 20;
export const VPC_GAP_X = 28;

export function computeVerticalV4Layout(
  model,
  { expandedSubnets, collapsedSubnets, compactMode, nodeOffsets }
) {
  const getOffset = (key) => nodeOffsets[key] || { dx: 0, dy: 0 };

  // 1. Compute VPC Columns horizontally (side by side, or minimum width)
  const vpcStartY = 308;
  let curVpcX = 32;

  const vpcBoxes = [];
  const subnetBoxes = {};
  const vmBoxes = [];
  const vmBoxByKey = {};

  model.vpcGroups.forEach((vpc) => {
    const vpcOff = getOffset(`vpc:${vpc.id}`);
    const vpcBaseX = Math.max(16, curVpcX + vpcOff.dx);
    const vpcBaseY = Math.max(260, vpcStartY + vpcOff.dy);

    const defaultVpcW = SWITCH_W + VPC_PAD_X * 2;
    let localSubY = vpcBaseY + 34;

    const sBoxes = [];
    const vpcVmBoxes = [];

    vpc.subnets.forEach((sub) => {
      const subOff = getOffset(`subnet:${sub.id}`);
      const sx = Math.max(16, vpcBaseX + VPC_PAD_X + subOff.dx);
      const sy = Math.max(vpcBaseY + 28, localSubY + subOff.dy);

      const sBox = {
        id: sub.id,
        dragKey: `subnet:${sub.id}`,
        x: sx,
        y: sy,
        w: SWITCH_W,
        h: SWITCH_H,
        subnet: sub,
      };
      sBoxes.push(sBox);
      subnetBoxes[sub.id] = sBox;

      const isCollapsed = compactMode || collapsedSubnets.has(sub.id);
      const isExpanded = !isCollapsed && expandedSubnets.has(sub.id);
      const totalVms = sub.vms.length;
      const shownVms = isCollapsed
        ? []
        : isExpanded
          ? sub.vms
          : sub.vms.slice(0, DEFAULT_VMS_PER_SUBNET);
      const hiddenCount = Math.max(0, totalVms - shownVms.length);

      sBox.isCollapsed = isCollapsed;
      sBox.isExpanded = isExpanded;
      sBox.shownVms = shownVms;
      sBox.hiddenCount = hiddenCount;

      let nextSubTop = sy + SWITCH_H + 30;

      if (!isCollapsed && shownVms.length > 0) {
        const vmStartY = sy + SWITCH_H + 46;
        shownVms.forEach((vm, vIdx) => {
          const col = vIdx % VM_COLS_PER_ROW;
          const row = Math.floor(vIdx / VM_COLS_PER_ROW);
          const vmDragKey = `vm:${sub.id}:${vm.id}`;
          const vmOff = getOffset(vmDragKey);

          const vx =
            sx +
            (SWITCH_W - (VM_COLS_PER_ROW * VM_CARD_W + (VM_COLS_PER_ROW - 1) * VM_GAP_X)) / 2 +
            col * (VM_CARD_W + VM_GAP_X) +
            vmOff.dx;
          const vy = vmStartY + row * (VM_CARD_H + VM_GAP_Y) + vmOff.dy;

          const vBox = {
            key: `${sub.id}:${vm.id}`,
            dragKey: vmDragKey,
            id: vm.id,
            subnetId: sub.id,
            subnetName: sub.name,
            accentIndex: sub.accentIndex,
            x: vx,
            y: vy,
            w: VM_CARD_W,
            h: VM_CARD_H,
            vm,
          };
          vmBoxes.push(vBox);
          vpcVmBoxes.push(vBox);
          vmBoxByKey[vBox.key] = vBox;
        });

        const totalRows = Math.ceil(shownVms.length / VM_COLS_PER_ROW);
        nextSubTop = vmStartY + totalRows * VM_CARD_H + (totalRows - 1) * VM_GAP_Y + 26;

        if (hiddenCount > 0 || (isExpanded && totalVms > DEFAULT_VMS_PER_SUBNET)) {
          sBox.foldBarY = nextSubTop - 14;
          nextSubTop += 34;
        }
      }

      localSubY = nextSubTop + 14;
    });

    // Dynamically calculate VPC container bounding box so subnets/VMs are ALWAYS wrapped inside
    const allChildX = [...sBoxes.map((b) => b.x), ...vpcVmBoxes.map((b) => b.x)];
    const allChildRight = [...sBoxes.map((b) => b.x + b.w), ...vpcVmBoxes.map((b) => b.x + b.w)];
    const allChildY = [...sBoxes.map((b) => b.y), ...vpcVmBoxes.map((b) => b.y)];
    const allChildBottom = [
      ...sBoxes.map((b) => b.y + b.h),
      ...vpcVmBoxes.map((b) => b.y + b.h),
      ...sBoxes.map((b) => (b.foldBarY ? b.foldBarY + 38 : 0)),
      localSubY + 6,
    ];

    const minChildX = allChildX.length > 0 ? Math.min(...allChildX) : vpcBaseX + VPC_PAD_X;
    const maxChildRight = allChildRight.length > 0 ? Math.max(...allChildRight) : vpcBaseX + defaultVpcW - VPC_PAD_X;
    const minChildY = allChildY.length > 0 ? Math.min(...allChildY) : vpcBaseY + 34;
    const maxChildBottom = allChildBottom.length > 0 ? Math.max(...allChildBottom) : vpcBaseY + 120;

    const vpcX = Math.min(vpcBaseX, minChildX - VPC_PAD_X);
    const vpcY = Math.min(vpcBaseY, minChildY - 34);
    const vpcW = Math.max(defaultVpcW, maxChildRight - vpcX + VPC_PAD_X);
    const vpcH = Math.max(120, maxChildBottom - vpcY + 16);

    vpcBoxes.push({
      id: vpc.id,
      dragKey: `vpc:${vpc.id}`,
      x: vpcX,
      y: vpcY,
      w: vpcW,
      h: vpcH,
      vpc,
      subnetBoxes: sBoxes,
    });

    curVpcX = Math.max(curVpcX + defaultVpcW + VPC_GAP_X, vpcX + vpcW + VPC_GAP_X);
  });

  const totalVpcSpanW = Math.max(960, curVpcX + 16);

  // 2. Position Tier 1: Virtual Routers Row (y = 156)
  // Center each router above its connected subnets, or spread evenly across canvas width
  const routerRowY = 156;
  const routerBoxes = [];
  const routerBoxById = {};
  let minNextRouterX = 48;

  model.routers.forEach((r, idx) => {
    const rOff = getOffset(`router:${r.id}`);
    const connSubBoxes = r.connectedSubnetIds.map((sid) => subnetBoxes[sid]).filter(Boolean);
    let idealCenterX =
      connSubBoxes.length > 0
        ? connSubBoxes.reduce((acc, b) => acc + b.x + b.w / 2, 0) / connSubBoxes.length
        : (totalVpcSpanW / (model.routers.length + 1)) * (idx + 1);

    const baseRx = Math.max(minNextRouterX, Math.round(idealCenterX - ROUTER_W / 2));
    minNextRouterX = baseRx + ROUTER_W + 36;

    const rx = Math.max(16, baseRx + rOff.dx);
    const ry = Math.max(90, routerRowY + rOff.dy);

    const rBox = {
      id: r.id,
      dragKey: `router:${r.id}`,
      x: rx,
      y: ry,
      w: ROUTER_W,
      h: ROUTER_H,
      router: r,
    };
    routerBoxes.push(rBox);
    routerBoxById[r.id] = rBox;
  });

  // 3. Position Tier 0: External WAN Banners Row (Dynamic responsive sizing, never clipped)
  const wanRowY = 26;
  const wanBoxes = [];
  const wanBoxById = {};
  const wanWidths = model.extNetworks.map((en) => {
    const nameLen = (en.name || en.id || '').length;
    const firstSub = en.subnetObjs?.[0];
    const subLen = ((firstSub?.cidr || '') + (firstSub?.gateway_ip || '')).length;
    return Math.max(380, Math.min(540, Math.max(nameLen * 9 + 170, subLen * 8.5 + 180)));
  });
  const routerRowCenterX =
    routerBoxes.length > 0
      ? routerBoxes.reduce((acc, rb) => acc + rb.x + rb.w / 2, 0) / routerBoxes.length
      : Math.max(totalVpcSpanW, minNextRouterX) / 2;
  const totalWansSpanW =
    wanWidths.reduce((sum, w) => sum + w, 0) + Math.max(0, model.extNetworks.length - 1) * 24;
  const wanStartX = Math.max(32, Math.round(routerRowCenterX - totalWansSpanW / 2));

  let runningWanX = wanStartX;
  model.extNetworks.forEach((en, idx) => {
    const w = wanWidths[idx];
    const wOff = getOffset(`wan:${en.id}`);
    const wx = Math.max(16, runningWanX + wOff.dx);
    const wy = Math.max(16, wanRowY + wOff.dy);
    runningWanX += w + 24;
    const wBox = {
      id: en.id,
      dragKey: `wan:${en.id}`,
      x: wx,
      y: wy,
      w,
      h: WAN_H,
      network: en,
    };
    wanBoxes.push(wBox);
    wanBoxById[en.id] = wBox;
  });

  // 4. Build Vertical Orthogonal Connectors (WAN -> Router, Router -> vSwitch, vSwitch -> VM)
  const edges = [];

  // [A] WAN Bottom -> Router Top
  routerBoxes.forEach((rb) => {
    const extId = rb.router.extNetId;
    const wb = extId ? wanBoxById[extId] || wanBoxes[0] : null;
    if (!wb) return;
    const x2 = rb.x + rb.w / 2;
    const y2 = rb.y;
    // Clamp WAN exit X within WAN banner bounds
    const x1 = Math.max(wb.x + 36, Math.min(wb.x + wb.w - 36, x2));
    const y1 = wb.y + wb.h;
    const midY = Math.round((y1 + y2) / 2);

    edges.push({
      id: `wan-${wb.id}-rtr-${rb.id}`,
      kind: 'wan-router',
      wanId: wb.id,
      routerId: rb.id,
      router: rb.router,
      wan: wb.network,
      x1,
      y1,
      x2,
      y2,
      midY,
      pillText: rb.router.extFixedIps[0] ? `WAN ${rb.router.extFixedIps[0]}` : 'WAN GW',
      color: '#0068FF',
      dashed: !rb.router.healthy,
    });
  });

  // [B] Router Bottom -> vSwitch Top
  routerBoxes.forEach((rb) => {
    const connSubs = rb.router.connectedSubnetIds
      .map((sid) => subnetBoxes[sid])
      .filter(Boolean);
    connSubs.forEach((sb, sIdx) => {
      const spreadOffset =
        connSubs.length > 1
          ? Math.round((sIdx - (connSubs.length - 1) / 2) * 28)
          : 0;
      const x1 = rb.x + rb.w / 2 + spreadOffset;
      const y1 = rb.y + rb.h;

      // Connect naturally towards the subnet top area
      const subCenterX = sb.x + sb.w / 2;
      const x2 = Math.round(Math.max(sb.x + 48, Math.min(sb.x + sb.w - 48, subCenterX + (x1 - subCenterX) * 0.35)));
      const y2 = sb.y;
      const midY = Math.round((y1 + y2) / 2);

      edges.push({
        id: `rtr-${rb.id}-sub-${sb.id}`,
        kind: 'router-subnet',
        routerId: rb.id,
        subnetId: sb.id,
        router: rb.router,
        subnet: sb.subnet,
        x1,
        y1,
        x2,
        y2,
        midY,
        pillText:
          sb.subnet.gatewayIp && sb.subnet.gatewayIp !== '-'
            ? `GW ${sb.subnet.gatewayIp}`
            : '',
        color: sb.subnet.accentIndex === 0 ? '#0068FF' : '#0284C7',
        dashed: false,
      });
    });
  });

  // [C] vSwitch Bottom -> VM Card Top (including SDN Ready guide for No-NIC VMs)
  vmBoxes.forEach((vb) => {
    const sb = subnetBoxes[vb.subnetId];
    if (!sb) return;
    const x2 = vb.x + vb.w / 2;
    const y2 = vb.y;
    const x1 = Math.max(sb.x + 28, Math.min(sb.x + sb.w - 28, x2));
    const y1 = sb.y + sb.h;
    const midY = Math.round((y1 + y2) / 2);

    const isNoNicPool = Boolean(sb.subnet.isUnattachedPool && !vb.vm.hasNic);
    const vmState = vb.vm.stateCategory; // 'active' | 'shutoff' | 'error'
    const strokeCol = isNoNicPool
      ? '#6366F1'
      : vmState === 'error'
        ? '#EF4444'
        : vmState === 'shutoff'
          ? '#94A3B8'
          : vb.accentIndex === 0
            ? '#0068FF'
            : '#0284C7';

    edges.push({
      id: `sub-${sb.id}-vm-${vb.id}`,
      kind: 'subnet-vm',
      subnetId: sb.id,
      vmId: vb.id,
      vm: vb.vm,
      subnet: sb.subnet,
      vmState,
      isNoNicPool,
      x1,
      y1,
      x2,
      y2,
      midY,
      pillText: isNoNicPool
        ? 'SDN READY'
        : vb.vm.ipInSubnet === 'DHCP (SDN)'
          ? 'SDN DHCP'
          : shortIp(vb.vm.ipInSubnet),
      color: strokeCol,
      dashed: isNoNicPool || vmState !== 'active',
    });
  });

  // Dynamic canvas bounds ensuring NO dragged item or edge gets clipped
  const allElementsXRight = [
    totalVpcSpanW,
    minNextRouterX + 48,
    ...wanBoxes.map((b) => b.x + b.w),
    ...routerBoxes.map((b) => b.x + b.w),
    ...vpcBoxes.map((b) => b.x + b.w),
    ...Object.values(subnetBoxes).map((b) => b.x + b.w),
    ...vmBoxes.map((b) => b.x + b.w),
    ...edges.map((e) => Math.max(e.x1, e.x2) + 30),
  ];
  const allElementsYBottom = [
    640,
    ...wanBoxes.map((b) => b.y + b.h),
    ...routerBoxes.map((b) => b.y + b.h),
    ...vpcBoxes.map((b) => b.y + b.h),
    ...Object.values(subnetBoxes).map((b) => b.y + b.h),
    ...vmBoxes.map((b) => b.y + b.h),
    ...edges.map((e) => Math.max(e.y1, e.y2) + 30),
  ];

  const canvasWidth = Math.max(...allElementsXRight) + 64;
  const canvasHeight = Math.max(...allElementsYBottom) + 72;

  return {
    width: canvasWidth,
    height: canvasHeight,
    wanBoxes,
    routerBoxes,
    vpcBoxes,
    subnetBoxes,
    vmBoxes,
    edges,
  };
}

/**
 * Smooth Cubic Bézier (S-Curve) Path & Exact Bernstein Midpoint Evaluator
 * Produces organic, fluid connections between entities that adapt smoothly when nodes are dragged.
 */
export function getSmoothConnectionGeometry(x1, y1, x2, y2, pillT = 0.54, offset = { dx: 0, dy: 0 }) {
  const offX = offset?.dx || 0;
  const offY = offset?.dy || 0;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const absDy = Math.abs(dy);
  const absDx = Math.abs(dx);

  // Smooth handle calculation: strictly bounded so vertical S-curves never flatten prematurely
  const handle = dy >= 0
    ? Math.max(36, Math.min(absDy * 0.65, 140))
    : Math.max(48, Math.min(140, absDy * 0.55 + absDx * 0.15));

  const dir = dy >= -18 ? 1 : -0.7;
  const cx1 = Math.round(x1 + offX);
  const cy1 = Math.round(y1 + handle * dir + offY);
  const cx2 = Math.round(x2 + offX);
  const cy2 = Math.round(y2 - handle * dir + offY);
  const d = `M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`;

  const mt = 1 - pillT;
  const pillCx = Math.round(
    mt * mt * mt * x1 +
    3 * mt * mt * pillT * cx1 +
    3 * mt * pillT * pillT * cx2 +
    pillT * pillT * pillT * x2
  );
  const pillCy = Math.round(
    mt * mt * mt * y1 +
    3 * mt * mt * pillT * cy1 +
    3 * mt * pillT * pillT * cy2 +
    pillT * pillT * pillT * y2
  );

  return { d, pillCx, pillCy };
}
