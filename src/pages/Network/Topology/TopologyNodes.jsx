/** Canvas glyphs and node cards (router glyph, stencil icons, VM card + quick popover). */
import React from 'react';
import {
  Popover,
  Tooltip,
  } from 'antd';
import { Link } from 'react-router-dom';
import Status from '@/components/Status';
import { t } from '@/core/i18n';

import {
  activeShadowColor,
  } from './topologyLayout';

/* ---------------- Sangfor 3D Isometric Cylindrical Router Icon ---------------- */
export const IsometricRouterGlyph = ({ active = true }) => (
  <svg width="46" height="42" viewBox="0 0 52 46" fill="none">
    <defs>
      <linearGradient id="rtrTopActive" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#2580FF" />
        <stop offset="100%" stopColor="#0052CC" />
      </linearGradient>
    </defs>
    <path
      d="M 4 16 V 32 C 4 37.5 13.8 42 26 42 C 38.2 42 48 37.5 48 32 V 16"
      fill={active ? '#0052CC' : '#475569'}
    />
    <ellipse
      cx="26"
      cy="16"
      rx="22"
      ry="10"
      fill={active ? 'url(#rtrTopActive)' : '#64748B'}
      stroke={active ? '#93C5FD' : '#CBD5E1'}
      strokeWidth="1"
    />
    <path
      d="M 16 16 L 36 16 M 26 10 L 26 22 M 32 13 L 36 16 L 32 19 M 20 13 L 16 16 L 20 19"
      stroke="#FFFFFF"
      strokeWidth="1.6"
      strokeLinecap="round"
      fill="none"
    />
    <circle cx="18" cy="32" r="2" fill="#34D399" />
    <circle cx="26" cy="33" r="2" fill="#93C5FD" />
    <circle cx="34" cy="32" r="2" fill="#34D399" />
  </svg>
);

/* ---------------- High-Fidelity Custom Vector Stencil Icons ---------------- */
export const StencilVectorIcon = ({ kind, size = 32 }) => {
  if (kind === 'router') {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
        <rect width="36" height="36" rx="7" fill="#EFF6FF" stroke="#93C5FD" strokeWidth="1" />
        <ellipse cx="18" cy="12" rx="11" ry="5.5" fill="#0068FF" stroke="#93C5FD" strokeWidth="0.8" />
        <path d="M 7 12 V 22 C 7 25 12 28 18 28 C 24 28 29 25 29 22 V 12" fill="#0052CC" />
        <circle cx="12" cy="22" r="1.5" fill="#34D399" />
        <circle cx="18" cy="23" r="1.5" fill="#93C5FD" />
        <circle cx="24" cy="22" r="1.5" fill="#34D399" />
      </svg>
    );
  }
  if (kind === 'vpc') {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
        <rect width="36" height="36" rx="7" fill="#F0F9FF" stroke="#7DD3FC" strokeWidth="1" />
        <polygon points="18,17 29,22 18,27 7,22" fill="#0284C7" opacity="0.4" />
        <polygon points="18,9 29,14 18,19 7,14" fill="#38BDF8" stroke="#E0F2FE" strokeWidth="0.8" />
        <line x1="7" y1="14" x2="7" y2="22" stroke="#0284C7" strokeWidth="1.2" />
        <line x1="29" y1="14" x2="29" y2="22" stroke="#0284C7" strokeWidth="1.2" />
        <circle cx="18" cy="14" r="2.2" fill="#FFFFFF" />
      </svg>
    );
  }
  if (kind === 'subnet') {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
        <rect width="36" height="36" rx="7" fill="#F0F9FF" stroke="#7DD3FC" strokeWidth="1" />
        <rect x="6" y="11" width="24" height="13" rx="2.5" fill="#0284C7" stroke="#BAE6FD" strokeWidth="0.8" />
        <rect x="8" y="14" width="3" height="4" rx="0.8" fill="#FFFFFF" />
        <rect x="13" y="14" width="3" height="4" rx="0.8" fill="#FFFFFF" />
        <rect x="18" y="14" width="3" height="4" rx="0.8" fill="#FFFFFF" />
        <rect x="23" y="14" width="3" height="4" rx="0.8" fill="#FFFFFF" />
        <circle cx="10" cy="20.5" r="1" fill="#34D399" />
        <circle cx="15" cy="20.5" r="1" fill="#34D399" />
        <circle cx="20" cy="20.5" r="1" fill="#93C5FD" />
        <circle cx="25" cy="20.5" r="1" fill="#34D399" />
      </svg>
    );
  }
  if (kind === 'vm') {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
        <rect width="36" height="36" rx="7" fill="#ECFDF5" stroke="#6EE7B7" strokeWidth="1" />
        <rect x="6" y="9" width="24" height="7.5" rx="1.5" fill="#059669" />
        <rect x="6" y="19" width="24" height="7.5" rx="1.5" fill="#059669" />
        <line x1="8" y1="12.5" x2="18" y2="12.5" stroke="#FFFFFF" strokeWidth="1.2" strokeLinecap="round" opacity="0.8" />
        <line x1="8" y1="22.5" x2="18" y2="22.5" stroke="#FFFFFF" strokeWidth="1.2" strokeLinecap="round" opacity="0.8" />
        <circle cx="26" cy="12.5" r="1.5" fill="#ECFDF5" />
        <circle cx="26" cy="22.5" r="1.5" fill="#ECFDF5" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
      <rect width="36" height="36" rx="7" fill="#FAF5FF" stroke="#C4B5FD" strokeWidth="1" />
      <circle cx="18" cy="18" r="5" fill="#7C3AED" />
      <text x="18" y="20.5" fontSize="6.5" fill="#FFFFFF" textAnchor="middle" fontWeight="700">VIP</text>
      <line x1="18" y1="7" x2="18" y2="13" stroke="#7C3AED" strokeWidth="2" strokeLinecap="round" />
      <path d="M 14.5 20.5 Q 10 25, 10 29" stroke="#7C3AED" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      <circle cx="10" cy="29" r="1.8" fill="#7C3AED" />
      <path d="M 21.5 20.5 Q 26 25, 26 29" stroke="#7C3AED" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      <circle cx="26" cy="29" r="1.8" fill="#7C3AED" />
    </svg>
  );
};

