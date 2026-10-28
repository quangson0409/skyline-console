import React from 'react';
import { useParams, Link } from 'react-router-dom';
import { Card, Table, Tag } from 'antd';
import { watcherApi } from '@/api/watcher';
import ResourceDetail from '@/components/ResourceDetail';
import DetailCard from '@/components/DetailCard';
import { formatTime } from '@/components/ResourcePage';
import { t } from '@/core/i18n';
import { ACTION_PLAN_STATUS_MAP, cancelActionPlanAction, startActionPlanAction } from '../common';

const fetchActionPlanDetail = async (id) => {
  const [item, actionsRes] = await Promise.all([
    watcherApi.getActionPlan(id),
    watcherApi.listActionsDetail({ action_plan: id }).catch(() => ({ actions: [] })),
  ]);
  return {
    ...item,
    id: item.uuid,
    actions: actionsRes?.actions || [],
  };
};

export default function ActionPlanDetail() {
  const { id } = useParams();
  const statusMap = ACTION_PLAN_STATUS_MAP();

  return (
    <ResourceDetail
      breadcrumb={[
        t('Optimization'),
        { title: t('Action Plans'), path: '/optimization/action-plans-admin' },
      ]}
      backPath="/optimization/action-plans-admin"
      fetch={() => fetchActionPlanDetail(id)}
      info={(d) => [
        { label: t('UUID'), value: d.uuid, copyable: true },
        {
          label: t('Status'),
          value: d.state,
          render: (st) => {
            const conf = statusMap[st] || { label: st || '-', color: 'default' };
            return <Tag color={conf.color}>{conf.label}</Tag>;
          },
        },
        {
          label: t('Associated Audit'),
          value: d.audit_uuid,
          render: (aid) =>
            aid ? <Link to={`/optimization/audits-admin/detail/${aid}`}>{aid.slice(0, 8)}…</Link> : '-',
        },
        { label: t('Created At'), value: formatTime(d.created_at) },
        { label: t('Updated At'), value: formatTime(d.updated_at) },
      ]}
      actions={() => ({
        firstAction: startActionPlanAction(),
        moreActions: [{ action: cancelActionPlanAction() }],
      })}
      tabs={(d) => [
        {
          key: 'actions',
          label: t('Actions ({count})', { count: d.actions?.length || 0 }),
          render: () => (
            <Card title={t('Planned Optimization Actions')} variant="borderless">
              <Table
                rowKey="uuid"
                dataSource={d.actions || []}
                pagination={false}
                columns={[
                  {
                    title: t('Order'),
                    dataIndex: 'parents',
                    key: 'parents',
                    render: (_, __, idx) => idx + 1,
                  },
                  {
                    title: t('Action Type'),
                    dataIndex: 'action_type',
                    key: 'action_type',
                    render: (t) => <Tag color="blue">{t}</Tag>,
                  },
                  {
                    title: t('State'),
                    dataIndex: 'state',
                    key: 'state',
                    render: (st) => <Tag color={st === 'SUCCEEDED' ? 'success' : 'default'}>{st}</Tag>,
                  },
                  {
                    title: t('Action Parameters'),
                    dataIndex: 'input_parameters',
                    key: 'input_parameters',
                    render: (params) => (
                      <pre style={{ margin: 0, fontSize: 11 }}>
                        {typeof params === 'object' ? JSON.stringify(params, null, 2) : String(params || '-')}
                      </pre>
                    ),
                  },
                ]}
              />
            </Card>
          ),
        },
        {
          key: 'efficacy',
          label: t('Efficacy & Metadata'),
          render: () => (
            <DetailCard
              title={t('Efficacy Indicators')}
              column={{ xs: 1, sm: 2 }}
              items={[
                {
                  label: t('Global Efficacy'),
                  value: d.global_efficacy ? JSON.stringify(d.global_efficacy, null, 2) : '-',
                },
                {
                  label: t('Action Plan UUID'),
                  value: d.uuid,
                },
              ]}
            />
          ),
        },
      ]}
    />
  );
}
