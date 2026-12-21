import React from 'react';
import ResourcePage from '@/components/ResourcePage';
import { useProjectMap } from '@/hooks/useProjectMap';
import { t } from '@/core/i18n';
import { useIsAdminPage } from '@/components/ResourcePage/helpers';
import {
  backupColumns,
  backupFilters,
  backupRowActions,
  backupServerSide,
  createBackupAction,
  deleteBackupAction,
  fetchBackups,
  BACKUP_LIST_POLICY,
} from '../resources/backups';

export default function BackupList() {
  const projectMap = useProjectMap();
  const isAdminPage = useIsAdminPage();

  return (
    <ResourcePage
      title={t('Volume Backups')}
      breadcrumb={[t('Storage'), t('Volume Backups')]}
      description={t('Full and incremental backups of block storage volumes.')}
      policy={BACKUP_LIST_POLICY}
      fetch={fetchBackups}
      serverSide={backupServerSide}
      columns={({ isAdmin }) => backupColumns({ isAdmin, projectMap })}
      filterParams={backupFilters({ isAdmin: isAdminPage })}
      primaryActions={({ isAdmin }) => (isAdmin ? [] : [createBackupAction()])}
      batchActions={[deleteBackupAction()]}
      rowActions={({ isAdmin }) => backupRowActions({ isAdmin })}
      interval={15000}
    />
  );
}
