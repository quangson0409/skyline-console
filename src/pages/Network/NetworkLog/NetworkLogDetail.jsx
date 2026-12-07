import React from 'react';
import { Link } from 'react-router-dom';
import ResourceDetail from '@/components/ResourceDetail';
import DetailCard from '@/components/DetailCard';
import { formatTime, yesNo } from '@/components/ResourcePage';
import { t } from '@/core/i18n';
import { fetchNetworkLogDetail, logDashboardUrl, networkLogRowActions } from './helpers';

function DetailInfoTab({ detail: d }) {
  return (
    <DetailCard
      title={t('Detail Info')}
      items={[
        { label: t('Name'), value: d.name },
        { label: t('Description'), value: d.description },
        { label: t('Project ID'), value: d.project_id, copyable: true },
        { label: t('Project Name'), value: d.project_name },
        { label: t('Resource Type'), value: d.resource_type },
        {
          label: t('Security Group'),
          value: d.resource_id,
          render: () =>
            d.resource_id ? (
              <Link to={`/network/security-group-admin/detail/${d.resource_id}`}>{d.sg_name || d.resource_id}</Link>
            ) : (
              t('All security groups')
            ),
        },
        { label: t('Resource ID'), value: d.resource_id },
        {
          label: t('Port'),
          value: d.target_id,
          render: () =>
            d.target_id ? (
              <Link to={`/network/port-admin/detail/${d.target_id}`}>{d.port_name || d.target_id}</Link>
            ) : (
              '-'
            ),
        },
        { label: t('Target ID'), value: d.target_id },
        { label: t('Event'), value: d.event },
        { label: t('Enabled'), value: yesNo(d.enabled) },
        { label: t('Created At'), value: formatTime(d.created_at) },
        { label: t('Updated At'), value: formatTime(d.updated_at) },
      ]}
    />
  );
}

export default function NetworkLogDetail() {
  return (
    <ResourceDetail
      policy="get_log"
      breadcrumb={[t('Network'), { title: t('Network Logs'), path: '/network/network-log-admin' }]}
      backPath="/network/network-log-admin"
      title={(d) => d.name || d.id}
      fetch={(id) => fetchNetworkLogDetail(id)}
      info={(d) => {
        const url = logDashboardUrl(import.meta.env.VITE_LOG_DASHBOARD_URL, d);
        const items = [
          { label: t('ID'), value: d.id, copyable: true },
          { label: t('Project ID'), value: d.project_id, copyable: true },
          { label: t('Enabled'), value: yesNo(d.enabled) },
        ];
        if (url) {
          items.push({
            label: t('View logs'),
            value: url,
            render: () => (
              <a href={url} target="_blank" rel="noreferrer">
                {t('View logs')}
              </a>
            ),
          });
        }
        return items;
      }}
      tabs={(d) => [{ key: 'networkLogDetailAdmin', label: t('Detail'), render: () => <DetailInfoTab detail={d} /> }]}
      actions={networkLogRowActions()}
    />
  );
}
