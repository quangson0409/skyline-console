import React from 'react';
import { Tag } from 'antd';
import { Link, useNavigate } from 'react-router-dom';
import { watcherApi } from '@/api/watcher';
import ResourcePage, { boolColumn, textColumn, timeColumn } from '@/components/ResourcePage';
import { t } from '@/core/i18n';
import { AUDIT_STATUS_MAP, isAuditTransition } from '../common';
import { cancelAuditAction, createAuditAction, deleteAuditAction, goToActionPlanAction } from '../actions';

export const mapAudit = (item) => ({
  ...item,
  id: item.uuid,
  goal_name: item.goal_name || item.goal_uuid || item.goal || '-',
  strategy_name: item.strategy_name || item.strategy_uuid || item.strategy || '-',
  template_name: item.audit_template_name || item.audit_template_uuid || '-',
});

export const fetchAudits = async (params) => {
  try {
    const res = await watcherApi.listAuditsDetail(params);
    return (res?.audits || []).map(mapAudit);
  } catch {
    const res = await watcherApi.listAudits(params);
    return (res?.audits || []).map(mapAudit);
  }
};

export const auditColumns = () => {
  const statusMap = AUDIT_STATUS_MAP();
  return [
    {
      title: t('Audit UUID'),
      dataIndex: 'uuid',
      key: 'uuid',
      render: (uuid) => (
        <Link to={`/optimization/audits-admin/detail/${uuid}`} style={{ fontWeight: 600 }}>
          {uuid?.slice(0, 13)}…
        </Link>
      ),
    },
    textColumn(t('Name'), 'name'),
    {
      title: t('Template'),
      dataIndex: 'audit_template_uuid',
      key: 'audit_template_uuid',
      render: (tplId, r) =>
        tplId ? (
          <Link to={`/optimization/audit-templates-admin/detail/${tplId}`}>
            {r.template_name !== '-' ? r.template_name : String(tplId).slice(0, 8)}
          </Link>
        ) : (
          '-'
        ),
    },
    {
      title: t('Type'),
      dataIndex: 'audit_type',
      key: 'audit_type',
      render: (type) => <Tag color="blue">{type || 'ONESHOT'}</Tag>,
    },
    {
      title: t('Goal'),
      dataIndex: 'goal_name',
      key: 'goal_name',
      render: (v) => <Tag color="purple">{v}</Tag>,
    },
    {
      title: t('Strategy'),
      dataIndex: 'strategy_name',
      key: 'strategy_name',
      render: (v) => (v && v !== '-' ? <Tag color="cyan">{v}</Tag> : '-'),
    },
    boolColumn(t('Auto Trigger'), 'auto_trigger'),
    {
      title: t('Status'),
      dataIndex: 'state',
      key: 'state',
      render: (st) => {
        const conf = statusMap[st] || { label: st || '-', color: 'default' };
        return <Tag color={conf.color}>{conf.label}</Tag>;
      },
    },
    timeColumn({ title: t('Created At'), dataIndex: 'created_at' }),
  ];
};

export const auditRowActions = (navigate) => ({
  firstAction: goToActionPlanAction(navigate),
  moreActions: [{ action: cancelAuditAction() }, { action: deleteAuditAction() }],
});

export default function AuditList() {
  const navigate = useNavigate();

  return (
    <ResourcePage
      title={t('Cluster Audits')}
      description={t(
        'Audits evaluate compute workloads against optimization goals and generate actionable migration plans.'
      )}
      breadcrumb={[t('Optimization'), t('Audits')]}
      fetch={() => fetchAudits()}
      isTransition={isAuditTransition}
      columns={auditColumns()}
      filterParams={[
        { name: 'name', label: t('Name') },
        { name: 'goal_name', label: t('Goal') },
        { name: 'strategy_name', label: t('Strategy') },
      ]}
      primaryActions={[createAuditAction()]}
      rowActions={() => auditRowActions(navigate)}
    />
  );
}
