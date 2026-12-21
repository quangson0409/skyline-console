import React from 'react';
import { Button, Dropdown, Space, Tag, Tooltip } from 'antd';
import {
  ArrowLeftOutlined,
  CameraOutlined,
  CodeOutlined,
  DesktopOutlined,
  DownOutlined,
  EditOutlined,
  LockOutlined,
  MoreOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  SyncOutlined,
  UndoOutlined,
} from '@ant-design/icons';
import { useTranslation } from '@/core/i18n';
import Status from '@/components/Status';
import { formatTime } from '@/components/ResourcePage/helpers';
import { instanceStatusText } from '@/pages/Instances/resources';
import CopyableText from '@/pages/Instances/detail/CopyableText';

/**
 * Breadcrumb, identity banner and action toolbar of the instance detail.
 * `actions` is the instance action set (getInstanceActions), `can(action)` its allowed check
 * and `onAction(action)` runs it on the instance.
 */
export default function InstanceHeader({
  instance,
  isAdminPage,
  isRecycleBinDetail,
  actions,
  can,
  onAction,
  moreMenuItems,
  onBack,
}) {
  const { t } = useTranslation();
  const {
    Console: ConsoleAction,
    Start: StartAction,
    Stop: StopAction,
    Reboot: RebootAction,
    SoftReboot: SoftRebootAction,
    Unrescue: UnrescueAction,
    Rebuild: RebuildAction,
    Edit: EditInstanceAction,
    CreateSnapshot: CreateSnapshotAction,
    ConfirmResize: ConfirmResizeAction,
    RevertResize: RevertResizeAction,
  } = actions;

  return (
    <div style={{ marginBottom: 16 }}>
      <Space size={8} style={{ marginBottom: 10 }}>
        <Button
          type="link"
          icon={<ArrowLeftOutlined />}
          onClick={onBack}
          style={{ padding: 0, fontWeight: 600, color: '#0068ff' }}
        >
          {t('Instances')}
        </Button>
        <span style={{ color: '#cbd5e1' }}>/</span>
        <span style={{ color: 'var(--sk-text-tertiary)', fontSize: 13, fontWeight: 500 }}>{instance.name}</span>
      </Space>

      {/* Skyline Signature Header Banner */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 16,
          background: 'var(--sk-surface)',
          padding: '18px 24px',
          borderRadius: 12,
          border: '1px solid var(--sk-border)',
          boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
        }}
      >
        {/* Instance Identity */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: 12,
              background: 'linear-gradient(135deg, #0068ff, #004ecc)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 4px 14px rgba(0, 104, 255, 0.28)',
            }}
          >
            <DesktopOutlined style={{ color: '#ffffff', fontSize: 24 }} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <h1 className="page-title" style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>
                {instance.name}
              </h1>
              {!isAdminPage && !isRecycleBinDetail && (
                <Tooltip title={t('Edit Instance')}>
                  <Button
                    type="text"
                    size="small"
                    icon={<EditOutlined style={{ color: '#0068ff' }} />}
                    disabled={!can(EditInstanceAction)}
                    onClick={() => onAction(EditInstanceAction)}
                    style={{ width: 28, height: 28, minWidth: 28 }}
                  />
                </Tooltip>
              )}
              <Status status={String(instance.status || '').toLowerCase()} text={instanceStatusText(instance.status)} />
              {instance.locked && (
                <Tag color="warning" icon={<LockOutlined />}>
                  {t('Locked')}
                </Tag>
              )}
            </div>
            <Space style={{ fontSize: 12, color: 'var(--sk-text-tertiary)', marginTop: 6 }} size={16} wrap>
              <span>
                ID: <CopyableText text={instance.id} display={`${instance.id.substring(0, 8)}...`} />
              </span>
              <span>
                {t('Host')}: <b>{instance['OS-EXT-SRV-ATTR:host'] || '-'}</b>
              </span>
              <span>
                {t('Availability Zone')}: <b>{instance['OS-EXT-AZ:availability_zone'] || 'nova'}</b>
              </span>
              <span>
                {t('Created At')}: {instance.created ? formatTime(instance.created) : '-'}
              </span>
              <span>
                {t('Lock Status')}: <b>{instance.locked ? t('Locked') : t('Not locked')}</b>
              </span>
              {isAdminPage && (
                <span>
                  {t('Project ID')}: <CopyableText text={instance.tenant_id} />
                </span>
              )}
            </Space>
          </div>
        </div>

        {/* Action Toolbar matching legacy Skyline & UI/UX guidelines */}
        {!isRecycleBinDetail && (
          <Space wrap size={8} style={{ alignItems: 'center' }}>
            {/* 1. Primary CTA: Console (legacy first action) */}
            <Button
              type="primary"
              icon={<CodeOutlined />}
              disabled={!can(ConsoleAction)}
              onClick={() => onAction(ConsoleAction)}
              style={{
                backgroundColor: '#0068ff',
                fontWeight: 600,
                boxShadow: '0 2px 8px rgba(0, 104, 255, 0.25)',
              }}
            >
              {t('Console')}
            </Button>

            {/* 2. Contextual Primary / Secondary Lifecycle Button */}
            {can(StartAction) && (
              <Button
                type="primary"
                icon={<PlayCircleOutlined />}
                onClick={() => onAction(StartAction)}
                style={{
                  backgroundColor: '#10b981',
                  borderColor: '#10b981',
                  fontWeight: 600,
                  boxShadow: '0 2px 8px rgba(16, 185, 129, 0.2)',
                }}
              >
                {t('Start')}
              </Button>
            )}

            {(can(StopAction) || can(SoftRebootAction) || can(RebootAction)) && (
              <>
                <Button icon={<PauseCircleOutlined />} disabled={!can(StopAction)} onClick={() => onAction(StopAction)}>
                  {t('Stop')}
                </Button>

                <Dropdown
                  menu={{
                    items: [
                      {
                        key: 'soft',
                        icon: <ReloadOutlined />,
                        label: t('Soft Reboot'),
                        disabled: !can(SoftRebootAction),
                        onClick: () => onAction(SoftRebootAction),
                      },
                      {
                        key: 'hard',
                        icon: <ReloadOutlined style={{ color: '#ef4444' }} />,
                        label: t('Hard Reboot'),
                        danger: true,
                        disabled: !can(RebootAction),
                        onClick: () => onAction(RebootAction),
                      },
                    ],
                  }}
                >
                  <Button icon={<ReloadOutlined />}>
                    {t('Reboot')} <DownOutlined style={{ fontSize: 10 }} />
                  </Button>
                </Dropdown>
              </>
            )}

            {can(ConfirmResizeAction) && (
              <>
                <Button
                  type="primary"
                  style={{ backgroundColor: '#10b981', borderColor: '#10b981', fontWeight: 600 }}
                  onClick={() => onAction(ConfirmResizeAction)}
                >
                  {t('Confirm Resize')}
                </Button>
                <Button danger disabled={!can(RevertResizeAction)} onClick={() => onAction(RevertResizeAction)}>
                  {t('Revert Resize')}
                </Button>
              </>
            )}

            {can(UnrescueAction) && (
              <Button
                type="primary"
                icon={<UndoOutlined />}
                style={{ backgroundColor: '#10b981', borderColor: '#10b981', fontWeight: 600 }}
                onClick={() => onAction(UnrescueAction)}
              >
                {t('Unrescue')}
              </Button>
            )}

            {instance.status === 'ERROR' && can(RebuildAction) && !isAdminPage && (
              <Button danger icon={<SyncOutlined />} onClick={() => onAction(RebuildAction)}>
                {t('Rebuild')}
              </Button>
            )}

            {/* 3. Snapshot Quick Action (not in the administrator action set) */}
            {!isAdminPage && can(CreateSnapshotAction) && (
              <Button icon={<CameraOutlined />} onClick={() => onAction(CreateSnapshotAction)}>
                {t('Create Snapshot')}
              </Button>
            )}

            {/* 4. Complete Categorized More Actions Dropdown */}
            <Dropdown
              menu={{ items: moreMenuItems }}
              trigger={['click']}
              placement="bottomRight"
              disabled={!moreMenuItems.length}
            >
              <Button icon={<MoreOutlined />}>
                {t('More Actions')} <DownOutlined style={{ fontSize: 10 }} />
              </Button>
            </Dropdown>
          </Space>
        )}
      </div>
    </div>
  );
}
