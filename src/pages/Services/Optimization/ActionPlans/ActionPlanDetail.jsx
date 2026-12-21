import React from 'react';
import { useParams, Link } from 'react-router-dom';
import { Card, Table, Tag } from 'antd';
import { watcherApi } from '@/api/services/watcher';
import ResourceDetail from '@/components/ResourceDetail';
import DetailCard from '@/components/DetailCard';
import { JsonBlock } from '@/components/CodeBlock';
import { formatTime } from '@/components/ResourcePage';
import { t } from '@/core/i18n';
import {
  ACTION_PLAN_STATUS_MAP,
  cancelActionPlanAction,
  txt,
  isActionPlanTransition,
  startActionPlanAction,
} from '../common';
import { efficacyRows } from '../payloads';

const fetchActionPlanDetail = async (id) => {
  const [item, actionsRes] = await Promise.all([
    watcherApi.getActionPlan(id),
    // filter is `action_plan_uuid` (`action_plan=` answers 400); follows `next` past max_limit
    watcherApi.listAllActions({ action_plan_uuid: id }).catch(() => ({ actions: [] })),
  ]);
  return {
    ...item,
    id: item.uuid || id,
    actions: actionsRes?.actions || [],
  };
};

const shortId = (v) => (v ? `${txt(v).slice(0, 8)}…` : '-');

/** name / value / unit / description table (Horizon RelatedEfficacyIndicatorsTable + _global_efficacy) */
const EfficacyTable = ({ value }) => (
  <Table
    rowKey={(r, i) => `${r.name}-${i}`}
    dataSource={efficacyRows(value)}
    pagination={false}
    size="small"
    columns={[
      { title: t('Name'), dataIndex: 'name', key: 'name', render: txt },
      { title: t('Description'), dataIndex: 'description', key: 'description', render: txt },
      { title: t('Unit'), dataIndex: 'unit', key: 'unit', render: txt },
      { title: t('Value'), dataIndex: 'value', key: 'value', render: txt },
    ]}
  />
);

export default function ActionPlanDetail() {
  const { id } = useParams();
  const statusMap = ACTION_PLAN_STATUS_MAP();

  return (
    <ResourceDetail
      breadcrumb={[t('Optimization'), { title: t('Action Plans'), path: '/optimization/action-plans-admin' }]}
      backPath="/optimization/action-plans-admin"
      fetch={() => fetchActionPlanDetail(id)}
      isTransition={isActionPlanTransition}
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
            aid ? (
              <Link to={`/optimization/audits-admin/detail/${encodeURIComponent(aid)}`}>{txt(aid).slice(0, 8)}…</Link>
            ) : (
              '-'
            ),
        },
        { label: t('Strategy'), value: d.strategy_name || d.strategy_uuid || '-' },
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
                    key: 'order',
                    render: (_, __, idx) => idx + 1,
                  },
                  {
                    title: t('UUID'),
                    dataIndex: 'uuid',
                    key: 'uuid',
                    render: (v) => <span title={v}>{shortId(v)}</span>,
                  },
                  {
                    title: t('Action Type'),
                    dataIndex: 'action_type',
                    key: 'action_type',
                    render: (v) => <Tag color="blue">{txt(v)}</Tag>,
                  },
                  {
                    title: t('State'),
                    dataIndex: 'state',
                    key: 'state',
                    render: (st) => <Tag color={st === 'SUCCEEDED' ? 'success' : 'default'}>{txt(st)}</Tag>,
                  },
                  {
                    title: t('Parents'),
                    dataIndex: 'parents',
                    key: 'parents',
                    render: (parents) =>
                      Array.isArray(parents) && parents.length
                        ? parents.map((p) => (
                            <Tag key={p} title={p}>
                              {shortId(p)}
                            </Tag>
                          ))
                        : '-',
                  },
                  {
                    title: t('Action Parameters'),
                    dataIndex: 'input_parameters',
                    key: 'input_parameters',
                    render: (params) =>
                      params && typeof params === 'object' ? (
                        <JsonBlock value={params} maxHeight={200} />
                      ) : (
                        String(params || '-')
                      ),
                  },
                ]}
              />
            </Card>
          ),
        },
        {
          key: 'indicators',
          label: t('Efficacy Indicators'),
          render: () => (
            <Card title={t('Related Efficacy Indicators')} variant="borderless">
              <EfficacyTable value={d.efficacy_indicators} />
            </Card>
          ),
        },
        {
          key: 'efficacy',
          label: t('Efficacy & Metadata'),
          render: () => (
            <div>
              <Card title={t('Global Efficacy')} variant="borderless" style={{ marginBottom: 16 }}>
                <EfficacyTable value={d.global_efficacy} />
              </Card>
              <DetailCard
                title={t('Efficacy Indicators')}
                column={{ xs: 1, sm: 2 }}
                items={[{ label: t('Action Plan UUID'), value: d.uuid }]}
              />
            </div>
          ),
        },
      ]}
    />
  );
}