/* ---------------- Popover Preview (Memoized for Lazy Hover Mounting) ---------------- */
export const VmQuickPopover = React.memo(({ vm, subnetName }) => (
  <div style={{ width: 290, fontSize: 13 }}>
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 8,
      }}
    >
      <Link
        to={`/compute/instance/detail/${vm.id}`}
        style={{ fontWeight: 700, fontSize: 14, color: '#0068FF' }}
      >
        {vm.name}
      </Link>
      <Status status={String(vm.status)} />
    </div>
    <div style={{ color: '#475569', fontSize: 12, lineHeight: 1.7 }}>
      <div>
        <b>{t('UUID')}:</b> <span className="font-mono">{vm.id.slice(0, 18)}…</span>
      </div>
      <div>
        <b>{t('Subnet')}:</b> {subnetName}
      </div>
      <div>
        <b>{t('Fixed IP')}:</b>{' '}
        <span className="font-mono" style={{ color: '#0F172A', fontWeight: 600 }}>
          {vm.fixedAddresses.length ? vm.fixedAddresses.join(', ') : '-'}
        </span>
      </div>
      {vm.floatingAddresses.length > 0 && (
        <div>
          <b>{t('Floating IP')}:</b>{' '}
          <span className="font-mono" style={{ color: '#059669', fontWeight: 700 }}>
            {vm.floatingAddresses.join(', ')}
          </span>
        </div>
      )}
      {vm.raw?.image_name && (
        <div>
          <b>{t('Image')}:</b> {vm.raw.image_name}
        </div>
      )}
    </div>
  </div>
));
VmQuickPopover.displayName = 'VmQuickPopover';

