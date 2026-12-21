/** Center pane: graph view, ports table or the v4 diagram canvas. Extracted from Topology.jsx; props are the Topology locals it reads. */
import React from 'react';
import { Button, Empty, Space, Tag, Tooltip } from 'antd';
import { DragOutlined, GlobalOutlined, HolderOutlined, ZoomInOutlined, ZoomOutOutlined } from '@ant-design/icons';
import { t } from '@/core/i18n';

import TopologyGraphView from '../graph/TopologyGraphView';
import TopologyPortsTable from './TopologyPortsTable';
import { DEFAULT_VMS_PER_SUBNET } from '../model/topologyData';
import { activeShadowColor, getSmoothConnectionGeometry } from '../model/topologyLayout';
import { IsometricRouterGlyph, VmCardNode } from '../graph/TopologyNodes';

/* ---------------- Main Topology Page ---------------- */

export default function TopologyCenterPane({
  activeTrace,
  borderCol,
  canvasBg,
  canvasInnerRef,
  canvasViewportRef,
  cardBorder,
  data,
  draggingEdgeId,
  draggingKey,
  edgeOffsets,
  focusRouterId,
  geometry,
  handleAction,
  handleCanvasPointerDown,
  handleDeleteEdge,
  handleDropStencil,
  handleHoverVmNode,
  handleLeaveNode,
  handleOpenVmSdnModal,
  handleSelectElement,
  handleSelectVmNode,
  hideShutoff,
  hoveredEdgeId,
  isDark,
  isEmpty,
  model,
  onlyFip,
  openSdnConnectModal,
  projectId,
  sdnDraft,
  searchQuery,
  selectedItem,
  setHoveredEdgeId,
  setHoveredItem,
  setNodeOffsets,
  setZoom,
  showInstances,
  showLbs,
  startEdgeDrag,
  startNodeDrag,
  startSdnCableDrag,
  subText,
  surfaceBg,
  titleText,
  toggleSubnetCollapse,
  toggleSubnetExpand,
  viewMode,
  zoom,
  zoomRef,
}) {
  return (
    <>
      {/* ---------- CENTER PANE: SWITCHABLE BETWEEN GRAPH / DIAGRAM / PORTS ---------- */}
      {viewMode === 'ports' ? (
        <div style={{ flex: 1, overflow: 'auto', background: surfaceBg }}>
          <TopologyPortsTable
            ports={data?.ports || []}
            networks={data?.networks || []}
            subnets={data?.subnets || []}
            servers={data?.servers || []}
            routers={data?.routers || []}
            floatingIps={data?.floatingIps || []}
            loadbalancers={data?.loadbalancers || []}
            hideShutoff={hideShutoff}
            onlyFip={onlyFip}
            showLbs={showLbs}
            focusRouterId={focusRouterId}
            isDark={isDark}
            onSelectPort={(p) => handleSelectElement('port', p.id, { port: p })}
          />
        </div>
      ) : viewMode === 'graph' ? (
        <div
          style={{
            flex: 1,
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            minHeight: 740,
          }}
        >
          <TopologyGraphView
            model={model}
            projectId={projectId}
            selectedItem={selectedItem}
            onSelectItem={(kind, id, extra) => handleSelectElement(kind, id, extra)}
            onAction={handleAction}
            searchQuery={searchQuery}
            focusRouterId={focusRouterId}
            showInstances={showInstances}
            isDark={isDark}
            onOpenSdnModal={openSdnConnectModal}
            hideShutoff={hideShutoff}
            onlyFip={onlyFip}
            showLbs={showLbs}
            floatingIps={data?.floatingIps || []}
            securityGroups={data?.securityGroups || []}
            ports={data?.ports || []}
            subnets={data?.subnets || []}
            networks={data?.networks || []}
            containerRef={canvasViewportRef}
          />
        </div>
      ) : (
        /* ---------- LEGACY / ADVANCED VERTICAL TOP-TO-BOTTOM v4 CANVAS ---------- */
        <div
          ref={canvasViewportRef}
          onPointerDown={handleCanvasPointerDown}
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
          }}
          onDrop={handleDropStencil}
          style={{
            flex: 1,
            background: canvasBg,
            backgroundImage: isDark
              ? 'radial-gradient(#334155 1px, transparent 1px)'
              : 'radial-gradient(#CBD5E1 1.1px, transparent 1.1px)',
            backgroundSize: '24px 24px',
            overflow: 'auto',
            position: 'relative',
            padding: 16,
            cursor: draggingKey ? 'grabbing' : 'grab',
            userSelect: 'none',
          }}
        >
          {isEmpty ? (
            <div
              style={{
                height: 560,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Empty description={t('No network topology data in current project')} />
            </div>
          ) : (
            <div
              style={{
                position: 'relative',
                width: geometry.width * zoom,
                height: geometry.height * zoom,
                margin: '0 auto',
              }}
            >
              <div
                ref={canvasInnerRef}
                style={{
                  position: 'relative',
                  width: geometry.width,
                  height: geometry.height,
                  transform: `scale(${zoom})`,
                  transformOrigin: '0 0',
                }}
              >
                {/* Z-ORDER PASS 1: SOFT VPC CONTAINMENT ZONES */}
                {geometry.vpcBoxes.map((vb) => {
                  const vpc = vb.vpc;
                  return (
                    <div key={vb.id}>
                      <div
                        onClick={() => handleSelectElement('vpc', vpc.id)}
                        style={{
                          position: 'absolute',
                          left: vb.x,
                          top: vb.y,
                          width: vb.w,
                          height: vb.h,
                          borderRadius: 12,
                          background: isDark ? 'rgba(17, 24, 39, 0.7)' : 'rgba(255, 255, 255, 0.72)',
                          border: `1.5px dashed ${vpc.totalErrors > 0 ? '#FCA5A5' : '#CBD5E1'}`,
                          cursor: 'pointer',
                        }}
                      />
                      {/* Draggable VPC Header Pill */}
                      <div
                        data-draggable-node="true"
                        onPointerDown={(e) => startNodeDrag(e, vb.dragKey, () => handleSelectElement('vpc', vpc.id))}
                        style={{
                          position: 'absolute',
                          left: vb.x + 16,
                          top: vb.y - 13,
                          height: 26,
                          padding: '0 12px',
                          borderRadius: 6,
                          background: surfaceBg,
                          border: `1px solid ${cardBorder}`,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          fontSize: 13,
                          fontWeight: 700,
                          color: titleText,
                          cursor: draggingKey === vb.dragKey ? 'grabbing' : 'grab',
                          zIndex: 3,
                        }}
                      >
                        <span
                          style={{
                            width: 9,
                            height: 9,
                            borderRadius: '50%',
                            background: '#0068FF',
                          }}
                        />
                        <span>VPC: {vpc.name}</span>
                        {vpc.segId && (
                          <span className="font-mono" style={{ fontSize: 12, fontWeight: 500, color: subText }}>
                            ({vpc.segType?.toUpperCase()} {vpc.segId})
                          </span>
                        )}
                        <DragOutlined style={{ fontSize: 12, color: '#94A3B8' }} />
                      </div>
                    </div>
                  );
                })}

                {/* Z-ORDER PASS 2: SMOOTH CUBIC BÉZIER CONNECTORS, SDN CABLES & IP PILLS */}
                <svg
                  width={geometry.width}
                  height={geometry.height}
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    overflow: 'visible',
                    pointerEvents: 'none',
                    zIndex: sdnDraft ? 25 : 1,
                  }}
                >
                  {geometry.edges.map((edge) => {
                    const isTraced =
                      edge.kind === 'wan-router'
                        ? activeTrace.routerIds.has(edge.routerId) && activeTrace.wanIds.has(edge.wanId)
                        : edge.kind === 'router-subnet'
                          ? activeTrace.routerIds.has(edge.routerId) && activeTrace.subnetIds.has(edge.subnetId)
                          : activeTrace.subnetIds.has(edge.subnetId) &&
                            (activeTrace.vmIds.size === 0 || activeTrace.vmIds.has(edge.vmId));

                    const pillRatio = edge.kind === 'subnet-vm' ? 0.6 : 0.5;
                    const edgeOffset = edgeOffsets[edge.id] || { dx: 0, dy: 0 };
                    const { d, pillCx, pillCy } = getSmoothConnectionGeometry(
                      edge.x1,
                      edge.y1,
                      edge.x2,
                      edge.y2,
                      pillRatio,
                      edgeOffset
                    );
                    const strokeColor = edge.isNoNicPool
                      ? '#6366F1'
                      : edge.vmState === 'error'
                        ? '#EF4444'
                        : edge.vmState === 'shutoff'
                          ? '#94A3B8'
                          : isTraced
                            ? '#0068FF'
                            : edge.color;

                    const pillW = Math.max(58, edge.pillText.length * 7.6 + 16);
                    const pillX = Math.round(pillCx - pillW / 2);
                    const pillY = Math.round(pillCy - 10);

                    const isHovered = hoveredEdgeId === edge.id;
                    const isSelected = selectedItem?.kind === 'edge' && selectedItem?.id === edge.id;

                    return (
                      <g
                        key={edge.id}
                        style={{ pointerEvents: 'auto', cursor: draggingEdgeId === edge.id ? 'grabbing' : 'grab' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelectElement('edge', edge.id, { edge });
                        }}
                        onMouseEnter={() => setHoveredEdgeId(edge.id)}
                        onMouseLeave={() => setHoveredEdgeId(null)}
                      >
                        {/* Hit-test invisible wide stroke for effortless mouse hover & click and drag-to-curve */}
                        <path
                          d={d}
                          fill="none"
                          stroke="transparent"
                          strokeWidth={22}
                          strokeLinecap="round"
                          style={{ cursor: draggingEdgeId === edge.id ? 'grabbing' : 'grab' }}
                          onPointerDown={(e) =>
                            startEdgeDrag(e, edge.id, () => handleSelectElement('edge', edge.id, { edge }))
                          }
                        />

                        {/* Glow highlight when hovered, selected or traced */}
                        {(isHovered || isSelected || (isTraced && edge.vmState !== 'shutoff')) && (
                          <path
                            d={d}
                            fill="none"
                            stroke={
                              isHovered
                                ? '#EF4444'
                                : isSelected
                                  ? '#0068FF'
                                  : edge.vmState === 'error'
                                    ? '#EF4444'
                                    : '#0068FF'
                            }
                            strokeWidth={isHovered || isSelected ? 8 : 10}
                            strokeOpacity={isHovered ? 0.28 : isSelected ? 0.35 : 0.14}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}
                        <path
                          d={d}
                          fill="none"
                          stroke={isHovered ? '#EF4444' : isSelected ? '#0068FF' : strokeColor}
                          strokeWidth={isSelected || isTraced ? 2.8 : 2.1}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeDasharray={edge.dashed ? '6,4' : undefined}
                        />
                        <circle
                          cx={edge.x1}
                          cy={edge.y1}
                          r={4.5}
                          fill="#FFFFFF"
                          stroke={isHovered ? '#EF4444' : strokeColor}
                          strokeWidth={2}
                        />
                        <circle
                          cx={edge.x2}
                          cy={edge.y2}
                          r={4.5}
                          fill="#FFFFFF"
                          stroke={isHovered ? '#EF4444' : strokeColor}
                          strokeWidth={2}
                        />
                        {edge.pillText && (
                          <g
                            transform={`translate(${pillX}, ${pillY})`}
                            style={{ cursor: draggingEdgeId === edge.id ? 'grabbing' : 'grab' }}
                            onPointerDown={(e) =>
                              startEdgeDrag(e, edge.id, () => handleSelectElement('edge', edge.id, { edge }))
                            }
                          >
                            <title>{t('Drag connection line or pill to curve')}</title>
                            <rect
                              x={0}
                              y={0}
                              width={pillW}
                              height={20}
                              rx={10}
                              fill={
                                isHovered
                                  ? '#FEF2F2'
                                  : isSelected
                                    ? '#EFF6FF'
                                    : edge.isNoNicPool
                                      ? '#EEF2FF'
                                      : edge.vmState === 'error'
                                        ? '#FEF2F2'
                                        : edge.vmState === 'shutoff'
                                          ? '#F8FAFC'
                                          : isTraced
                                            ? '#EFF6FF'
                                            : '#FFFFFF'
                              }
                              stroke={isHovered ? '#EF4444' : isSelected ? '#0068FF' : strokeColor}
                              strokeWidth={isSelected ? 1.8 : 1.2}
                            />
                            <text
                              x={pillW / 2}
                              y={14}
                              fontFamily="'JetBrains Mono', monospace"
                              fontSize={11.5}
                              fontWeight={700}
                              fill={
                                isHovered
                                  ? '#DC2626'
                                  : isSelected
                                    ? '#0052CC'
                                    : edge.isNoNicPool
                                      ? '#4F46E5'
                                      : edge.vmState === 'error'
                                        ? '#DC2626'
                                        : edge.vmState === 'shutoff'
                                          ? '#475569'
                                          : '#0052CC'
                              }
                              textAnchor="middle"
                            >
                              {edge.pillText}
                            </text>
                          </g>
                        )}

                        {/* Floating Quick Delete Button [✕] when Hovered or Selected */}
                        {(isHovered || isSelected) && (
                          <g
                            transform={`translate(${edge.pillText ? pillX + pillW + 6 : Math.round(pillCx) - 10}, ${edge.pillText ? pillY : Math.round(pillCy) - 10})`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteEdge(edge);
                            }}
                            style={{ cursor: 'pointer' }}
                          >
                            <circle cx={10} cy={10} r={9.5} fill="#EF4444" stroke="#FFFFFF" strokeWidth={1.5} />
                            <text x={10} y={13.5} fontSize={11} fill="#FFFFFF" textAnchor="middle" fontWeight="bold">
                              ✕
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })}

                  {/* LIVE INTERACTIVE SDN CABLE DRAFT WHILE DRAGGING */}
                  {sdnDraft &&
                    (() => {
                      const { d, pillCx, pillCy } = getSmoothConnectionGeometry(
                        sdnDraft.x1,
                        sdnDraft.y1,
                        sdnDraft.x2,
                        sdnDraft.y2,
                        0.5
                      );
                      const hasSnap = Boolean(sdnDraft.targetId);
                      const draftColor = hasSnap ? '#10B981' : '#0068FF';
                      const labelText = hasSnap ? `SDN → ${sdnDraft.targetName}` : t('Drop on target to connect SDN');
                      const lW = Math.max(120, labelText.length * 7.2 + 20);
                      return (
                        <g>
                          <path
                            d={d}
                            fill="none"
                            stroke={draftColor}
                            strokeWidth={9}
                            strokeOpacity={0.18}
                            strokeLinecap="round"
                          />
                          <path
                            d={d}
                            fill="none"
                            stroke={draftColor}
                            strokeWidth={2.8}
                            strokeDasharray="7,4"
                            strokeLinecap="round"
                          />
                          <circle
                            cx={sdnDraft.x1}
                            cy={sdnDraft.y1}
                            r={6}
                            fill="#FFFFFF"
                            stroke={draftColor}
                            strokeWidth={2.5}
                          />
                          <circle
                            cx={sdnDraft.x2}
                            cy={sdnDraft.y2}
                            r={6.5}
                            fill={draftColor}
                            stroke="#FFFFFF"
                            strokeWidth={2}
                          />
                          <g transform={`translate(${Math.round(pillCx - lW / 2)}, ${Math.round(pillCy - 12)})`}>
                            <rect
                              x={0}
                              y={0}
                              width={lW}
                              height={24}
                              rx={12}
                              fill={hasSnap ? '#ECFDF5' : '#EFF6FF'}
                              stroke={draftColor}
                              strokeWidth={1.5}
                            />
                            <text
                              x={lW / 2}
                              y={16}
                              fontFamily="'JetBrains Mono', monospace"
                              fontSize={11.5}
                              fontWeight={700}
                              fill={hasSnap ? '#059669' : '#0052CC'}
                              textAnchor="middle"
                            >
                              {labelText}
                            </text>
                          </g>
                        </g>
                      );
                    })()}
                </svg>

                {/* Z-ORDER PASS 3: TIER 0 — EXTERNAL WAN BANNERS (Top Row) */}
                {geometry.wanBoxes.map((wb) => {
                  const net = wb.network;
                  const isSel = selectedItem?.kind === 'wan' && selectedItem?.id === net.id;
                  const isTraced = activeTrace.wanIds.has(net.id);
                  const firstSub = net.subnetObjs?.[0];
                  const gwCount = model.allRouters.filter((r) => r.extNetId === net.id).length;

                  return (
                    <div
                      key={wb.id}
                      data-draggable-node="true"
                      onPointerDown={(e) => startNodeDrag(e, wb.dragKey, () => handleSelectElement('wan', net.id))}
                      onMouseEnter={() => setHoveredItem({ kind: 'wan', id: net.id })}
                      onMouseLeave={() => setHoveredItem(null)}
                      style={{
                        position: 'absolute',
                        left: wb.x,
                        top: wb.y,
                        width: wb.w,
                        height: wb.h,
                        minHeight: 74,
                        borderRadius: 10,
                        background: isDark
                          ? '#1E293B'
                          : 'linear-gradient(135deg, #F0F7FF 0%, #FFFFFF 60%, #EFF6FF 100%)',
                        border: `${isSel || isTraced ? 2 : 1.6}px solid ${isSel || isTraced ? '#0068FF' : '#93C5FD'}`,
                        boxShadow:
                          draggingKey === wb.dragKey || isSel
                            ? `0 6px 14px ${activeShadowColor}`
                            : '0 2px 6px rgba(15, 23, 42, 0.04)',
                        padding: '10px 14px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'center',
                        gap: 5,
                        cursor: draggingKey === wb.dragKey ? 'grabbing' : 'grab',
                        zIndex: draggingKey === wb.dragKey ? 20 : 2,
                        boxSizing: 'border-box',
                      }}
                    >
                      {/* Row 1: Icon + Tag + Bold Network Name + Gateway Badge + Drag Handle */}
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                          <div
                            style={{
                              width: 28,
                              height: 28,
                              borderRadius: 7,
                              background: '#0068FF',
                              color: '#FFFFFF',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: 15,
                              flexShrink: 0,
                            }}
                          >
                            <GlobalOutlined />
                          </div>
                          <Tag
                            color="blue"
                            style={{
                              fontSize: 10.5,
                              fontWeight: 800,
                              lineHeight: '18px',
                              margin: 0,
                              padding: '0 5px',
                              borderRadius: 4,
                            }}
                          >
                            WAN
                          </Tag>
                          <div
                            style={{
                              fontSize: 14,
                              fontWeight: 700,
                              color: titleText,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={net.name || net.id}
                          >
                            {net.name || net.id}
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                          <Tag
                            color={gwCount > 0 ? 'cyan' : 'default'}
                            style={{
                              margin: 0,
                              fontSize: 10.5,
                              fontWeight: 600,
                              borderRadius: 4,
                              padding: '0 6px',
                              lineHeight: '18px',
                            }}
                          >
                            {gwCount} {gwCount === 1 ? t('Router') : t('Routers')}
                          </Tag>
                          <HolderOutlined style={{ color: '#94A3B8', fontSize: 13 }} />
                        </div>
                      </div>

                      {/* Row 2: Monospace CIDR + Gateway IP with ample padding */}
                      <div
                        className="font-mono"
                        style={{
                          fontSize: 11.5,
                          color: subText,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          paddingLeft: 36,
                        }}
                      >
                        <span>
                          CIDR: <strong style={{ color: '#0052CC', fontWeight: 700 }}>{firstSub?.cidr || '-'}</strong>
                        </span>
                        <span style={{ color: '#CBD5E1' }}>·</span>
                        <span>
                          GW:{' '}
                          <strong style={{ color: '#0052CC', fontWeight: 700 }}>{firstSub?.gateway_ip || '-'}</strong>
                        </span>
                      </div>
                    </div>
                  );
                })}

                {/* Z-ORDER PASS 4    {/* Z-ORDER PASS 4    {/* Z-ORDER PASS 4: TIER 1 — VIRTUAL ROUTER APPLIANCE CARDS */}
                {geometry.routerBoxes.map((rb) => {
                  const r = rb.router;
                  const isSel = selectedItem?.kind === 'router' && selectedItem?.id === r.id;
                  const isTraced = activeTrace.routerIds.has(r.id);

                  return (
                    <div
                      key={rb.id}
                      data-draggable-node="true"
                      onPointerDown={(e) => startNodeDrag(e, rb.dragKey, () => handleSelectElement('router', r.id))}
                      onMouseEnter={() => setHoveredItem({ kind: 'router', id: r.id })}
                      onMouseLeave={() => setHoveredItem(null)}
                      style={{
                        position: 'absolute',
                        left: rb.x,
                        top: rb.y,
                        width: rb.w,
                        height: rb.h,
                        borderRadius: 10,
                        background: surfaceBg,
                        border: `${isSel || isTraced ? 2.5 : 1.5}px solid ${
                          r.isError ? '#EF4444' : isSel || isTraced ? '#0068FF' : cardBorder
                        }`,
                        boxShadow:
                          draggingKey === rb.dragKey || isSel
                            ? `0 6px 14px ${activeShadowColor}`
                            : '0 2px 6px rgba(15, 23, 42, 0.04)',
                        padding: 3,
                        cursor: draggingKey === rb.dragKey ? 'grabbing' : 'grab',
                        zIndex: draggingKey === rb.dragKey ? 20 : 3,
                      }}
                    >
                      {/* Router Header Strip */}
                      <div
                        style={{
                          height: 25,
                          borderRadius: 7,
                          background:
                            isSel || isTraced
                              ? isDark
                                ? 'rgba(0, 104, 255, 0.25)'
                                : '#EFF6FF'
                              : isDark
                                ? '#1E293B'
                                : '#F8FAFC',
                          padding: '0 10px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                        }}
                      >
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            color: isSel || isTraced ? '#0052CC' : '#475569',
                          }}
                        >
                          VIRTUAL ROUTER
                        </span>
                        <span
                          style={{
                            fontSize: 10.5,
                            fontWeight: 700,
                            padding: '1px 6px',
                            borderRadius: 4,
                            background: r.isError ? '#FEF2F2' : '#ECFDF5',
                            color: r.isError ? '#DC2626' : '#059669',
                          }}
                        >
                          {r.status}
                        </span>
                      </div>

                      {/* Router Body with 3D Isometric Cylinder Icon */}
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          padding: '6px 10px',
                        }}
                      >
                        <IsometricRouterGlyph active={isSel || isTraced || r.healthy} />
                        <div style={{ overflow: 'hidden', flex: 1 }}>
                          <div
                            style={{
                              fontSize: 15,
                              fontWeight: 700,
                              color: titleText,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                            title={r.name}
                          >
                            {r.name}
                          </div>
                          <div
                            className="font-mono"
                            style={{
                              fontSize: 12,
                              fontWeight: 600,
                              color: '#0052CC',
                              marginTop: 1,
                            }}
                          >
                            SNAT: {r.extFixedIps[0] || '-'}
                          </div>
                          <div
                            style={{
                              fontSize: 12,
                              fontWeight: 500,
                              color: subText,
                            }}
                          >
                            {r.connectedSubnetIds.length} {t('Subnets Connected')}
                          </div>
                        </div>
                      </div>

                      {/* Router Bottom SDN Port Handle (Drag to connect Subnet) */}
                      <Tooltip title={t('Drag to connect Router to Subnet (SDN)')}>
                        <div
                          data-sdn-port="true"
                          onPointerDown={(e) =>
                            startSdnCableDrag(e, {
                              sourceKind: 'router',
                              sourceId: r.id,
                              sourceName: r.name,
                              x1: rb.x + rb.w / 2,
                              y1: rb.y + rb.h,
                            })
                          }
                          style={{
                            position: 'absolute',
                            left: '50%',
                            bottom: -8,
                            transform: 'translateX(-50%)',
                            width: 16,
                            height: 16,
                            borderRadius: '50%',
                            background: '#0068FF',
                            border: '2px solid #FFFFFF',
                            boxShadow: '0 2px 5px rgba(0, 104, 255, 0.35)',
                            cursor: 'crosshair',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#FFFFFF',
                            fontSize: 10,
                            fontWeight: 700,
                            zIndex: 10,
                          }}
                        >
                          +
                        </div>
                      </Tooltip>
                    </div>
                  );
                })}

                {/* Z-ORDER PASS 5: TIER 2 — VIRTUAL SWITCH (SUBNET) FACEPLATES */}
                {Object.values(geometry.subnetBoxes).map((sb) => {
                  const sub = sb.subnet;
                  const isSel = selectedItem?.kind === 'subnet' && selectedItem?.id === sub.id;
                  const isTraced = activeTrace.subnetIds.has(sub.id);
                  const isSdnDropTarget = sdnDraft && sdnDraft.targetKind === 'subnet' && sdnDraft.targetId === sub.id;
                  const accentColor = sub.isUnattachedPool ? '#6366F1' : sub.accentIndex === 0 ? '#0068FF' : '#0284C7';
                  const tagBg = sub.isUnattachedPool ? '#EEF2FF' : sub.accentIndex === 0 ? '#EFF6FF' : '#F0F9FF';

                  // Build RJ45 port bay LEDs (first LED = GW, next LEDs = VMs)
                  const portLeds = [
                    { id: 'gw', color: accentColor },
                    ...sub.vms.slice(0, 4).map((v) => ({
                      id: v.id,
                      color: v.isError ? '#EF4444' : v.isShutoff ? '#94A3B8' : '#10B981',
                    })),
                  ];
                  while (portLeds.length < 5) {
                    portLeds.push({ id: `empty-${portLeds.length}`, color: '#E2E8F0' });
                  }

                  return (
                    <React.Fragment key={sb.id}>
                      <div
                        data-draggable-node="true"
                        onPointerDown={(e) => startNodeDrag(e, sb.dragKey, () => handleSelectElement('subnet', sub.id))}
                        onMouseEnter={() => setHoveredItem({ kind: 'subnet', id: sub.id })}
                        onMouseLeave={() => setHoveredItem(null)}
                        style={{
                          position: 'absolute',
                          left: sb.x,
                          top: sb.y,
                          width: sb.w,
                          height: sb.h,
                          borderRadius: 9,
                          background: isSdnDropTarget ? (isDark ? 'rgba(16, 185, 129, 0.2)' : '#ECFDF5') : surfaceBg,
                          border: `${
                            isSdnDropTarget || isSel || isTraced ? 2.2 : 1.6
                          }px ${sub.isUnattachedPool ? 'dashed' : 'solid'} ${
                            isSdnDropTarget
                              ? '#10B981'
                              : sub.errorVmCount > 0
                                ? '#EF4444'
                                : isSel || isTraced
                                  ? accentColor
                                  : sub.isUnattachedPool
                                    ? '#818CF8'
                                    : sub.accentIndex === 0
                                      ? '#60A5FA'
                                      : '#38BDF8'
                          }`,
                          borderLeft: `8px solid ${isSdnDropTarget ? '#10B981' : accentColor}`,
                          boxShadow: isSdnDropTarget
                            ? '0 0 0 4px rgba(16, 185, 129, 0.2)'
                            : draggingKey === sb.dragKey || isSel
                              ? `0 6px 14px ${activeShadowColor}`
                              : '0 2px 6px rgba(15, 23, 42, 0.04)',
                          padding: '0 10px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          cursor: draggingKey === sb.dragKey ? 'grabbing' : 'grab',
                          zIndex: draggingKey === sb.dragKey ? 20 : 3,
                        }}
                      >
                        {/* Left: vSW Tag + Subnet Name + CIDR + GW */}
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            style={{
                              width: 56,
                              height: 36,
                              borderRadius: 6,
                              background: tagBg,
                              border: `1px solid ${
                                sub.isUnattachedPool ? '#C7D2FE' : sub.accentIndex === 0 ? '#BFDBFE' : '#BAE6FD'
                              }`,
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            <span
                              className="font-mono"
                              style={{
                                fontSize: 10.5,
                                fontWeight: 700,
                                color: sub.isUnattachedPool ? '#4F46E5' : sub.accentIndex === 0 ? '#0052CC' : '#0369A1',
                                lineHeight: 1.1,
                              }}
                            >
                              {sub.code}
                            </span>
                            <span
                              style={{
                                fontSize: 9.5,
                                fontWeight: 600,
                                color: accentColor,
                                lineHeight: 1.1,
                              }}
                            >
                              {sub.isUnattachedPool ? 'SDN BUS' : 'SUBNET'}
                            </span>
                          </div>

                          <div style={{ overflow: 'hidden' }}>
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 8,
                              }}
                            >
                              <span
                                style={{
                                  fontSize: 15,
                                  fontWeight: 700,
                                  color: titleText,
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  maxWidth: 150,
                                }}
                                title={sub.name}
                              >
                                {sub.name}
                              </span>
                              {sub.cidr && sub.cidr !== '-' && (
                                <span
                                  className="font-mono"
                                  style={{
                                    fontSize: 12,
                                    fontWeight: 700,
                                    padding: '1px 7px',
                                    borderRadius: 5,
                                    background: tagBg,
                                    border: `1px solid ${
                                      sub.isUnattachedPool ? '#C7D2FE' : sub.accentIndex === 0 ? '#93C5FD' : '#7DD3FC'
                                    }`,
                                    color: sub.isUnattachedPool
                                      ? '#4F46E5'
                                      : sub.accentIndex === 0
                                        ? '#0052CC'
                                        : '#0369A1',
                                  }}
                                >
                                  {sub.cidr}
                                </span>
                              )}
                            </div>
                            <div
                              style={{
                                fontSize: 12,
                                fontWeight: 500,
                                color: subText,
                                marginTop: 2,
                              }}
                            >
                              {sub.isUnattachedPool ? (
                                <span>{t('Drag VM SDN port to any Subnet to attach NIC')}</span>
                              ) : (
                                <>
                                  GW:{' '}
                                  <span className="font-mono" style={{ fontWeight: 600, color: titleText }}>
                                    {sub.gatewayIp}
                                  </span>
                                  {'  ·  '}
                                  {sub.dhcpEnabled ? 'DHCP On' : 'DHCP Off'}
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Right: Light-Mode RJ45 Port Bay + Fold Toggle */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <div
                            style={{
                              padding: '4px 8px',
                              borderRadius: 6,
                              background: isDark ? '#1E293B' : '#F8FAFC',
                              border: `1px solid ${borderCol}`,
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 4,
                              }}
                            >
                              {portLeds.map((led) => (
                                <span
                                  key={led.id}
                                  style={{
                                    width: 12,
                                    height: 8,
                                    borderRadius: 2,
                                    background: led.color,
                                  }}
                                />
                              ))}
                              <span
                                className="font-mono"
                                style={{
                                  fontSize: 11,
                                  fontWeight: 700,
                                  marginLeft: 4,
                                  color: sub.errorVmCount > 0 ? '#DC2626' : '#059669',
                                }}
                              >
                                {sub.activeVmCount} UP
                                {sub.shutoffVmCount > 0 ? ` · ${sub.shutoffVmCount} OFF` : ''}
                              </span>
                            </div>
                          </div>

                          <Button
                            type="text"
                            size="small"
                            aria-label={sb.isCollapsed ? t('Expand VMs') : t('Fold VMs')}
                            aria-expanded={!sb.isCollapsed}
                            onClick={(e) => toggleSubnetCollapse(sub.id, e)}
                            title={sb.isCollapsed ? t('Expand VMs') : t('Fold VMs')}
                            style={{
                              padding: '0 4px',
                              fontWeight: 700,
                              color: accentColor,
                            }}
                          >
                            {sb.isCollapsed ? `▸ (${sub.vms.length})` : '▾'}
                          </Button>
                        </div>

                        {/* Subnet Bottom SDN Port Handle (Drag to connect VM) */}
                        {!sub.isUnattachedPool && (
                          <Tooltip title={t('Drag to connect Subnet to VM or Router (SDN)')}>
                            <div
                              role="button"
                              tabIndex={0}
                              aria-label={`${t('Connect Subnet')} ${sub.name} (SDN)`}
                              data-sdn-port="true"
                              onPointerDown={(e) =>
                                startSdnCableDrag(e, {
                                  sourceKind: 'subnet',
                                  sourceId: sub.id,
                                  sourceName: sub.name,
                                  x1: sb.x + sb.w / 2,
                                  y1: sb.y + sb.h,
                                })
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  openSdnConnectModal({
                                    linkKind: 'vm-subnet',
                                    subnetId: sub.id,
                                  });
                                }
                              }}
                              style={{
                                position: 'absolute',
                                left: '50%',
                                bottom: -8,
                                transform: 'translateX(-50%)',
                                width: 16,
                                height: 16,
                                borderRadius: '50%',
                                background: accentColor,
                                border: '2px solid #FFFFFF',
                                boxShadow: '0 2px 5px rgba(0, 104, 255, 0.3)',
                                cursor: 'crosshair',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                color: '#FFFFFF',
                                fontSize: 10,
                                fontWeight: 700,
                                zIndex: 10,
                              }}
                            >
                              +
                            </div>
                          </Tooltip>
                        )}
                      </div>

                      {/* Optional "+N more VMs" Expand/Collapse Pill below VM rows */}
                      {!sb.isCollapsed &&
                        (sb.hiddenCount > 0 || (sb.isExpanded && sub.vms.length > DEFAULT_VMS_PER_SUBNET)) && (
                          <div
                            role="button"
                            tabIndex={0}
                            aria-expanded={sb.isExpanded}
                            onClick={(e) => toggleSubnetExpand(sub.id, e)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                toggleSubnetExpand(sub.id, e);
                              }
                            }}
                            style={{
                              position: 'absolute',
                              left: sb.x + 80,
                              top: sb.foldBarY,
                              width: sb.w - 160,
                              height: 28,
                              borderRadius: 14,
                              background: surfaceBg,
                              border: '1px dashed #60A5FA',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: 12.5,
                              fontWeight: 600,
                              color: '#0068FF',
                              cursor: 'pointer',
                              zIndex: 4,
                            }}
                          >
                            {sb.isExpanded
                              ? `▲ ${t('Collapse extra VMs')} (${DEFAULT_VMS_PER_SUBNET}/${sub.vms.length})`
                              : `+ ${sb.hiddenCount} ${t('more instances')} · ${t('Click to Expand')} ▾`}
                          </div>
                        )}
                    </React.Fragment>
                  );
                })}

                {/* Z-ORDER PASS 6: TIER 3 — MEMOIZED COMPUTE VM APPLIANCE CARDS */}
                {geometry.vmBoxes.map((vb) => {
                  const vmId = vb.vm.id;
                  const isSel = selectedItem?.kind === 'vm' && selectedItem?.id === vmId;
                  const isTraced = activeTrace.vmIds.has(vmId);
                  const isSdnDropTarget = Boolean(
                    sdnDraft && sdnDraft.targetKind === 'vm' && sdnDraft.targetId === vmId
                  );
                  const isDragging = draggingKey === vb.dragKey;

                  return (
                    <VmCardNode
                      key={vb.key}
                      vb={vb}
                      isSel={isSel}
                      isTraced={isTraced}
                      isSdnDropTarget={isSdnDropTarget}
                      isDragging={isDragging}
                      isDark={isDark}
                      surfaceBg={surfaceBg}
                      cardBorder={cardBorder}
                      titleText={titleText}
                      subText={subText}
                      onStartNodeDrag={startNodeDrag}
                      onSelectVm={handleSelectVmNode}
                      onHoverVm={handleHoverVmNode}
                      onLeaveVm={handleLeaveNode}
                      onStartSdnCableDrag={startSdnCableDrag}
                      onOpenVmSdnModal={handleOpenVmSdnModal}
                    />
                  );
                })}
              </div>
            </div>
          )}

          {/* FLOATING BOTTOM ZOOM & LEGEND BAR */}
          <div
            style={{
              position: 'sticky',
              bottom: 12,
              left: '50%',
              transform: 'translateX(-50%)',
              width: 'fit-content',
              margin: '16px auto 0 auto',
              padding: '6px 16px',
              borderRadius: 22,
              background: surfaceBg,
              border: `1px solid ${cardBorder}`,
              boxShadow: '0 4px 12px rgba(15, 23, 42, 0.06)',
              display: 'flex',
              alignItems: 'center',
              gap: 14,
              zIndex: 10,
            }}
          >
            <Space size={6}>
              <Button
                type="text"
                size="small"
                aria-label={t('Zoom Out')}
                icon={<ZoomOutOutlined />}
                onClick={() => {
                  const next = Math.max(0.35, Number((zoom - 0.1).toFixed(2)));
                  zoomRef.current = next;
                  setZoom(next);
                }}
              />
              <Tooltip title={t('Use Mouse Wheel on canvas to zoom smoothly')}>
                <span
                  className="font-mono"
                  style={{
                    fontSize: 12.5,
                    fontWeight: 700,
                    minWidth: 48,
                    textAlign: 'center',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {Math.round(zoom * 100)}%
                </span>
              </Tooltip>
              <Button
                type="text"
                size="small"
                aria-label={t('Zoom In')}
                icon={<ZoomInOutlined />}
                onClick={() => {
                  const next = Math.min(2.2, Number((zoom + 0.1).toFixed(2)));
                  zoomRef.current = next;
                  setZoom(next);
                }}
              />
              <Button
                type="link"
                size="small"
                onClick={() => {
                  zoomRef.current = 1;
                  setZoom(1);
                  setNodeOffsets({});
                }}
                style={{ fontWeight: 600, fontSize: 12.5 }}
              >
                {t('Fit / Reset')}
              </Button>
            </Space>

            <div style={{ width: 1, height: 18, background: borderCol }} />

            <Space size={14} style={{ fontSize: 12.5, fontWeight: 500, color: titleText }}>
              <span>
                <span
                  style={{
                    display: 'inline-block',
                    width: 9,
                    height: 9,
                    borderRadius: '50%',
                    background: '#10B981',
                    marginRight: 6,
                  }}
                />
                {t('Active')} ({model.stats.activeInstances})
              </span>
              <span>
                <span
                  style={{
                    display: 'inline-block',
                    width: 9,
                    height: 9,
                    borderRadius: '50%',
                    background: '#94A3B8',
                    marginRight: 6,
                  }}
                />
                {t('Shutoff')} ({model.stats.shutoffInstances})
              </span>
              <span>
                <span
                  style={{
                    display: 'inline-block',
                    width: 9,
                    height: 9,
                    borderRadius: '50%',
                    background: '#EF4444',
                    marginRight: 6,
                  }}
                />
                {t('Error')} ({model.stats.totalErrors})
              </span>
            </Space>
          </div>
        </div>
      )}
    </>
  );
}
