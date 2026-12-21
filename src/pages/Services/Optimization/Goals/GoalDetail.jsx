import React from 'react';
import { useParams } from 'react-router-dom';
import { Card, Table } from 'antd';
import { watcherApi } from '@/api/services/watcher';
import ResourceDetail from '@/components/ResourceDetail';
import ResourcePage from '@/components/ResourcePage';
import { JsonBlock } from '@/components/CodeBlock';
import { t } from '@/core/i18n';
import { fetchStrategies, strategyColumns } from '../Strategies/StrategyList';
import { txt } from '../common';

const specRows = (spec) => (Array.isArray(spec) ? spec.filter((r) => r && typeof r === 'object') : []);

export default function GoalDetail() {
  const { id } = useParams();

  return (
    <ResourceDetail
      breadcrumb={[t('Optimization'), { title: t('Goals'), path: '/optimization/goals-admin' }]}
      backPath="/optimization/goals-admin"
      fetch={async () => {
        const g = await watcherApi.getGoal(id);
        return { ...g, id: g.uuid || g.name || id };
      }}
      info={(d) => [
        { label: t('UUID'), value: d.uuid, copyable: true },
        { label: t('Name'), value: d.name || '-' },
        { label: t('Verbose Name'), value: d.display_name || '-' },
      ]}
      tabs={(d) => [
        {
          key: 'efficacy',
          label: t('Efficacy specification'),
          render: () => (
            <Card title={t('Efficacy specification')} variant="borderless">
              <Table
                rowKey={(r, i) => `${r.name}-${i}`}
                dataSource={specRows(d.efficacy_specification)}
                pagination={false}
                size="small"
                columns={[
                  { title: t('Name'), dataIndex: 'name', key: 'name', render: txt },
                  { title: t('Description'), dataIndex: 'description', key: 'description', render: txt },
                  { title: t('Unit'), dataIndex: 'unit', key: 'unit', render: txt },
                  {
                    title: t('Schema'),
                    dataIndex: 'schema',
                    key: 'schema',
                    render: (v) => (v && typeof v === 'object' ? <JsonBlock value={v} maxHeight={200} /> : txt(v)),
                  },
                ]}
              />
            </Card>
          ),
        },
        {
          key: 'strategies',
          label: t('Related strategies'),
          render: () => (
            <ResourcePage embedded fetch={() => fetchStrategies({ goal: d.uuid })} columns={strategyColumns()} />
          ),
        },
      ]}
    />
  );
}