/* ---------------- Memoized Compute VM Card Node (Senior-Frontend Optimization) ---------------- */
export const VmCardNode = React.memo(
  ({
    vb,
    isSel,
    isTraced,
    isSdnDropTarget,
    isDragging,
    isDark,
    surfaceBg,
    cardBorder,
    titleText,
    subText,
    onStartNodeDrag,
    onSelectVm,
    onHoverVm,
    onLeaveVm,
    onStartSdnCableDrag,
    onOpenVmSdnModal,
  }) => {
    const vm = vb.vm;
    const stateCat = vm.stateCategory; // 'active' | 'shutoff' | 'error'
    const noNic = !vm.hasNic;

    const cardBg = isSdnDropTarget
      ? isDark
        ? 'rgba(16, 185, 129, 0.2)'
        : '#ECFDF5'
      : stateCat === 'error'
        ? isDark
          ? 'rgba(239, 68, 68, 0.16)'
          : '#FEF2F2'
        : stateCat === 'shutoff'
          ? isDark
            ? '#1E293B'
            : '#F8FAFC'
          : surfaceBg;

    const borderStroke = isSdnDropTarget
      ? '#10B981'
      : stateCat === 'error'
        ? '#EF4444'
        : isSel || isTraced || vm.isSearchMatch
          ? '#0068FF'
          : noNic
            ? '#6366F1'
            : stateCat === 'shutoff'
              ? '#94A3B8'
              : cardBorder;

    const iconBadgeBg =
      stateCat === 'error'
        ? '#FEE2E2'
        : stateCat === 'shutoff'
          ? '#E2E8F0'
          : noNic
            ? '#EEF2FF'
            : vb.accentIndex === 0
              ? '#EFF6FF'
              : '#F0F9FF';

    const rackColor =
      stateCat === 'error'
        ? '#EF4444'
        : stateCat === 'shutoff'
          ? '#64748B'
          : noNic
            ? '#6366F1'
            : vb.accentIndex === 0
              ? '#0068FF'
              : '#0284C7';

    return (
      <Popover
        placement="top"
        mouseEnterDelay={0.18}
        destroyOnHidden
        content={<VmQuickPopover vm={vm} subnetName={vb.subnetName} />}
      >
        <div
          role="button"
          tabIndex={0}
          aria-label={`${t('Instance')} ${vm.name} (${vm.status})`}
          aria-pressed={isSel}
          data-draggable-node="true"
          onPointerDown={(e) => onStartNodeDrag(e, vb.dragKey, () => onSelectVm(vm.id))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelectVm(vm.id);
            }
          }}
          onMouseEnter={() => onHoverVm(vm.id)}
          onMouseLeave={onLeaveVm}
          style={{
            position: 'absolute',
            left: vb.x,
            top: vb.y,
            width: vb.w,
            height: vb.h,
            borderRadius: 10,
            background: cardBg,
            border: `${isSdnDropTarget || isSel || stateCat === 'error' || noNic ? 2 : 1.5
              }px ${noNic ? 'dashed' : 'solid'} ${borderStroke}`,
            boxShadow: isSdnDropTarget
              ? '0 0 0 4px rgba(16, 185, 129, 0.2)'
              : isDragging || isSel
                ? `0 6px 14px ${activeShadowColor}`
                : '0 2px 5px rgba(15, 23, 42, 0.04)',
            padding: '10px 12px',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            cursor: isDragging ? 'grabbing' : 'grab',
            zIndex: isDragging ? 20 : 3,
          }}
        >
          {/* Top SDN Port Handle on VM Card (Drag to any Subnet to attach SDN NIC) */}
          <Tooltip
            title={
              noNic
                ? t('No NIC: Drag to any Subnet or click to connect SDN')
                : t('Drag to Subnet to attach additional SDN NIC')
            }
          >
            <div
              role="button"
              tabIndex={0}
              aria-label={`${t('Connect SDN NIC for')} ${vm.name}`}
              data-sdn-port="true"
              onPointerDown={(e) =>
                onStartSdnCableDrag(e, {
                  sourceKind: 'vm',
                  sourceId: vm.id,
                  sourceName: vm.name,
                  x1: vb.x + vb.w / 2,
                  y1: vb.y,
                })
              }
              onClick={(e) => {
                e.stopPropagation();
                onOpenVmSdnModal(vm.id);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  onOpenVmSdnModal(vm.id);
                }
              }}
              style={{
                position: 'absolute',
                left: '50%',
                top: -8,
                transform: 'translateX(-50%)',
                width: noNic ? 22 : 15,
                height: noNic ? 16 : 15,
                borderRadius: 8,
                background: noNic ? '#6366F1' : '#0068FF',
                border: '2px solid #FFFFFF',
                boxShadow: '0 2px 5px rgba(0, 104, 255, 0.3)',
                cursor: 'crosshair',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#FFFFFF',
                fontSize: 9.5,
                fontWeight: 700,
                zIndex: 10,
              }}
            >
              +
            </div>
          </Tooltip>

          {/* Server Blade Icon Box (v4 style) */}
          <div
            aria-hidden="true"
            style={{
              width: 42,
              height: 42,
              borderRadius: 8,
              background: iconBadgeBg,
              border: `1px solid ${stateCat === 'error'
                  ? '#FCA5A5'
                  : stateCat === 'shutoff'
                    ? '#CBD5E1'
                    : noNic
                      ? '#C7D2FE'
                      : '#BFDBFE'
                }`,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              flexShrink: 0,
            }}
          >
            <div
              style={{
                width: 26,
                height: 8,
                borderRadius: 2,
                background: rackColor,
                position: 'relative',
              }}
            />
            <div
              style={{
                width: 26,
                height: 8,
                borderRadius: 2,
                background: rackColor,
                position: 'relative',
              }}
            />
          </div>

          {/* VM Details */}
          <div style={{ flex: 1, overflow: 'hidden' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 4,
              }}
            >
              <span
                style={{
                  fontSize: 14,
                  fontWeight: 700,
                  color:
                    stateCat === 'error'
                      ? '#991B1B'
                      : stateCat === 'shutoff'
                        ? '#475569'
                        : titleText,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
                title={vm.name}
              >
                {vm.name}
              </span>

              {/* Accurate Status Indicator: ACTIVE dot, SHUTOFF pill, or ERROR pill */}
              {stateCat === 'error' ? (
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    padding: '1px 5px',
                    borderRadius: 4,
                    background: '#EF4444',
                    color: '#FFFFFF',
                    flexShrink: 0,
                  }}
                >
                  ERROR
                </span>
              ) : stateCat === 'shutoff' ? (
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    padding: '1px 5px',
                    borderRadius: 4,
                    background: '#E2E8F0',
                    color: '#475569',
                    flexShrink: 0,
                  }}
                >
                  {vm.status === 'STOPPED' ? 'STOPPED' : 'SHUTOFF'}
                </span>
              ) : (
                <span
                  aria-label={t('Active')}
                  style={{
                    width: 9,
                    height: 9,
                    borderRadius: '50%',
                    background: '#10B981',
                    flexShrink: 0,
                  }}
                />
              )}
            </div>

            <div
              className="font-mono"
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: noNic
                  ? '#4F46E5'
                  : stateCat === 'error'
                    ? '#991B1B'
                    : stateCat === 'shutoff'
                      ? '#64748B'
                      : titleText,
                marginTop: 2,
              }}
            >
              {noNic
                ? t('No NIC Attached')
                : `IP: ${vm.ipInSubnet || vm.fixedAddresses[0] || '-'}`}
            </div>

            {noNic ? (
              <div style={{ marginTop: 2 }}>
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenVmSdnModal(vm.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.stopPropagation();
                      onOpenVmSdnModal(vm.id);
                    }
                  }}
                  style={{
                    display: 'inline-block',
                    fontSize: 11,
                    fontWeight: 700,
                    padding: '0 6px',
                    borderRadius: 4,
                    background: '#EEF2FF',
                    border: '1px solid #A5B4FC',
                    color: '#4F46E5',
                    cursor: 'pointer',
                  }}
                >
                  + {t('Connect SDN NIC')}
                </span>
              </div>
            ) : vm.floatingAddresses.length > 0 ? (
              <div
                className="font-mono"
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: '#059669',
                  marginTop: 2,
                }}
              >
                FIP: {vm.floatingAddresses[0]}
              </div>
            ) : (
              <div
                style={{
                  fontSize: 11.5,
                  fontWeight: 500,
                  color: subText,
                  marginTop: 2,
                }}
              >
                {stateCat === 'shutoff'
                  ? t('Port state: DOWN (Shutoff)')
                  : vm.nicCount > 1
                    ? `${vm.nicCount} NICs Attached`
                    : t('Port state: UP')}
              </div>
            )}
          </div>
        </div>
      </Popover>
    );
  },
  (prev, next) =>
    prev.vb.x === next.vb.x &&
    prev.vb.y === next.vb.y &&
    prev.vb.vm === next.vb.vm &&
    prev.vb.subnetName === next.vb.subnetName &&
    prev.isSel === next.isSel &&
    prev.isTraced === next.isTraced &&
    prev.isSdnDropTarget === next.isSdnDropTarget &&
    prev.isDragging === next.isDragging &&
    prev.isDark === next.isDark
);
VmCardNode.displayName = 'VmCardNode';
