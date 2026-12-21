import React, { useMemo } from 'react';
import ResourcePage from '@/components/ResourcePage';
import { isActionPlanTransition } from '../common';
import { actionPlanColumns, actionPlanRowActions, actionPlanServerSide } from './ActionPlanList';

/** Horizon RelatedActionPlansTable: the plans of one audit, paged server-side (filter audit_uuid) */
export default function RelatedActionPlans({ auditUuid }) {
  const serverSide = useMemo(() => actionPlanServerSide({ auditUuid }), [auditUuid]);
  return (
    <ResourcePage
      embedded
      serverSide={serverSide}
      isTransition={isActionPlanTransition}
      columns={actionPlanColumns()}
      rowActions={actionPlanRowActions}
    />
  );
}
