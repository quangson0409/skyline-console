import React from 'react';
import { useNavigate } from 'react-router-dom';
import ResourcePage from '@/components/ResourcePage';
import { isAuditTransition } from '../common';
import { auditColumns, auditRowActions, fetchAudits } from './AuditList';

/** Horizon RelatedAuditsTable: audits filtered server-side (e.g. { audit_template: uuid }) */
export default function RelatedAudits({ params }) {
  const navigate = useNavigate();
  return (
    <ResourcePage
      embedded
      fetch={() => fetchAudits(params)}
      isTransition={isAuditTransition}
      columns={auditColumns()}
      rowActions={() => auditRowActions(navigate)}
    />
  );
}
