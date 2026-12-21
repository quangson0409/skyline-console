import React from 'react';
import ResourceDetail from '@/components/ResourceDetail';
import DetailCard from '@/components/DetailCard';
import { useIsAdminPage } from '@/components/ResourcePage';
import { t } from '@/core/i18n';
import { adminSuffix, portLink } from '../common';
import { fetchTapService } from './data';
import { tapServiceRowActions } from './actions';
import { isTaasTransition, taasStatus } from './helpers';
import { TapFlowsTab } from './tabs';

const listPath = (isAdmin) => `/network/port-mirroring${adminSuffix(isAdmin)}?tab=tap_services`;

export default function TapServiceDetail() {
  const isAdmin = useIsAdminPage();
  const back = listPath(isAdmin);
  return (
    <ResourceDetail
      aliasPolicy="neutron:get_tap_service"
      breadcrumb={[t('Network'), { title: t('Port Mirroring'), path: back }]}
      backPath={back}
      title={(d) => d.name || d.id}
      fetch={fetchTapService}
      isTransition={isTaasTransition}
      info={(d) => [
        { label: t('ID'), value: d.id, copyable: true },
        { label: t('Status'), value: taasStatus()[d.status] || d.status },
        { label: t('Project ID'), value: d.project_id, copyable: true },
      ]}
      tabs={(d) => [
        {
          key: 'detail',
          label: t('Detail'),
          render: () => (
            <DetailCard
              title={t('Detail Info')}
              items={[
                { label: t('Name'), value: d.name },
                { label: t('Description'), value: d.description },
                {
                  label: t('Destination Port'),
                  value: d.port_id,
                  render: () => portLink(d.port_id, d.port_name, isAdmin),
                },
                { label: t('Destination Port ID'), value: d.port_id, copyable: true },
              ]}
            />
          ),
        },
        { key: 'tap_flows', label: t('Tap Flows'), render: () => <TapFlowsTab tapServiceId={d.id} /> },
      ]}
      actions={tapServiceRowActions()}
    />
  );
}
