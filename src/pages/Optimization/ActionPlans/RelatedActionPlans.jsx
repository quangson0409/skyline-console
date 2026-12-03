import React from 'react';
import ResourcePage from '@/components/ResourcePage';
import { isActionPlanTransition } from '../common';
import { actionPlanColumns, actionPlanRowActions, fetchActionPlans } from './ActionPlanList';

/** Horizon RelatedActionPlansTable: action plans filtered server-side (e.g. { audit: uuid }) */
export default function RelatedActionPlans({ params }) {
  return (
    <ResourcePage
      embedded
      fetch={() => fetchActionPlans(params)}
      isTransition={isActionPlanTransition}
      columns={actionPlanColumns()}
      rowActions={actionPlanRowActions}
    />
  );
}
