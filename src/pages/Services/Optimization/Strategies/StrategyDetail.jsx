import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { watcherApi } from '@/api/services/watcher';
import ResourceDetail from '@/components/ResourceDetail';
import DetailCard from '@/components/DetailCard';
import { JsonBlock } from '@/components/CodeBlock';
import { t } from '@/core/i18n';

const hasSpec = (spec) => spec && typeof spec === 'object' && Object.keys(spec).length > 0;

export default function StrategyDetail() {
  const { id } = useParams();

  return (
    <ResourceDetail
      breadcrumb={[t('Optimization'), { title: t('Strategies'), path: '/optimization/strategies-admin' }]}
      backPath="/optimization/strategies-admin"
      fetch={async () => {
        const s = await watcherApi.getStrategy(id);
        return { ...s, id: s.uuid || s.name || id };
      }}
      info={(d) => [
        { label: t('UUID'), value: d.uuid, copyable: true },
        { label: t('Name'), value: d.name || '-' },
        { label: t('Verbose Name'), value: d.display_name || '-' },
        {
          label: t('Goal'),
          value: d.goal_name,
          render: (g) =>
            d.goal_uuid ? (
              <Link to={`/optimization/goals-admin/detail/${d.goal_uuid}`}>{g || d.goal_uuid}</Link>
            ) : (
              g || '-'
            ),
        },
      ]}
      tabs={(d) => [
        {
          key: 'parameters',
          label: t('Parameters Specification'),
          render: () => (
            <DetailCard
              title={t('Parameters Specification')}
              column={1}
              items={[
                {
                  label: t('Parameters Spec'),
                  render: () =>
                    hasSpec(d.parameters_spec) ? <JsonBlock value={d.parameters_spec} maxHeight={640} /> : '-',
                },
              ]}
            />
          ),
        },
      ]}
    />
  );
}
