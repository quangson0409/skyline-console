import React from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { Button, Tag } from 'antd';
import { ExportOutlined } from '@ant-design/icons';
import { watcherApi } from '@/api/services/watcher';
import ResourceDetail from '@/components/ResourceDetail';
import DetailCard from '@/components/DetailCard';
import { JsonBlock } from '@/components/CodeBlock';
import { formatTime } from '@/components/ResourcePage';
import { t } from '@/core/i18n';
import { AUDIT_STATUS_MAP, isAuditTransition } from '../common';
import { cancelAuditAction, deleteAuditAction, goToActionPlanAction } from '../actions';
import RelatedActionPlans from '../ActionPlans/RelatedActionPlans';

const fetchAuditDetail = async (id) => {
  const item = await watcherApi.getAudit(id);
  let actionPlan = null;
  try {
    const apList = await watcherApi.listActionPlans({
      audit_uuid: id,
      limit: 1,
      sort_key: 'created_at',
      sort_dir: 'desc',
    });
    actionPlan = apList?.action_plans?.[0] || null;
  } catch {
    // ignore
  }
  return {
    ...item,
    id: item.uuid || id,
    actionPlan,
  };
};

const hasParams = (p) => p && typeof p === 'object' && Object.keys(p).length > 0;

export default function AuditDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const statusMap = AUDIT_STATUS_MAP();

  return (
    <ResourceDetail
      breadcrumb={[t('Optimization'), { title: t('Audits'), path: '/optimization/audits-admin' }]}
      backPath="/optimization/audits-admin"
      fetch={() => fetchAuditDetail(id)}
      isTransition={isAuditTransition}
      actions={() => ({
        firstAction: goToActionPlanAction(navigate),
        moreActions: [{ action: cancelAuditAction() }, { action: deleteAuditAction() }],
      })}
      info={(d) => [
        { label: t('UUID'), value: d.uuid, copyable: true },
        { label: t('Name'), value: d.name || '-' },
        {
          label: t('Status'),
          value: d.state,
          render: (st) => {
            const conf = statusMap[st] || { label: st || '-', color: 'default' };
            return <Tag color={conf.color}>{conf.label}</Tag>;
          },
        },
        { label: t('Type'), value: d.audit_type },
        { label: t('Interval'), value: d.interval || '-' },
        { label: t('Goal'), value: d.goal_name || d.goal_uuid || '-' },
        { label: t('Strategy'), value: d.strategy_name || d.strategy_uuid || '-' },
        { label: t('Auto Trigger'), value: d.auto_trigger ? t('Yes') : t('No') },
        { label: t('Start Time'), value: d.start_time ? formatTime(d.start_time) : '-' },
        { label: t('End Time'), value: d.end_time ? formatTime(d.end_time) : '-' },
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
                title={t('Audit Result & Generated Action Plan')}
                column={{ xs: 1, sm: 2 }}
                items={[
                  {
                    label: t('Generated Action Plan'),
                    value: d.actionPlan ? d.actionPlan.uuid : '-',
                    render: (apId) =>
                      d.actionPlan ? (
                        <Link to={`/optimization/action-plans-admin/detail/${apId}`}>
                          <Button type="primary" size="small" icon={<ExportOutlined />}>
                            {t('View Action Plan')} ({String(apId).slice(0, 8)})
                          </Button>
                        </Link>
                      ) : (
                        t('No action plan produced (Cluster optimal or Audit pending)')
                      ),
                  },
                ]}
              />
              <DetailCard
                title={t('Parameters')}
                column={1}
                items={[
                  {
                    label: t('Parameters'),
                    render: () => (hasParams(d.parameters) ? <JsonBlock value={d.parameters} /> : '-'),
                  },
                ]}
              />
            </div>
          ),
        },
        {
          key: 'action-plans',
          label: t('Action Plans'),
          render: () => <RelatedActionPlans auditUuid={d.uuid} />,
        },
      ]}
    />
  );
}
