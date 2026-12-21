/** Left pane: draggable resource stencils and navigator. Extracted from Topology.jsx; props are the Topology locals it reads. */
import React from 'react';
import { Tooltip } from 'antd';
import { DragOutlined, InfoCircleOutlined } from '@ant-design/icons';
import { t } from '@/core/i18n';

import { StencilVectorIcon } from '../graph/TopologyNodes';

/* ---------------- Main Topology Page ---------------- */

export default function TopologyLeftPane({
  borderCol,
  cardBorder,
  handleDragStencil,
  handleStencilClick,
  isDark,
  leftOpen,
  model,
  selectedItem,
  setSelectedItem,
  subText,
  surfaceBg,
  titleText,
  viewMode,
}) {
  return (
    <>
      {/* ---------- LEFT PANE: DRAGGABLE RESOURCE STENCILS & NAVIGATOR (280px) ---------- */}
      {leftOpen && viewMode === 'diagram' && (
        <div
          style={{
            width: 280,
            flexShrink: 0,
            borderRight: `1px solid ${borderCol}`,
            background: surfaceBg,
            padding: '16px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
            overflowY: 'auto',
          }}
        >
          {/* 4 Draggable Stencils */}
          <div>
            <div
              style={{
                fontSize: 11.5,
                fontWeight: 700,
                color: 'var(--sk-text-secondary)',
                letterSpacing: '0.04em',
                marginBottom: 10,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <span>{t('Resource Stencils')}</span>
              <Tooltip title={t('Drag onto canvas or click to create quickly')}>
                <InfoCircleOutlined style={{ fontSize: 13, color: '#94A3B8' }} />
              </Tooltip>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {[
                {
                  kind: 'router',
                  title: t('Router'),
                  desc: t('3D L3 Appliance'),
                  accent: '#0068FF',
                },
                {
                  kind: 'vpc',
                  title: t('VPC / Network'),
                  desc: t('Layer-Stack Mesh'),
                  accent: '#0284C7',
                },
                {
                  kind: 'subnet',
                  title: t('Subnet'),
                  desc: t('vSwitch L2 Chassis'),
                  accent: '#0369A1',
                },
                {
                  kind: 'vm',
                  title: t('VM Instance'),
                  desc: t('Compute Blade Server'),
                  accent: '#059669',
                },
              ].map((st) => (
                <div
                  key={st.kind}
                  draggable
                  onDragStart={(e) => handleDragStencil(e, st.kind)}
                  onClick={() => handleStencilClick(st.kind)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: isDark ? '#1E293B' : '#F8FAFC',
                    border: `1px solid ${borderCol}`,
                    cursor: 'grab',
                    userSelect: 'none',
                    transition: 'all 0.15s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = st.accent;
                    e.currentTarget.style.transform = 'translateY(-1px)';
                    e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.06)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = borderCol;
                    e.currentTarget.style.transform = 'none';
                    e.currentTarget.style.boxShadow = 'none';
                  }}
                >
                  <div style={{ flexShrink: 0 }}>
                    <StencilVectorIcon kind={st.kind} size={32} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: titleText }}>{st.title}</div>
                    <div
                      style={{
                        fontSize: 11,
                        color: subText,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {st.desc}
                    </div>
                  </div>
                  <DragOutlined style={{ color: '#94A3B8', fontSize: 12, flexShrink: 0 }} />
                </div>
              ))}
            </div>
          </div>

          {/* Health Overview (3 Distinct States: Active, Shutoff, Error) */}
          <div>
            <div
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: 'var(--sk-text-secondary)',
                letterSpacing: '0.04em',
                marginBottom: 8,
              }}
            >
              {t('HEALTH OVERVIEW')}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div
                style={{
                  padding: '8px 12px',
                  borderRadius: 8,
                  background: isDark ? 'rgba(16, 185, 129, 0.12)' : '#ECFDF5',
                  border: '1px solid #A7F3D0',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <span style={{ fontSize: 13, fontWeight: 700, color: '#065F46' }}>● {t('Active Instances')}</span>
                <span className="font-mono" style={{ fontSize: 14, fontWeight: 700, color: '#059669' }}>
                  {model.stats.activeInstances}
                </span>
              </div>

              {model.stats.shutoffInstances > 0 && (
                <div
                  style={{
                    padding: '8px 12px',
                    borderRadius: 8,
                    background: isDark ? '#1E293B' : '#F1F5F9',
                    border: `1px solid ${cardBorder}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--sk-text-secondary)' }}>
                    ○ {t('Shutoff / Stopped')}
                  </span>
                  <span
                    className="font-mono"
                    style={{ fontSize: 14, fontWeight: 700, color: 'var(--sk-text-secondary)' }}
                  >
                    {model.stats.shutoffInstances}
                  </span>
                </div>
              )}

              {model.stats.totalErrors > 0 && (
                <div
                  style={{
                    padding: '8px 12px',
                    borderRadius: 8,
                    background: isDark ? 'rgba(239, 68, 68, 0.15)' : '#FEF2F2',
                    border: '1px solid #FECACA',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span style={{ fontSize: 13, fontWeight: 700, color: '#991B1B' }}>▲ {t('Error State')}</span>
                  <span className="font-mono" style={{ fontSize: 14, fontWeight: 700, color: '#DC2626' }}>
                    {model.stats.totalErrors}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Topology Explorer Tree */}
          <div style={{ flex: 1, overflowY: 'auto' }}>
            <div
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: 'var(--sk-text-secondary)',
                letterSpacing: '0.04em',
                marginBottom: 8,
              }}
            >
              {t('TOPOLOGY EXPLORER')}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {model.allRouters.map((r) => {
                const isSel = selectedItem?.kind === 'router' && selectedItem?.id === r.id;
                const connSubs = r.connectedSubnetIds.map((sid) => model.subnetById[sid]).filter(Boolean);
                return (
                  <div key={r.id}>
                    <div
                      onClick={() => setSelectedItem({ kind: 'router', id: r.id })}
                      style={{
                        padding: '7px 10px',
                        borderRadius: 6,
                        cursor: 'pointer',
                        background: isSel
                          ? isDark
                            ? 'rgba(0, 104, 255, 0.2)'
                            : '#EFF6FF'
                          : isDark
                            ? '#1E293B'
                            : '#F8FAFC',
                        border: `1px solid ${isSel ? '#60A5FA' : borderCol}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          overflow: 'hidden',
                        }}
                      >
                        <span
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: '50%',
                            background: r.isError ? '#EF4444' : '#0068FF',
                            flexShrink: 0,
                          }}
                        />
                        <span
                          style={{
                            fontSize: 13.5,
                            fontWeight: isSel ? 700 : 600,
                            color: isSel ? '#0052CC' : titleText,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {r.name}
                        </span>
                      </div>
                      <span
                        className="font-mono"
                        style={{
                          fontSize: 11.5,
                          fontWeight: 700,
                          padding: '1px 6px',
                          borderRadius: 4,
                          background: isDark ? '#0F172A' : '#FFFFFF',
                          border: '1px solid #BFDBFE',
                          color: '#0052CC',
                          flexShrink: 0,
                        }}
                      >
                        {r.totalVms} VM
                      </span>
                    </div>

                    {connSubs.length > 0 && (
                      <div
                        style={{
                          marginLeft: 12,
                          paddingLeft: 10,
                          borderLeft: '1.5px solid var(--sk-border-strong)',
                          marginTop: 4,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 4,
                        }}
                      >
                        {connSubs.map((s) => {
                          const subSel = selectedItem?.kind === 'subnet' && selectedItem?.id === s.id;
                          return (
                            <div
                              key={s.id}
                              onClick={() => setSelectedItem({ kind: 'subnet', id: s.id })}
                              style={{
                                padding: '5px 8px',
                                borderRadius: 6,
                                cursor: 'pointer',
                                background: subSel ? '#EFF6FF' : 'transparent',
                                border: subSel ? '1px solid #93C5FD' : '1px solid transparent',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                              }}
                            >
                              <span
                                style={{
                                  fontSize: 13,
                                  fontWeight: subSel ? 700 : 500,
                                  color: subSel ? '#0052CC' : subText,
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                              >
                                {s.name}
                              </span>
                              <span
                                className="font-mono"
                                style={{
                                  fontSize: 11,
                                  fontWeight: 700,
                                  padding: '0 6px',
                                  borderRadius: 4,
                                  background: s.errorVmCount > 0 ? '#FEF2F2' : '#EFF6FF',
                                  color: s.errorVmCount > 0 ? '#DC2626' : '#0052CC',
                                }}
                              >
                                {s.vms.length}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
