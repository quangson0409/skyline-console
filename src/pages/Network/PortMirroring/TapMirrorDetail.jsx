import React from 'react';
import ResourceDetail from '@/components/ResourceDetail';
import DetailCard from '@/components/DetailCard';
import { useIsAdminPage } from '@/components/ResourcePage';
import { t } from '@/core/i18n';
import { adminSuffix, portLink } from '../common';
import { fetchTapMirror } from './data';
import { tapMirrorRowActions } from './actions';
import { formatDirections, mirrorTypeText } from './helpers';

const listPath = (isAdmin) => `/network/port-mirroring${adminSuffix(isAdmin)}?tab=tap_mirrors`;

export default function TapMirrorDetail() {
  const isAdmin = useIsAdminPage();
  const back = listPath(isAdmin);
  return (
    <ResourceDetail
      aliasPolicy="neutron:get_tap_mirror"
      breadcrumb={[t('Network'), { title: t('Port Mirroring'), path: back }]}
      backPath={back}
      title={(d) => d.name || d.id}
      fetch={fetchTapMirror}
      info={(d) => [
        { label: t('ID'), value: d.id, copyable: true },
        { label: t('Mirror Type'), value: mirrorTypeText()[d.mirror_type] || d.mirror_type },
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
                { label: t('Source Port'), value: d.port_id, render: () => portLink(d.port_id, d.port_name, isAdmin) },
                { label: t('Source Port ID'), value: d.port_id, copyable: true },
                { label: t('Remote IP'), value: d.remote_ip },
                { label: t('Directions'), value: formatDirections(d.directions) },
              ]}
            />
          ),
        },
      ]}
      actions={tapMirrorRowActions()}
    />
  );
}
