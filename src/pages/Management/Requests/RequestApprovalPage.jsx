/**
 * Request Approval (admin) - /management/request-admin. Quota and project requests sent from /management/request,
 * read from Adjutant (GET /v1/tasks, admin role). Approve applies the change at once (POST /v1/tasks/<uuid>);
 * Cancel drops the request (DELETE). See docs/ADJUTANT.md.
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  App as AntApp,
  Breadcrumb,
  Button,
  Card,
  Descriptions,
  Popconfirm,
  Segmented,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { CheckOutlined, CloseOutlined, ReloadOutlined, WarningOutlined } from '@ant-design/icons';
import { useTranslation } from '@/core/i18n';
import { adjutantApi, isAdjutantUnavailable } from '@/api/console/adjutant';
import { STATUS_COLORS, requestRow } from './requestHelpers';
import QuotaChanges from './QuotaChanges';

const fmtDate = (v) => (v ? new Date(v).toLocaleString() : '-');
const TYPE_LABELS = {
  update_quota: 'Quota Change',
  request_custom_quota: 'Custom Quota',
  request_project: 'New Project',
};
const STATUS_LABELS = { pending: 'Pending', approved: 'Approved', completed: 'Completed', cancelled: 'Cancelled' };

export default function RequestApprovalPage() {
  const { t } = useTranslation();
  const { message } = AntApp.useApp();
  const [status, setStatus] = useState('pending');
  const [rows, setRows] = useState([]);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adjutantApi.listTasks({ status });
      setRows((res?.tasks || []).map(requestRow));
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [status]);
  useEffect(() => {
    load();
  }, [load]);

  const run = async (row, fn, okText) => {
    setBusy(row.uuid);
    try {
      await fn(row.uuid);
      message.success(okText);
      load();
    } catch (e) {
      message.error(e.message || t('Request failed'));
    } finally {
      setBusy(null);
    }
  };

  const columns = [
    {
      title: t('Type'),
      dataIndex: 'type',
      width: 130,
      render: (v, row) => <Tag color={row.isQuota ? 'purple' : 'cyan'}>{t(TYPE_LABELS[v] || v)}</Tag>,
    },
    {
      title: t('Request'),
      dataIndex: 'summary',
      render: (v, row) =>
        row.type === 'request_custom_quota' ? (
          <span>
            <QuotaChanges changes={row.changes} />
            {row.reason && <div style={{ color: 'var(--sk-text-tertiary)' }}>{row.reason}</div>}
          </span>
        ) : row.type === 'update_quota' ? (
          <span>
            {t('Size')}: <b>{v}</b>
            {row.regions.length > 0 && <Typography.Text type="secondary"> ({row.regions.join(', ')})</Typography.Text>}
          </span>
        ) : (
          <span>
            <b>{v}</b>
            {row.description && <div style={{ color: 'var(--sk-text-tertiary)' }}>{row.description}</div>}
          </span>
        ),
    },
    { title: t('Requested by'), dataIndex: 'requester', width: 150 },
    {
      title: t('Project'),
      dataIndex: 'requesterProject',
      width: 180,
      render: (v, row) => (row.isQuota ? <b>{v}</b> : <Typography.Text type="secondary">{v}</Typography.Text>),
    },
    { title: t('Created At'), dataIndex: 'created', width: 170, render: fmtDate },
    {
      title: t('Status'),
      dataIndex: 'status',
      width: 120,
      render: (v, row) => (
        <Space size={4}>
          <Tag color={STATUS_COLORS[v]}>{t(STATUS_LABELS[v] || v)}</Tag>
          {!row.valid && (
            <Tooltip title={t('Adjutant marked this request invalid: see the notes')}>
              <WarningOutlined style={{ color: 'var(--ant-color-warning, #faad14)' }} />
            </Tooltip>
          )}
        </Space>
      ),
    },
    {
      title: t('Actions'),
      key: 'actions',
      width: 200,
      render: (_, row) =>
        row.status === 'pending' ? (
          <Space>
            <Popconfirm
              title={t('Approve this request?')}
              description={
                row.isQuota
                  ? t('The quota of the project is changed at once.')
                  : t('The project is created at once and the requester becomes its owner.')
              }
              onConfirm={() => run(row, adjutantApi.approveTask, t('Request approved'))}
            >
              <Button size="small" type="primary" icon={<CheckOutlined />} loading={busy === row.uuid}>
                {t('Approve')}
              </Button>
            </Popconfirm>
            <Popconfirm
              title={t('Cancel this request?')}
              onConfirm={() => run(row, adjutantApi.cancelTask, t('Request cancelled'))}
            >
              <Button size="small" danger icon={<CloseOutlined />} disabled={busy === row.uuid}>
                {t('Cancel')}
              </Button>
            </Popconfirm>
          </Space>
        ) : null,
    },
  ];

  return (
    <div style={{ maxWidth: 1600, margin: '0 auto' }}>
      <Breadcrumb
        items={[{ title: t('Identity') }, { title: t('Request Approval') }]}
        style={{ marginBottom: 16, fontSize: 13 }}
      />
      <div style={{ marginBottom: 20 }}>
        <h1 className="page-title" style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>
          {t('Request Approval')}
        </h1>
        <div style={{ marginTop: 4, color: 'var(--sk-text-tertiary)' }}>
          {t('Quota and project requests from users. Approving applies the change at once.')}
        </div>
      </div>
      <Card variant="borderless" style={{ borderRadius: 8 }}>
        <Space style={{ marginBottom: 12 }}>
          <Segmented
            value={status}
            onChange={setStatus}
            options={[
              { value: 'pending', label: t('Pending') },
              { value: 'all', label: t('All') },
            ]}
          />
          <Button icon={<ReloadOutlined />} onClick={load} loading={loading} />
        </Space>
        {error && (
          <Alert
            style={{ marginBottom: 12 }}
            type={isAdjutantUnavailable(error) ? 'warning' : 'error'}
            showIcon
            message={isAdjutantUnavailable(error) ? t('Request service is not available') : error.message}
          />
        )}
        <Table
          rowKey="key"
          size="middle"
          loading={loading}
          columns={columns}
          dataSource={rows}
          pagination={{ pageSize: 20, hideOnSinglePage: true }}
          expandable={{
            rowExpandable: (row) => row.notes.length > 0 || Boolean(row.projectId),
            expandedRowRender: (row) => (
              <Descriptions size="small" column={1} bordered>
                <Descriptions.Item label={t('Request ID')}>{row.uuid}</Descriptions.Item>
                {row.projectId && <Descriptions.Item label={t('Project ID')}>{row.projectId}</Descriptions.Item>}
                {row.regions.length > 0 && (
                  <Descriptions.Item label={t('Regions')}>{row.regions.join(', ')}</Descriptions.Item>
                )}
                {row.notes.length > 0 && (
                  <Descriptions.Item label={t('Notes')}>
                    {row.notes.map((n, i) => (
                      <div key={i}>{String(n)}</div>
                    ))}
                  </Descriptions.Item>
                )}
              </Descriptions>
            ),
          }}
        />
      </Card>
    </div>
  );
}
