/**
 * Old and new value of each resource of a custom quota request (see quotaChanges in requestHelpers.js).
 */
import React from 'react';
import { Typography } from 'antd';
import { useTranslation } from '@/core/i18n';
import { QUOTA_LABELS } from './requestHelpers';

const show = (v) => (v === undefined || v === null ? '?' : v === -1 ? '∞' : v);

export default function QuotaChanges({ changes = [] }) {
  const { t } = useTranslation();
  return (
    <div>
      {changes.map((c) => (
        <div key={c.key} style={{ whiteSpace: 'nowrap' }}>
          {t(QUOTA_LABELS[c.service]?.[c.resource] || c.resource)}:{' '}
          <Typography.Text type="secondary">{show(c.from)}</Typography.Text> → <b>{show(c.to)}</b>
        </div>
      ))}
    </div>
  );
}
