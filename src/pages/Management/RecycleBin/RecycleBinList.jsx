import React from 'react';
import { Tooltip } from 'antd';
import ResourcePage, {
  nameColumn,
  projectColumn,
  IdNameCell,
  formatTime,
  useIsAdminPage,
} from '@/components/ResourcePage';
import { useProjectMap } from '@/hooks/useProjectMap';
import { t } from '@/core/i18n';
import { sinceTime } from '@/components/ResourcePage/helpers';
import { recycleApi, recycleServerSide, fetchRecycleServers } from './recycleData';

/** Legacy pages/management/containers/RecycleBin (soft-deleted instances, tenant + administrator) */

const runEach = (fn) => async (target) => {
  const list = Array.isArray(target) ? target : [target];
  for (const it of list) {
    // eslint-disable-next-line no-await-in-loop
    await fn(it.id);
  }
};

export const recoverAction = () => ({
  id: 'Recover',
  type: 'confirm',
  policy: 'os_compute_api:os-deferred-delete:restore',
  title: t('Recover'),
  actionName: t('recover instance'),
  onSubmit: runEach(recycleApi.restore),
});

export const forceDeleteAction = () => ({
  id: 'delete',
  type: 'confirm',
  policy: 'os_compute_api:os-deferred-delete:force',
  title: t('Delete'),
  actionName: t('delete instance'),
  isDanger: true,
  onSubmit: runEach(recycleApi.forceDelete),
});

const listOf = (values) => (values && values.length ? values.map((it) => <div key={it}>{it}</div>) : '-');

export default function RecycleBinList() {
  const projectMap = useProjectMap();
  const isAdminPage = useIsAdminPage();
  return (
    <ResourcePage
      policy={isAdminPage ? 'os_compute_api:servers:index:get_all_tenants' : 'os_compute_api:servers:index'}
      title={t('Recycle Bin')}
      breadcrumb={[t('Maintenance'), t('Recycle Bin')]}
      description={t('Soft-deleted instances can be recovered until their reclaim time expires.')}
      fetch={fetchRecycleServers}
      serverSide={recycleServerSide}
      searchFields={['name', 'id', 'project_name']}
      columns={({ isAdmin }) =>
        [
          // sortKey: legacy backend sort keys, also valid Nova sort_key values
          {
            ...nameColumn({
              linkTo: (r) => `/management/${isAdmin ? 'recycle-bin-admin' : 'recycle-bin'}/detail/${r.id}`,
            }),
            sortKey: 'display_name',
          },
          isAdmin && {
            ...projectColumn(projectMap, 'project_id'),
            sortKey: 'project_id',
            title: t('Project ID/Name'),
            render: (v, r) => <IdNameCell id={v} name={r.project_name || projectMap[v]} bold={false} />,
          },
          {
            title: t('Image'),
            dataIndex: 'image_os_distro',
            key: 'image_os_distro',
            render: (v, r) =>
              v || r.image_name ? (
                <Tooltip title={r.image_name}>
                  <span>
                    {v ? <b style={{ marginRight: 6 }}>{v}</b> : null}
                    {r.image_name || ''}
                  </span>
                </Tooltip>
              ) : (
                '-'
              ),
          },
          { title: t('Fixed IP'), dataIndex: 'fixed_addresses', key: 'fixed_addresses', render: listOf },
          { title: t('Floating IP'), dataIndex: 'floating_addresses', key: 'floating_addresses', render: listOf },
          {
            title: t('Flavor'),
            dataIndex: 'flavor',
            key: 'flavor',
            render: (v) => (v && typeof v === 'object' ? v.original_name || v.name || v.id : v || '-'),
          },
          {
            title: t('Deleted At'),
            dataIndex: 'deleted_at',
            key: 'deleted_at',
            sortKey: 'updated_at',
            sorter: (a, b) => new Date(a.deleted_at || 0) - new Date(b.deleted_at || 0),
            render: (v) => <Tooltip title={formatTime(v)}>{sinceTime(v)}</Tooltip>,
          },
          {
            title: t('Expired Time'),
            dataIndex: 'reclaim_timestamp',
            key: 'reclaim_timestamp',
            render: (v) => (v ? formatTime(new Date(Number(v)).toISOString()) : '-'),
          },
        ].filter(Boolean)
      }
      filterParams={[
        { name: 'name', label: t('Name') },
        ...(isAdminPage ? [{ name: 'project_name', label: t('Project Name') }] : []),
      ]}
      batchActions={[recoverAction(), forceDeleteAction()]}
      rowActions={{ firstAction: recoverAction(), moreActions: [{ action: forceDeleteAction() }] }}
    />
  );
}
