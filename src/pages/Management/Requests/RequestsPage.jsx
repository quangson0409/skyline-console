/**
 * Requests (project side) - /management/request. Ask an admin for a quota change (a size, or custom values per
 * resource) or for a new project.
 * Both go to Adjutant (docs/ADJUTANT.md) and wait for an admin on /management/request-admin; nothing changes before.
 * Tabs synced with ?tab=quota|project.
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  App as AntApp,
  Breadcrumb,
  Button,
  Card,
  Empty,
  Form,
  Input,
  InputNumber,
  Popconfirm,
  Segmented,
  Select,
  Space,
  Spin,
  Table,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from '@/core/i18n';
import { useAuthStore } from '@/store/authStore';
import { adjutantApi, isAdjutantUnavailable } from '@/api/console/adjutant';
import {
  QUOTA_LABELS,
  SERVICE_LABELS,
  STATUS_COLORS,
  canRequestQuota,
  customQuotaPayload,
  quotaChanges,
  quotaRows,
} from './requestHelpers';
import QuotaChanges from './QuotaChanges';

const fmtDate = (v) => (v ? new Date(v).toLocaleString() : '-');
const num = (v) => (v === undefined || v === null ? '-' : v === -1 ? '∞' : v);

function Unavailable({ t }) {
  return <Alert type="warning" showIcon message={t('Request service is not available')} />;
}

function QuotaTab() {
  const { t } = useTranslation();
  const { message } = AntApp.useApp();
  const roles = useAuthStore((s) => s.user?.roles || []);
  const allowed = canRequestQuota(roles);
  const [data, setData] = useState(null);
  const [customList, setCustomList] = useState([]);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState('size');
  const [size, setSize] = useState();
  const [values, setValues] = useState({});
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [quotas, custom] = await Promise.all([
        adjutantApi.getQuotas(),
        // an Adjutant without the skyline_adjutant plugin has no custom requests: keep the size requests working
        adjutantApi.listCustomQuotaRequests().catch(() => null),
      ]);
      setData(quotas);
      setCustomList(custom?.requests || []);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (allowed) load();
  }, [allowed, load]);

  if (!allowed) {
    return (
      <Alert
        type="info"
        showIcon
        message={t('Only project administrators can request a quota change')}
        description={t(
          'Ask a user with the project_admin or project_mod role on this project, or an administrator, to send the request.'
        )}
      />
    );
  }
  if (error && isAdjutantUnavailable(error)) return <Unavailable t={t} />;
  if (error) return <Alert type="error" showIcon message={error.message} />;
  if (!data) return <Spin />;

  const order = data.quota_size_order || [];
  const sizes = data.quota_sizes || {};
  const region = (data.regions || [])[0] || {};
  const regions = (data.regions || []).map((r) => r.region);
  const rows = quotaRows(region, sizes, order);
  const payload = customQuotaPayload(values, rows);
  const changeCount = Object.values(payload).reduce((n, v) => n + Object.keys(v).length, 0);
  const pending = [...(data.active_quota_tasks || []), ...customList].some(
    (task) => task.status === 'Awaiting Approval'
  );
  const history = [
    ...(data.active_quota_tasks || []).map((task) => ({ ...task, kind: 'size' })),
    ...customList.map((task) => ({ ...task, kind: 'custom', changes: quotaChanges(task.quota, task.previous) })),
  ].sort((a, b) => String(b.task_created).localeCompare(String(a.task_created)));

  const submit = async () => {
    setSubmitting(true);
    try {
      if (mode === 'custom') {
        await adjutantApi.requestCustomQuota({ quota: payload, regions, reason: reason.trim() });
        setValues({});
        setReason('');
      } else {
        await adjutantApi.requestQuota({ size, regions });
        setSize(undefined);
      }
      message.success(t('Request sent. An administrator will review it.'));
      load();
    } catch (e) {
      message.error(e.message || t('Request failed'));
    } finally {
      setSubmitting(false);
    }
  };

  const columns = [
    {
      title: t('Service'),
      dataIndex: 'service',
      width: 110,
      render: (v) => t(SERVICE_LABELS[v] || v),
    },
    { title: t('Resource'), dataIndex: 'resource', render: (v, row) => t(QUOTA_LABELS[row.service]?.[v] || v) },
    { title: t('Used'), dataIndex: 'usage', align: 'right', render: num },
    { title: t('Current Quota'), dataIndex: 'current', align: 'right', render: (v) => <b>{num(v)}</b> },
  ];
  const sizeColumns = order.map((s) => ({
    title: (
      <span>
        {s}
        {s === region.current_quota_size && (
          <Tag color="blue" style={{ marginLeft: 6 }}>
            {t('current')}
          </Tag>
        )}
      </span>
    ),
    dataIndex: `size:${s}`,
    align: 'right',
    render: num,
  }));
  const requestedColumn = {
    title: t('Requested'),
    key: 'requested',
    width: 150,
    align: 'right',
    render: (_, row) => (
      <InputNumber
        size="small"
        style={{ width: 130 }}
        min={Math.max(Number(row.usage) || 0, 0)}
        precision={0}
        placeholder={row.current === undefined ? '' : String(row.current)}
        value={values[row.key]}
        onChange={(v) => setValues((prev) => ({ ...prev, [row.key]: v }))}
      />
    ),
  };
  const canSubmit = mode === 'custom' ? changeCount > 0 : Boolean(size);

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Card size="small">
        <Space wrap align="center">
          <span>
            {t('Region')}: <b>{regions.join(', ') || '-'}</b>
          </span>
          <span>
            {t('Current size')}: <Tag color="blue">{region.current_quota_size || t('custom')}</Tag>
          </span>
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { value: 'size', label: t('Quota size') },
              { value: 'custom', label: t('Custom values') },
            ]}
          />
          {mode === 'size' ? (
            <Select
              style={{ width: 180 }}
              placeholder={t('Requested size')}
              value={size}
              onChange={setSize}
              options={order.filter((s) => s !== region.current_quota_size).map((s) => ({ value: s, label: s }))}
            />
          ) : (
            <Typography.Text type="secondary">
              {changeCount > 0
                ? t('{count} value(s) changed', { count: changeCount })
                : t('Type the new value of each resource you need in the Requested column.')}
            </Typography.Text>
          )}
          <Popconfirm
            title={t('Send the quota request?')}
            description={t('The new quota applies only after an administrator approves it.')}
            onConfirm={submit}
            disabled={!canSubmit}
          >
            <Button type="primary" disabled={!canSubmit || pending} loading={submitting}>
              {t('Request Quota Change')}
            </Button>
          </Popconfirm>
          <Button icon={<ReloadOutlined />} onClick={load} loading={loading} />
        </Space>
        {mode === 'custom' && (
          <Input.TextArea
            style={{ marginTop: 12 }}
            rows={2}
            maxLength={500}
            showCount
            placeholder={t('Reason for the request (optional): what the resources are for')}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
        {pending && (
          <Alert
            style={{ marginTop: 12 }}
            type="info"
            showIcon
            message={t('A quota request of this project is waiting for approval.')}
          />
        )}
      </Card>
      <Table
        size="small"
        rowKey="key"
        loading={loading}
        columns={mode === 'custom' ? [...columns, requestedColumn] : [...columns, ...sizeColumns]}
        dataSource={rows}
        pagination={false}
      />
      <Card size="small" title={t('Recent quota requests')}>
        <Table
          size="small"
          rowKey="id"
          pagination={false}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('No requests yet')} /> }}
          dataSource={history}
          columns={[
            {
              title: t('Request'),
              key: 'request',
              render: (_, row) =>
                row.kind === 'custom' ? (
                  <QuotaChanges changes={row.changes} />
                ) : (
                  <span>
                    {t('Size')}: <b>{row.size}</b>
                  </span>
                ),
            },
            { title: t('Reason'), dataIndex: 'reason', render: (v) => v || '-' },
            { title: t('Regions'), dataIndex: 'regions', render: (v) => (v || []).join(', ') },
            { title: t('Requested by'), dataIndex: 'request_user' },
            { title: t('Created At'), dataIndex: 'task_created', render: fmtDate },
            {
              title: t('Status'),
              dataIndex: 'status',
              render: (v) => (
                <Tag color={v === 'Completed' ? 'green' : v === 'Cancelled' ? 'default' : 'gold'}>{t(v)}</Tag>
              ),
            },
          ]}
        />
      </Card>
    </Space>
  );
}

function ProjectTab() {
  const { t } = useTranslation();
  const { message } = AntApp.useApp();
  const [form] = Form.useForm();
  const [list, setList] = useState([]);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setList((await adjutantApi.listProjectRequests())?.requests || []);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (error && isAdjutantUnavailable(error)) return <Unavailable t={t} />;

  const submit = async (values) => {
    setSubmitting(true);
    try {
      await adjutantApi.requestProject(values);
      message.success(t('Request sent. An administrator will review it.'));
      form.resetFields();
      load();
    } catch (e) {
      message.error(e.message || t('Request failed'));
    } finally {
      setSubmitting(false);
    }
  };

  const statusKey = { 'Awaiting Approval': 'pending', Completed: 'completed', Cancelled: 'cancelled' };
  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      {error && <Alert type="error" showIcon message={error.message} />}
      <Card size="small" title={t('Request a new project')}>
        <Typography.Paragraph type="secondary">
          {t(
            'After an administrator approves it, the project is created in your domain and you become its owner (member and project_admin roles).'
          )}
        </Typography.Paragraph>
        <Form form={form} layout="vertical" onFinish={submit} style={{ maxWidth: 560 }}>
          <Form.Item
            name="project_name"
            label={t('Project Name')}
            rules={[
              { required: true, message: t('Please input the project name') },
              { max: 64, message: t('At most 64 characters') },
            ]}
          >
            <Input maxLength={64} />
          </Form.Item>
          <Form.Item name="description" label={t('Description / reason')}>
            <Input.TextArea rows={3} maxLength={255} showCount />
          </Form.Item>
          <Button type="primary" htmlType="submit" loading={submitting}>
            {t('Send Request')}
          </Button>
        </Form>
      </Card>
      <Card size="small" title={t('My project requests')} extra={<Button icon={<ReloadOutlined />} onClick={load} />}>
        <Table
          size="small"
          rowKey="id"
          loading={loading}
          pagination={false}
          dataSource={list}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('No requests yet')} /> }}
          columns={[
            { title: t('Project Name'), dataIndex: 'project_name' },
            { title: t('Description'), dataIndex: 'description', ellipsis: true },
            { title: t('Created At'), dataIndex: 'task_created', render: fmtDate },
            {
              title: t('Status'),
              dataIndex: 'status',
              render: (v) => <Tag color={STATUS_COLORS[statusKey[v]] || 'default'}>{t(v)}</Tag>,
            },
          ]}
        />
      </Card>
    </Space>
  );
}

export default function RequestsPage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabs = [
    { key: 'quota', label: t('Quota'), children: <QuotaTab /> },
    { key: 'project', label: t('New Project'), children: <ProjectTab /> },
  ];
  const requested = searchParams.get('tab');
  const activeKey = tabs.some((tab) => tab.key === requested) ? requested : 'quota';

  return (
    <div style={{ maxWidth: 1600, margin: '0 auto' }}>
      <Breadcrumb
        items={[{ title: t('Maintenance') }, { title: t('Requests') }]}
        style={{ marginBottom: 16, fontSize: 13 }}
      />
      <div style={{ marginBottom: 20 }}>
        <h1 className="page-title" style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>
          {t('Requests')}
        </h1>
        <div style={{ marginTop: 4, color: 'var(--sk-text-tertiary)' }}>
          {t('Ask an administrator for more quota or for a new project. Nothing changes until it is approved.')}
        </div>
      </div>
      <Card variant="borderless" style={{ borderRadius: 8 }}>
        <Tabs
          activeKey={activeKey}
          destroyOnHidden
          onChange={(key) => setSearchParams({ tab: key }, { replace: true })}
          items={tabs}
        />
      </Card>
    </div>
  );
}
