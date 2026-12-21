import React from 'react';
import { Tag } from 'antd';
import { useNavigate } from 'react-router-dom';
import { watcherApi } from '@/api/services/watcher';
import ResourcePage, { nameColumn, timeColumn } from '@/components/ResourcePage';
import { t } from '@/core/i18n';
import { createAuditTemplateAction, deleteAuditTemplateAction, launchAuditAction } from '../actions';

export const mapAuditTemplate = (item) => ({
  ...item,
  id: item.uuid || item.name,
  goal_name: item.goal_name || item.goal_uuid || item.goal,
  strategy_name: item.strategy_name || item.strategy_uuid || item.strategy || '-',
});

export const fetchAuditTemplates = async () => {
  try {
    const res = await watcherApi.listAuditTemplatesDetail();
    return (res?.audit_templates || []).map(mapAuditTemplate);
  } catch {
    const res = await watcherApi.listAuditTemplates();
    return (res?.audit_templates || []).map(mapAuditTemplate);
  }
};

export default function AuditTemplateList() {
  const navigate = useNavigate();
  // Horizon LaunchAudit success_url: the audits index
  const onLaunched = () => setTimeout(() => navigate('/optimization/audits-admin'), 0);

  return (
    <ResourcePage
      title={t('Audit Templates')}
      description={t(
        'Audit templates configure optimization goals and strategies used to trigger automated cluster audits.'
      )}
      breadcrumb={[t('Optimization'), t('Audit Templates')]}
      fetch={fetchAuditTemplates}
      columns={[
        nameColumn({
          linkTo: (r) => `/optimization/audit-templates-admin/detail/${r.uuid || r.id}`,
        }),
        {
          title: t('Goal'),
          dataIndex: 'goal_name',
          key: 'goal_name',
          render: (v) => <Tag color="blue">{v || '-'}</Tag>,
        },
        {
          title: t('Strategy'),
          dataIndex: 'strategy_name',
          key: 'strategy_name',
          render: (v) => (v && v !== '-' ? <Tag color="cyan">{v}</Tag> : '-'),
        },
        {
          title: t('Description'),
          dataIndex: 'description',
          key: 'description',
          render: (v) => v || '-',
        },
        timeColumn({ title: t('Created At'), dataIndex: 'created_at' }),
      ]}
      filterParams={[
        { name: 'name', label: t('Name') },
        { name: 'goal_name', label: t('Goal') },
        { name: 'strategy_name', label: t('Strategy') },
      ]}
      primaryActions={[createAuditTemplateAction()]}
      rowActions={() => ({
        firstAction: launchAuditAction({ onLaunched }),
        moreActions: [{ action: deleteAuditTemplateAction() }],
      })}
    />
  );
}
