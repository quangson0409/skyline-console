/** Top command header bar: project, search, view switch and actions. Extracted from Topology.jsx; props are the Topology locals it reads. */
import React from 'react';
import { Button, Checkbox, Dropdown, Input, Space, Tooltip } from 'antd';
import {
  DownOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  NodeIndexOutlined,
  PlusOutlined,
  ReloadOutlined,
  RetweetOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { t } from '@/core/i18n';

/* ---------------- Main Topology Page ---------------- */

export default function TopologyHeaderBar({
  borderCol,
  createMenuItems,
  hasCustomPositions,
  isDark,
  leftOpen,
  load,
  loading,
  model,
  projectName,
  rightOpen,
  searchQuery,
  setLeftOpen,
  setNodeOffsets,
  setRightOpen,
  setSearchQuery,
  setShowInstances,
  showInstances,
  subText,
  surfaceBg,
  titleText,
}) {
  return (
    <>
      {/* ================= 1. TOP COMMAND HEADER BAR ================= */}
      <div
        style={{
          padding: '12px 18px',
          borderBottom: `1px solid ${borderCol}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
          background: surfaceBg,
        }}
      >
        {/* Left: Title + Live Project Telemetry */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Tooltip title={leftOpen ? t('Hide Navigator') : t('Show Navigator')}>
            <Button
              type="text"
              aria-label={leftOpen ? t('Hide Navigator') : t('Show Navigator')}
              aria-expanded={leftOpen}
              icon={leftOpen ? <MenuFoldOutlined /> : <MenuUnfoldOutlined />}
              onClick={() => setLeftOpen((v) => !v)}
            />
          </Tooltip>
          <div
            aria-hidden="true"
            style={{
              width: 36,
              height: 36,
              borderRadius: 8,
              background: isDark ? 'rgba(0, 104, 255, 0.15)' : '#EFF6FF',
              border: '1px solid #BFDBFE',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#0068FF',
              fontSize: 18,
            }}
          >
            <NodeIndexOutlined />
          </div>
          <div>
            <div style={{ fontSize: 17, fontWeight: 700, color: titleText, lineHeight: 1.2 }}>
              {t('Network Topology')}
            </div>
            <div
              style={{
                fontSize: 13,
                color: subText,
                marginTop: 2,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {t('Project')}: <b style={{ color: titleText }}>{projectName}</b>
              {'  ·  '}
              <span style={{ color: '#059669', fontWeight: 600 }}>
                {model.stats.activeInstances} {t('Active')}
              </span>
              {model.stats.shutoffInstances > 0 && (
                <>
                  {'  ·  '}
                  <span style={{ color: 'var(--sk-text-tertiary)', fontWeight: 600 }}>
                    {model.stats.shutoffInstances} {t('Shutoff')}
                  </span>
                </>
              )}
              {model.stats.totalErrors > 0 && (
                <>
                  {'  ·  '}
                  <span style={{ color: '#DC2626', fontWeight: 700 }}>
                    {model.stats.totalErrors} {t('Error')}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Center: Search + Show VMs + Reset Layout */}
        <Space wrap size={10}>
          <Input
            allowClear
            name="topologySearch"
            aria-label={t('Search IP, Subnet, Router, VM')}
            prefix={<SearchOutlined style={{ color: 'var(--sk-text-tertiary)' }} />}
            placeholder={t('Search IP, Subnet, Router, VM...')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ width: 270, borderRadius: 8, fontSize: 13.5 }}
          />

          <Checkbox
            checked={showInstances}
            onChange={(e) => setShowInstances(e.target.checked)}
            style={{ fontSize: 13.5, fontWeight: 600 }}
          >
            {t('Show VMs')}
          </Checkbox>

          {hasCustomPositions && (
            <Button
              icon={<RetweetOutlined />}
              onClick={() => setNodeOffsets({})}
              style={{
                borderRadius: 8,
                fontWeight: 600,
                fontSize: 13,
                color: '#0068FF',
                borderColor: '#93C5FD',
                background: 'var(--sk-primary-tint)',
              }}
            >
              {t('Reset Positions')}
            </Button>
          )}
        </Space>

        {/* Right: Refresh, Create Actions, Inspector Toggle */}
        <Space wrap size={8}>
          <Button
            icon={<ReloadOutlined />}
            onClick={load}
            loading={loading}
            style={{ borderRadius: 8, fontWeight: 600, fontSize: 13 }}
          >
            {t('Refresh')}
          </Button>

          {createMenuItems.length > 0 && (
            <Dropdown menu={{ items: createMenuItems }} trigger={['click']}>
              <Button
                type="primary"
                icon={<PlusOutlined />}
                style={{
                  borderRadius: 8,
                  fontWeight: 600,
                  fontSize: 13.5,
                  background: '#0068FF',
                }}
              >
                {t('Create')} <DownOutlined style={{ fontSize: 10 }} />
              </Button>
            </Dropdown>
          )}

          <Tooltip title={rightOpen ? t('Hide Inspector') : t('Show Inspector')}>
            <Button
              aria-label={rightOpen ? t('Hide Inspector') : t('Show Inspector')}
              aria-expanded={rightOpen}
              icon={rightOpen ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
              onClick={() => setRightOpen((v) => !v)}
              style={{ borderRadius: 8 }}
            />
          </Tooltip>
        </Space>
      </div>
    </>
  );
}
