import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Tag } from 'antd';
import { watcherApi } from '@/api/watcher';
import ResourceDetail from '@/components/ResourceDetail';
import DetailCard from '@/components/DetailCard';
import { JsonBlock } from '@/components/CodeBlock';
import { formatTime } from '@/components/ResourcePage';
import { t } from '@/core/i18n';
import { deleteAuditTemplateAction, launchAuditAction } from '../actions';
import RelatedAudits from '../Audits/RelatedAudits';

const fetchDetail = async (id) => {
  const item = await watcherApi.getAuditTemplate(id);
  return {
    ...item,
    id: item.uuid || item.name || id,
    goal_name: item.goal_name || item.goal_uuid || item.goal,
    strategy_name: item.strategy_name || item.strategy_uuid || item.strategy || '-',
  };
};

const hasContent = (v) => v && (Array.isArray(v) ? v.length > 0 : Object.keys(v).length > 0);

export default function AuditTemplateDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const onLaunched = () => setTimeout(() => navigate('/optimization/audits-admin'), 0);

  return (
    <ResourceDetail
      breadcrumb={[t('Optimization'), { title: t('Audit Templates'), path: '/optimization/audit-templates-admin' }]}
      backPath="/optimization/audit-templates-admin"
      fetch={() => fetchDetail(id)}
      actions={() => ({
        firstAction: launchAuditAction({ onLaunched }),
        moreActions: [{ action: deleteAuditTemplateAction() }],
      })}
      info={(d) => [
        { label: t('UUID'), value: d.uuid, copyable: true },
        { label: t('Name'), value: d.name },
        {
          label: t('Goal'),
          value: d.goal_name,
          render: (v) => <Tag color="blue">{v || '-'}</Tag>,
        },
        {
          label: t('Strategy'),
          value: d.strategy_name,
          render: (v) => (v && v !== '-' ? <Tag color="cyan">{v}</Tag> : '-'),
        },
        { label: t('Description'), value: d.description || '-' },
        { label: t('Created At'), value: formatTime(d.created_at) },
        { label: t('Updated At'), value: formatTime(d.updated_at) },
      ]}
      tabs={(d) => [
        {
          key: 'overview',
          label: t('Overview'),
          render: () => (
            <div>
              <DetailCard
                title={t('Template Configuration')}
                column={{ xs: 1, sm: 2 }}
                items={[
                  { label: t('Goal Name'), value: d.goal_name },
                  { label: t('Strategy Name'), value: d.strategy_name },
                  {
                    label: t('Default Parameters'),
                    value: d.extra_specs || d.parameters ? JSON.stringify(d.extra_specs || d.parameters, null, 2) : '-',
                  },
                ]}
              />
              <DetailCard
                title={t('Scope')}
                column={1}
                items={[
                  {
                    label: '',
                    render: () => (hasContent(d.scope) ? <JsonBlock value={d.scope} /> : t('Whole cluster')),
                  },
                ]}
              />
            </div>
          ),
        },
        {
          key: 'audits',
          label: t('Related audits'),
          render: () => <RelatedAudits params={{ audit_template: d.uuid }} />,
        },
      ]}
    />
  );
}
