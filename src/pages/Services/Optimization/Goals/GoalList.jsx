import React, { useState } from 'react';
import { Tabs, Tag } from 'antd';
import { Link } from 'react-router-dom';
import { watcherApi } from '@/api/services/watcher';
import ResourcePage from '@/components/ResourcePage';
import { t } from '@/core/i18n';

export default function GoalList() {
  const [activeTab, setActiveTab] = useState('goals');

  const fetchGoals = async () => {
    try {
      const res = await watcherApi.listGoalsDetail();
      return (res?.goals || []).map((g) => ({ ...g, id: g.uuid || g.name }));
    } catch {
      const res = await watcherApi.listGoals();
      return (res?.goals || []).map((g) => ({ ...g, id: g.uuid || g.name }));
    }
  };

  const fetchStrategies = async () => {
    try {
      const res = await watcherApi.listStrategiesDetail();
      return (res?.strategies || []).map((s) => ({ ...s, id: s.uuid || s.name }));
    } catch {
      const res = await watcherApi.listStrategies();
      return (res?.strategies || []).map((s) => ({ ...s, id: s.uuid || s.name }));
    }
  };

  return (
    <div style={{ padding: '0 4px' }}>
      <div style={{ marginBottom: 16 }}>
        <h1 className="page-title" style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>
          {t('Optimization Goals & Strategies')}
        </h1>
        <p style={{ margin: '4px 0 0', color: 'var(--sk-text-tertiary)' }}>
          {t('Explore supported optimization algorithms and target goals provided by the Watcher Decision Engine.')}
        </p>
      </div>

      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          {
            key: 'goals',
            label: t('Optimization Goals'),
            children: (
              <ResourcePage
                embedded
                fetch={fetchGoals}
                columns={[
                  {
                    title: t('Goal Name'),
                    dataIndex: 'name',
                    key: 'name',
                    render: (n, r) => (
                      <Link to={`/optimization/goals-admin/detail/${r.uuid || r.name}`}>
                        <Tag color="blue" style={{ fontWeight: 600 }}>
                          {n}
                        </Tag>
                      </Link>
                    ),
                  },
                  {
                    title: t('Display Name'),
                    dataIndex: 'display_name',
                    key: 'display_name',
                    render: (v) => v || '-',
                  },
                  {
                    title: t('Efficacy Specification'),
                    dataIndex: 'efficacy_specification',
                    key: 'efficacy_specification',
                    render: (spec) => (spec && Object.keys(spec).length ? JSON.stringify(spec) : '-'),
                  },
                ]}
              />
            ),
          },
          {
            key: 'strategies',
            label: t('Optimization Strategies'),
            children: (
              <ResourcePage
                embedded
                fetch={fetchStrategies}
                columns={[
                  {
                    title: t('Strategy Name'),
                    dataIndex: 'name',
                    key: 'name',
                    render: (n, r) => (
                      <Link to={`/optimization/strategies-admin/detail/${r.uuid || r.name}`}>
                        <Tag color="cyan" style={{ fontWeight: 600 }}>
                          {n}
                        </Tag>
                      </Link>
                    ),
                  },
                  {
                    title: t('Display Name'),
                    dataIndex: 'display_name',
                    key: 'display_name',
                    render: (v) => v || '-',
                  },
                  {
                    title: t('Associated Goal'),
                    dataIndex: 'goal_name',
                    key: 'goal_name',
                    render: (g) => <Tag color="purple">{g || '-'}</Tag>,
                  },
                  {
                    title: t('Parameters Specification'),
                    dataIndex: 'parameters_spec',
                    key: 'parameters_spec',
                    render: (spec) =>
                      spec && Object.keys(spec).length ? (
                        <pre style={{ margin: 0, fontSize: 11 }}>{JSON.stringify(spec, null, 2)}</pre>
                      ) : (
                        '-'
                      ),
                  },
                ]}
              />
            ),
          },
        ]}
      />
    </div>
  );
}
