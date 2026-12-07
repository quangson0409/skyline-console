import React from 'react';
import ResourcePage from '@/components/ResourcePage';
import { t } from '@/core/i18n';
import {
  fetchNetworkLogs,
  networkLogColumns,
  networkLogFilters,
  createNetworkLogAction,
  deleteNetworkLogAction,
  networkLogRowActions,
} from './helpers';

export default function NetworkLogList() {
  return (
    <ResourcePage
      policy="get_log"
      title={t('Network Logs')}
      breadcrumb={[t('Network'), t('Network Logs')]}
      description={t('Log the packets that security groups accept or drop.')}
      fetch={fetchNetworkLogs}
      columns={networkLogColumns()}
      filterParams={networkLogFilters()}
      primaryActions={[createNetworkLogAction()]}
      batchActions={[deleteNetworkLogAction()]}
      rowActions={networkLogRowActions()}
    />
  );
}
