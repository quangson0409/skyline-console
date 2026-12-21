import React from 'react';
import { Tag } from 'antd';
import { Link, useSearchParams } from 'react-router-dom';
import { watcherApi } from '@/api/services/watcher';
import ResourcePage, { textColumn } from '@/components/ResourcePage';
import { t } from '@/core/i18n';

export const mapStrategy = (s) => ({ ...s, id: s.uuid || s.name });

export const fetchStrategies = async (params) => {
  try {
    const res = await watcherApi.listStrategiesDetail(params);
    return (res?.strategies || []).map(mapStrategy);
  } catch {
    const res = await watcherApi.listStrategies(params);
    return (res?.strategies || []).map(mapStrategy);
  }
};

/** Horizon StrategiesTable: UUID, Name, Verbose Name, Goal */
export const strategyColumns = () => [
  {
    title: t('UUID'),
    dataIndex: 'uuid',
    key: 'uuid',
    render: (uuid) =>
      uuid ? (
        <Link to={`/optimization/strategies-admin/detail/${uuid}`} style={{ fontWeight: 600 }}>
          {uuid.slice(0, 13)}…
        </Link>
      ) : (
        '-'
      ),
  },
  textColumn(t('Name'), 'name'),
  textColumn(t('Verbose Name'), 'display_name'),
  {
    title: t('Goal'),
    dataIndex: 'goal_name',
    key: 'goal_name',
    render: (g, r) =>
      r.goal_uuid ? (
        <Link to={`/optimization/goals-admin/detail/${r.goal_uuid}`}>
          <Tag color="purple">{g || r.goal_uuid}</Tag>
        </Link>
      ) : (
        <Tag color="purple">{g || '-'}</Tag>
      ),
  },
];

export default function StrategyList() {
  // Horizon StrategiesFilterAction "Goal =" is a server-side filter: ?goal=<uuid or name>
  const [searchParams] = useSearchParams();
  const goal = searchParams.get('goal') || '';

  return (
    <ResourcePage
      key={goal}
      title={t('Strategies')}
      description={t('Algorithms the Watcher Decision Engine uses to reach an optimization goal.')}
      breadcrumb={[t('Optimization'), t('Strategies')]}
      fetch={() => fetchStrategies(goal ? { goal } : undefined)}
      columns={strategyColumns()}
      filterParams={[
        { name: 'name', label: t('Name') },
        { name: 'goal_name', label: t('Goal') },
      ]}
    />
  );
}
