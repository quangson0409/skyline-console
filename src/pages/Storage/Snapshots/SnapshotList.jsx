import React from 'react';
import ResourcePage from '@/components/ResourcePage';
import { useProjectMap } from '@/hooks/useProjectMap';
import { t } from '@/core/i18n';
import { useIsAdminPage } from '@/components/ResourcePage/helpers';
import { MetricCards } from '@/components/charts/MetricCards';
import { useRemoteCounts } from '@/hooks/useServerPaging';
import {
  fetchSnapshots,
  snapshotActionConfigs,
  snapshotColumns,
  snapshotFilters,
  snapshotServerSide,
  SNAPSHOT_LIST_POLICY,
} from '../resources/snapshots';

function SnapshotMetrics({ data, countBy, isAdmin, projectId, total }) {
  const counts = useRemoteCounts(
    countBy,
    // the extension expects upper case snapshot statuses (same keys as the Status filter)
    { total: {}, available: { status: 'AVAILABLE' } },
    `${isAdmin}-${projectId}-${total}-${Math.floor(Date.now() / 30000)}`
  );
  const pick = (value, fallback) => (typeof value === 'number' ? value : fallback);
  return (
    <MetricCards
      items={[
        { label: t('Total Snapshots'), value: pick(counts.total, data.length) },
        {
          // only the current page is loaded; cinder has no snapshot size summary
          label: countBy ? t('Total Size (current page)') : t('Total Size'),
          value: data.reduce((acc, s) => acc + (s.size || 0), 0),
          unit: 'GiB',
          color: '#0068ff',
        },
        {
          label: t('Available'),
          value: pick(counts.available, data.filter((s) => s.status === 'available').length),
          color: '#10b981',
        },
      ]}
    />
  );
}

export default function SnapshotList() {
  const projectMap = useProjectMap();
  const isAdminPage = useIsAdminPage();
  return (
    <ResourcePage
      policy={SNAPSHOT_LIST_POLICY}
      title={t('Volume Snapshots')}
      breadcrumb={[t('Storage'), t('Volume Snapshots')]}
      description={t('Point-in-time copies of persistent block storage volumes.')}
      fetch={fetchSnapshots}
      serverSide={snapshotServerSide}
      header={({ data, countBy, isAdmin, projectId, total }) => (
        <SnapshotMetrics data={data} countBy={countBy} isAdmin={isAdmin} projectId={projectId} total={total} />
      )}
      columns={({ isAdmin }) => snapshotColumns({ isAdmin, projectMap })}
      searchFields={['name', 'id', 'volume_name', 'volume_id']}
      filterParams={snapshotFilters({ isAdmin: isAdminPage })}
      primaryActions={(ctx) => snapshotActionConfigs(ctx).primaryActions}
      batchActions={(ctx) => snapshotActionConfigs(ctx).batchActions}
      rowActions={(ctx) => snapshotActionConfigs(ctx).rowActions}
      interval={15000}
    />
  );
}
