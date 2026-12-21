import React from 'react';
import { Button, Card, Space, Tag } from 'antd';
import { ApartmentOutlined, DesktopOutlined, HddOutlined, ReloadOutlined } from '@ant-design/icons';
import { useTranslation } from '@/core/i18n';
import CopyableText from '@/pages/Instances/detail/CopyableText';

const sectionTitleStyle = {
  fontSize: 12,
  fontWeight: 700,
  color: 'var(--sk-text-secondary)',
  marginBottom: 8,
  display: 'flex',
  alignItems: 'center',
  gap: 6,
};

const connectorStyle = {
  width: 2,
  height: 20,
  backgroundColor: '#cbd5e1',
  margin: '0 auto',
};

/** Skyline signature resource topology: network ports -> instance -> volumes */
export default function ResourceTopologyCard({ instance, networkList, volumes, onRefresh }) {
  const { t } = useTranslation();
  return (
    <Card
      size="small"
      title={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Space>
            <ApartmentOutlined style={{ color: '#0068ff' }} />
            <span>{t('Resource Topology')}</span>
          </Space>
          <Button size="small" type="text" icon={<ReloadOutlined />} onClick={onRefresh} />
        </div>
      }
      style={{
        borderRadius: 8,
        borderColor: 'var(--sk-border-strong)',
        background: 'var(--sk-surface-subtle)',
      }}
    >
      <div style={{ textAlign: 'center', padding: '16px 12px' }}>
        {/* 1. Connected Network Ports Node */}
        <div style={{ marginBottom: 16 }}>
          <div style={{ ...sectionTitleStyle, textAlign: 'left' }}>
            <ApartmentOutlined style={{ color: '#10b981' }} />
            <span>
              {t('Network Ports')} ({networkList.length})
            </span>
          </div>
          {networkList.map((net, idx) => (
            <div
              key={idx}
              style={{
                background: 'var(--sk-surface)',
                border: '1px solid var(--sk-border)',
                borderRadius: 8,
                padding: '8px 12px',
                textAlign: 'left',
                marginBottom: 6,
                boxShadow: '0 1px 2px rgba(0,0,0,0.02)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 600, color: 'var(--sk-text)' }}>{net.networkName}</span>
                <Tag color="green" style={{ margin: 0, fontSize: 10 }}>
                  {net.portStatus}
                </Tag>
              </div>
              <div style={{ fontSize: 12, color: 'var(--sk-text-3)', marginTop: 4 }}>
                IP: <code>{net.ip}</code>
              </div>
              {net.portId !== '-' && (
                <div style={{ fontSize: 11, color: 'var(--sk-text-tertiary)', marginTop: 2 }}>
                  {t('Port')}: <CopyableText text={net.portId} display={`${net.portId.substring(0, 10)}...`} />
                </div>
              )}
            </div>
          ))}
        </div>

        <div style={connectorStyle} />

        {/* 2. Central VM Box */}
        <div
          style={{
            background: 'linear-gradient(135deg, #0068ff 0%, #004ecc 100%)',
            color: '#ffffff',
            borderRadius: 12,
            padding: '16px 20px',
            display: 'inline-block',
            minWidth: 260,
            boxShadow: '0 8px 20px rgba(0, 104, 255, 0.25)',
            margin: '4px 0',
          }}
        >
          <DesktopOutlined style={{ fontSize: 28, marginBottom: 6 }} />
          <div style={{ fontWeight: 700, fontSize: 14 }}>{instance.name}</div>
          <div style={{ fontSize: 11, opacity: 0.9, marginTop: 4 }}>
            {t('Status')}: <b>{instance.status}</b> | {t('Host')}: <b>{instance['OS-EXT-SRV-ATTR:host'] || 'nova'}</b>
          </div>
          <div style={{ fontSize: 11, opacity: 0.85, marginTop: 2 }}>
            {instance.flavor?.original_name || instance.flavor?.name || instance.flavor?.id || '-'} (
            {instance.flavor?.vcpus ?? '-'} vCPU / {instance.flavor?.ram ? instance.flavor.ram / 1024 : '-'} GiB)
          </div>
        </div>

        <div style={connectorStyle} />

        {/* 3. Connected Attached Volumes Node */}
        <div style={{ textAlign: 'left', marginTop: 8 }}>
          <div style={sectionTitleStyle}>
            <HddOutlined style={{ color: '#0068ff' }} />
            <span>
              {t('Volumes')} ({volumes.length})
            </span>
          </div>
          {volumes.length > 0 ? (
            volumes.map((vol, idx) => (
              <div
                key={idx}
                style={{
                  background: 'var(--sk-surface)',
                  border: '1px solid var(--sk-border)',
                  borderRadius: 8,
                  padding: '10px 12px',
                  fontSize: 12,
                  marginBottom: 8,
                  boxShadow: '0 1px 2px rgba(0,0,0,0.02)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Space size={6}>
                    <Tag color={vol.isBootable ? 'geekblue' : 'default'} style={{ margin: 0, fontWeight: 600 }}>
                      {vol.isBootable ? t('Root Disk') : t('Data Disk')}
                    </Tag>
                    <span style={{ fontWeight: 600, color: 'var(--sk-text)' }}>
                      {vol.name || vol.volume_image_metadata?.image_name || 'volume-disk'}
                    </span>
                  </Space>
                  <Tag color="cyan" style={{ margin: 0 }}>
                    {vol.size ? `${vol.size} GiB` : '-'}
                  </Tag>
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    marginTop: 6,
                    fontSize: 11,
                    color: 'var(--sk-text-tertiary)',
                  }}
                >
                  <span>
                    {t('Type')}: <b>{vol.volume_type || 'ssd'}</b>
                  </span>
                  <span>
                    {t('Device')}: <code>{vol.device || '/dev/vda'}</code>
                  </span>
                </div>
                <div style={{ marginTop: 4, fontSize: 11, color: 'var(--sk-text-tertiary)' }}>
                  ID: <CopyableText text={vol.id} display={`${vol.id?.substring(0, 12)}...`} />
                </div>
              </div>
            ))
          ) : (
            <div
              style={{
                background: 'var(--sk-surface)',
                border: '1px solid var(--sk-border)',
                borderRadius: 8,
                padding: 12,
                fontSize: 12,
                color: 'var(--sk-text-tertiary)',
              }}
            >
              {t('Root disk (Ephemeral Storage)')}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
