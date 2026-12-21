/** Sub-header: router focus, filters and fold controls. Extracted from Topology.jsx; props are the Topology locals it reads. */
import React from 'react';
import { Button, Space } from 'antd';
import {
  ApartmentOutlined,
  ApiOutlined,
  CompressOutlined,
  DragOutlined,
  ExpandOutlined,
  NodeIndexOutlined,
  WarningFilled,
} from '@ant-design/icons';
import { t } from '@/core/i18n';

/* ---------------- Main Topology Page ---------------- */

export default function TopologySubHeader({
  alertsOnly,
  borderCol,
  collapsedSubnets,
  focusRouterId,
  handleFoldAllToggle,
  hideShutoff,
  isDark,
  model,
  onlyFip,
  openSdnConnectModal,
  setAlertsOnly,
  setFocusRouterId,
  setHideShutoff,
  setOnlyFip,
  setSelectedItem,
  setShowLbs,
  setViewMode,
  showLbs,
  viewMode,
}) {
  return (
    <>
      {/* ================= 2. SUB-HEADER: ROUTER FOCUS & FOLD CONTROLS ================= */}
      <div
        style={{
          padding: '8px 18px',
          borderBottom: `1px solid ${borderCol}`,
          background: isDark ? '#0F172A' : '#FFFFFF',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          {/* Rassvet View Switcher: [Graph] [Diagram] [Ports] */}
          <div
            style={{
              display: 'inline-flex',
              padding: 3,
              background: isDark ? '#1E293B' : '#F1F5F9',
              borderRadius: 8,
              gap: 4,
            }}
          >
            {[
              { key: 'graph', label: t('Graph'), icon: <ApartmentOutlined /> },
              { key: 'diagram', label: t('Diagram'), icon: <NodeIndexOutlined /> },
              { key: 'ports', label: t('Ports'), icon: <ApiOutlined /> },
            ].map((tab) => {
              const active = viewMode === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setViewMode(tab.key)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '4px 13px',
                    borderRadius: 6,
                    border: active ? '1.5px solid #0D9488' : '1.5px solid transparent',
                    background: active ? (isDark ? 'rgba(13, 148, 136, 0.2)' : '#E6F7F5') : 'transparent',
                    color: active ? (isDark ? '#2DD4BF' : '#0F766E') : isDark ? '#94A3B8' : '#475569',
                    fontSize: 12.5,
                    fontWeight: active ? 700 : 500,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div style={{ width: 1, height: 22, background: borderCol, margin: '0 4px' }} />
          <span
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: 'var(--sk-text-tertiary)',
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
              marginRight: 4,
            }}
          >
            {t('Focus Router')}:
          </span>
          <Button
            size="small"
            type={focusRouterId === 'ALL' ? 'primary' : 'default'}
            onClick={() => setFocusRouterId('ALL')}
            style={{
              borderRadius: 6,
              fontWeight: 600,
              fontSize: 12.5,
              ...(focusRouterId === 'ALL' ? { background: '#0068FF' } : {}),
            }}
          >
            {t('All')} ({model.allRouters.length})
          </Button>
          {model.allRouters.slice(0, 6).map((r) => {
            const active = focusRouterId === r.id;
            return (
              <Button
                key={r.id}
                size="small"
                onClick={() => {
                  setFocusRouterId(active ? 'ALL' : r.id);
                  setSelectedItem({ kind: 'router', id: r.id });
                }}
                style={{
                  borderRadius: 6,
                  fontWeight: active ? 700 : 500,
                  fontSize: 12.5,
                  background: active ? '#EFF6FF' : undefined,
                  borderColor: active ? '#60A5FA' : undefined,
                  color: active ? '#0052CC' : undefined,
                }}
              >
                <span
                  style={{
                    display: 'inline-block',
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: r.isError ? '#EF4444' : '#10B981',
                    marginRight: 6,
                  }}
                />
                {r.name}
                <span className="font-mono" style={{ marginLeft: 6, fontSize: 11, opacity: 0.75 }}>
                  ({r.totalVms})
                </span>
              </Button>
            );
          })}
        </div>

        <Space size={8}>
          {/* Sysadmin Scale-Friendly Filters */}
          <Button
            size="small"
            type={hideShutoff ? 'primary' : 'default'}
            onClick={() => setHideShutoff((v) => !v)}
            style={{
              borderRadius: 6,
              fontWeight: 600,
              fontSize: 12.5,
              ...(hideShutoff ? { background: '#0D9488', borderColor: '#0D9488' } : {}),
            }}
          >
            {t('Active Only')}
          </Button>

          <Button
            size="small"
            type={onlyFip ? 'primary' : 'default'}
            onClick={() => setOnlyFip((v) => !v)}
            style={{
              borderRadius: 6,
              fontWeight: 600,
              fontSize: 12.5,
              ...(onlyFip ? { background: '#D97706', borderColor: '#D97706' } : {}),
            }}
          >
            {t('With FIP Only')}
          </Button>

          <Button
            size="small"
            type={showLbs ? 'default' : 'dashed'}
            onClick={() => setShowLbs((v) => !v)}
            style={{
              borderRadius: 6,
              fontWeight: 600,
              fontSize: 12.5,
              color: showLbs ? (isDark ? '#A5B4FC' : '#4F46E5') : '#94A3B8',
              borderColor: showLbs ? (isDark ? '#4338CA' : '#C7D2FE') : 'var(--sk-border-strong)',
            }}
          >
            {showLbs ? t('LBs Shown') : t('LBs Hidden')}
          </Button>
          <span style={{ fontSize: 12, color: 'var(--sk-text-tertiary)', marginRight: 4 }}>
            <DragOutlined style={{ marginRight: 4, color: '#0068FF' }} />
            {t('Drag items to move · Scroll wheel to Zoom · Drag SDN port to connect')}
          </span>

          <Button
            size="small"
            icon={<ApiOutlined />}
            onClick={() => openSdnConnectModal({ linkKind: 'vm-subnet' })}
            style={{
              borderRadius: 6,
              fontWeight: 600,
              fontSize: 12.5,
              color: isDark ? '#93C5FD' : '#0052CC',
              borderColor: '#93C5FD',
              background: isDark ? 'rgba(0, 104, 255, 0.18)' : '#EFF6FF',
            }}
          >
            + {t('Connect SDN')}
          </Button>

          {model.stats.totalErrors > 0 && (
            <Button
              size="small"
              danger={alertsOnly}
              onClick={() => setAlertsOnly((v) => !v)}
              style={{
                borderRadius: 6,
                fontWeight: 600,
                fontSize: 12.5,
                background: alertsOnly ? '#FEF2F2' : undefined,
                borderColor: alertsOnly ? '#EF4444' : '#FECACA',
                color: '#B91C1C',
              }}
            >
              <WarningFilled style={{ color: '#EF4444', marginRight: 4 }} />
              {t('Errors Only')} ({model.stats.totalErrors})
            </Button>
          )}

          <Button
            size="small"
            icon={
              collapsedSubnets.size >= model.allSubnetsFlat.length && model.allSubnetsFlat.length > 0 ? (
                <ExpandOutlined />
              ) : (
                <CompressOutlined />
              )
            }
            onClick={handleFoldAllToggle}
            style={{ borderRadius: 6, fontWeight: 600, fontSize: 12.5 }}
          >
            {collapsedSubnets.size >= model.allSubnetsFlat.length && model.allSubnetsFlat.length > 0
              ? t('Expand All Subnets')
              : t('Fold All Subnets')}
          </Button>
        </Space>
      </div>
    </>
  );
}
