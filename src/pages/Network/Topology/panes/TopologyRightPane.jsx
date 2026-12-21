/** Right pane: searchable, paginated inspector drawer. Extracted from Topology.jsx; props are the Topology locals it reads. */
import React from 'react';
import { Button } from 'antd';
import { CloseOutlined, NodeIndexOutlined } from '@ant-design/icons';
import { t } from '@/core/i18n';

import {
  RouterInspector,
  VpcInspector,
  LbInspector,
  EdgeInspector,
  SubnetInspector,
  VmInspector,
  WanInspector,
} from './TopologyInspectors';

/* ---------------- Main Topology Page ---------------- */

export default function TopologyRightPane({
  borderCol,
  edgeOffsets,
  handleAction,
  handleDeleteEdge,
  handleSelectElement,
  inspectedData,
  inspectorPage,
  inspectorSearch,
  isDark,
  openSdnConnectModal,
  resetEdgeOffset,
  rightOpen,
  setInspectorPage,
  setInspectorSearch,
  setRightOpen,
  subText,
  surfaceBg,
  titleText,
}) {
  return (
    <>
      {/* ---------- RIGHT PANE: SEARCHABLE & PAGINATED INSPECTOR DRAWER (356px) ---------- */}
      {rightOpen && (
        <div
          style={{
            width: 356,
            flexShrink: 0,
            borderLeft: `1px solid ${borderCol}`,
            background: surfaceBg,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {/* Inspector Header with Dismiss / Close Button */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 16px',
              borderBottom: `1px solid ${borderCol}`,
              background: isDark ? '#1E293B' : '#F1F5F9',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 12.5,
                fontWeight: 700,
                color: titleText,
                letterSpacing: '0.03em',
              }}
            >
              <NodeIndexOutlined style={{ color: '#0068FF' }} />
              <span>{t('Resource Inspector')}</span>
            </div>
            <Button
              type="text"
              size="small"
              icon={<CloseOutlined style={{ fontSize: 13, color: 'var(--sk-text-tertiary)' }} />}
              onClick={() => setRightOpen(false)}
              title={t('Close Inspector')}
            />
          </div>

          {!inspectedData ? (
            <div style={{ padding: 32, textAlign: 'center', color: subText }}>
              {t('Select any Router, Subnet, or Instance on the canvas to inspect.')}
            </div>
          ) : inspectedData.kind === 'router' ? (
            <RouterInspector
              data={inspectedData}
              inspectorSearch={inspectorSearch}
              setInspectorSearch={setInspectorSearch}
              inspectorPage={inspectorPage}
              setInspectorPage={setInspectorPage}
              onSelectVm={(id) => handleSelectElement('vm', id)}
              onSelectSubnet={(id) => handleSelectElement('subnet', id)}
              onAction={(act, item) => handleAction(act, item)}
              titleText={titleText}
              subText={subText}
              borderCol={borderCol}
              isDark={isDark}
            />
          ) : inspectedData.kind === 'subnet' ? (
            <SubnetInspector
              data={inspectedData}
              inspectorSearch={inspectorSearch}
              setInspectorSearch={setInspectorSearch}
              inspectorPage={inspectorPage}
              setInspectorPage={setInspectorPage}
              onSelectVm={(id) => handleSelectElement('vm', id)}
              onOpenSdnModal={openSdnConnectModal}
              onAction={(act, item) => handleAction(act, item)}
              titleText={titleText}
              subText={subText}
              borderCol={borderCol}
              isDark={isDark}
            />
          ) : inspectedData.kind === 'vm' ? (
            <VmInspector
              data={inspectedData}
              onSelectSubnet={(id) => handleSelectElement('subnet', id)}
              onOpenSdnModal={openSdnConnectModal}
              onAction={(act, item) => handleAction(act, item)}
              titleText={titleText}
              subText={subText}
              borderCol={borderCol}
              isDark={isDark}
            />
          ) : inspectedData.kind === 'vpc' ? (
            <VpcInspector
              data={inspectedData}
              onSelectSubnet={(id) => handleSelectElement('subnet', id)}
              onAction={(act, item) => handleAction(act, item)}
              titleText={titleText}
              subText={subText}
              borderCol={borderCol}
              isDark={isDark}
            />
          ) : inspectedData.kind === 'lb' ? (
            <LbInspector
              data={inspectedData}
              onAction={(act, item) => handleAction(act, item)}
              titleText={titleText}
              subText={subText}
              borderCol={borderCol}
              isDark={isDark}
            />
          ) : inspectedData.kind === 'edge' ? (
            <EdgeInspector
              data={inspectedData}
              onDeleteEdge={handleDeleteEdge}
              onResetEdgeOffset={resetEdgeOffset}
              hasOffset={Boolean(edgeOffsets[inspectedData.edge?.id])}
              titleText={titleText}
              subText={subText}
              borderCol={borderCol}
              isDark={isDark}
            />
          ) : (
            <WanInspector
              data={inspectedData}
              onSelectRouter={(id) => handleSelectElement('router', id)}
              titleText={titleText}
              subText={subText}
              borderCol={borderCol}
              isDark={isDark}
            />
          )}
        </div>
      )}
    </>
  );
}
