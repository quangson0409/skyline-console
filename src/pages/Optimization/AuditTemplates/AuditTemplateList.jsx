import React, { useRef, useState } from 'react';
import { Input, Modal, Select, Space, Tag, message } from 'antd';
import { PlayCircleOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { watcherApi } from '@/api/watcher';
import ResourcePage, { nameColumn, timeColumn, deleteAction } from '@/components/ResourcePage';
import { t } from '@/core/i18n';
import { AUDIT_TYPE_OPTIONS } from '../common';

export const mapAuditTemplate = (item) => ({
  ...item,
  id: item.uuid || item.name,
  goal_name: item.goal_name || item.goal_uuid || item.goal,
  strategy_name: item.strategy_name || item.strategy_uuid || item.strategy || '-',
});

export const fetchAuditTemplates = async () => {
  try {
    const res = await watcherApi.listAuditTemplatesDetail();
    return (res?.audit_templates || []).map(mapAuditTemplate);
  } catch {
    const res = await watcherApi.listAuditTemplates();
    return (res?.audit_templates || []).map(mapAuditTemplate);
  }
};

export default function AuditTemplateList() {
  const navigate = useNavigate();
  const refetchRef = useRef(null);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [launchModalOpen, setLaunchModalOpen] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState(null);

  // Create Form State
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [goal, setGoal] = useState('');
  const [strategy, setStrategy] = useState('');
  const [goalsList, setGoalsList] = useState([]);
  const [strategiesList, setStrategiesList] = useState([]);
  const [creating, setCreating] = useState(false);

  // Launch Audit State
  const [auditType, setAuditType] = useState('ONESHOT');
  const [launching, setLaunching] = useState(false);

  const openCreateModal = async () => {
    setCreateModalOpen(true);
    setName('');
    setDescription('');
    setGoal('');
    setStrategy('');
    try {
      const [gRes, sRes] = await Promise.all([
        watcherApi.listGoals().catch(() => ({ goals: [] })),
        watcherApi.listStrategies().catch(() => ({ strategies: [] })),
      ]);
      setGoalsList(gRes?.goals || []);
      setStrategiesList(sRes?.strategies || []);
      if (gRes?.goals?.[0]?.name) setGoal(gRes.goals[0].name);
    } catch {
      // quiet fallback
    }
  };

  const handleCreate = async () => {
    if (!name.trim()) {
      message.error(t('Please enter template name'));
      return;
    }
    if (!goal) {
      message.error(t('Please select a goal'));
      return;
    }
    setCreating(true);
    try {
      await watcherApi.createAuditTemplate({
        name: name.trim(),
        description: description.trim(),
        goal,
        strategy: strategy || undefined,
      });
      message.success(t('Audit template created successfully'));
      setCreateModalOpen(false);
      refetchRef.current?.();
    } catch (e) {
      message.error(e?.message || t('Failed to create audit template'));
    } finally {
      setCreating(false);
    }
  };

  const openLaunchModal = (tpl) => {
    setSelectedTemplate(tpl);
    setAuditType('ONESHOT');
    setLaunchModalOpen(true);
  };

  const handleLaunch = async () => {
    if (!selectedTemplate) return;
    setLaunching(true);
    try {
      await watcherApi.createAudit({
        audit_template_uuid: selectedTemplate.uuid || selectedTemplate.id,
        type: auditType,
      });
      message.success(t('Audit launched successfully'));
      setLaunchModalOpen(false);
      navigate('/optimization/audits-admin');
    } catch (e) {
      message.error(e?.message || t('Failed to launch audit'));
    } finally {
      setLaunching(false);
    }
  };

  return (
    <>
      <ResourcePage
        title={t('Audit Templates')}
        description={t(
          'Audit templates configure optimization goals and strategies used to trigger automated cluster audits.'
        )}
        breadcrumb={[t('Optimization'), t('Audit Templates')]}
        fetch={fetchAuditTemplates}
        columns={[
          nameColumn({
            linkTo: (r) => `/optimization/audit-templates-admin/detail/${r.uuid || r.id}`,
          }),
          {
            title: t('Goal'),
            dataIndex: 'goal_name',
            key: 'goal_name',
            render: (v) => <Tag color="blue">{v || '-'}</Tag>,
          },
          {
            title: t('Strategy'),
            dataIndex: 'strategy_name',
            key: 'strategy_name',
            render: (v) => (v && v !== '-' ? <Tag color="cyan">{v}</Tag> : '-'),
          },
          {
            title: t('Description'),
            dataIndex: 'description',
            key: 'description',
            render: (v) => v || '-',
          },
          timeColumn({ title: t('Created At'), dataIndex: 'created_at' }),
        ]}
        filterParams={[{ name: 'name', label: t('Name') }]}
        primaryActions={(ctx) => {
          refetchRef.current = ctx.refetch;
          return [
            {
              id: 'create',
              type: 'custom',
              title: t('Create Audit Template'),
              policy: 'audit_template:create',
              onExecute: openCreateModal,
            },
          ];
        }}
        rowActions={() => ({
          firstAction: {
            id: 'launch',
            type: 'custom',
            title: t('Launch Audit'),
            policy: 'audit:create',
            onExecute: openLaunchModal,
          },
          moreActions: [
            {
              action: deleteAction({
                name: t('Audit Template'),
                policy: 'audit_template:delete',
                onDelete: (r) => watcherApi.deleteAuditTemplate(r.uuid || r.id),
              }),
            },
          ],
        })}
      />

      {/* Modal Create Audit Template */}
      <Modal
        title={
          <Space>
            <ThunderboltOutlined style={{ color: '#0068FF' }} />
            <span>{t('Create Audit Template')}</span>
          </Space>
        }
        open={createModalOpen}
        onOk={handleCreate}
        confirmLoading={creating}
        onCancel={() => setCreateModalOpen(false)}
        okText={t('Create')}
        cancelText={t('Cancel')}
        destroyOnHidden
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>
              <span style={{ color: 'red' }}>* </span>{t('Name')}
            </div>
            <Input
              placeholder={t('e.g. workload-balancing-daily')}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>
              <span style={{ color: 'red' }}>* </span>{t('Optimization Goal')}
            </div>
            <Select
              style={{ width: '100%' }}
              value={goal}
              onChange={setGoal}
              placeholder={t('Select Goal')}
              options={goalsList.map((g) => ({
                label: `${g.display_name || g.name} (${g.name})`,
                value: g.name,
              }))}
            />
          </div>

          <div>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>
              {t('Strategy (Optional)')}
            </div>
            <Select
              style={{ width: '100%' }}
              allowClear
              value={strategy}
              onChange={setStrategy}
              placeholder={t('Auto-selected by Watcher Decision Engine')}
              options={strategiesList.map((s) => ({
                label: `${s.display_name || s.name} (${s.name})`,
                value: s.name,
              }))}
            />
          </div>

          <div>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>{t('Description')}</div>
            <Input.TextArea
              rows={3}
              placeholder={t('Optional description...')}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>
      </Modal>

      {/* Modal Launch Audit */}
      <Modal
        title={
          <Space>
            <PlayCircleOutlined style={{ color: '#10B981' }} />
            <span>{t('Launch Cluster Audit')}</span>
          </Space>
        }
        open={launchModalOpen}
        onOk={handleLaunch}
        confirmLoading={launching}
        onCancel={() => setLaunchModalOpen(false)}
        okText={t('Launch Now')}
        cancelText={t('Cancel')}
      >
        <div style={{ marginTop: 12 }}>
          <p>
            {t('You are launching an optimization audit with template:')}{' '}
            <b>{selectedTemplate?.name}</b>
          </p>
          <div style={{ fontWeight: 600, marginBottom: 6 }}>{t('Audit Execution Mode')}</div>
          <Select
            style={{ width: '100%' }}
            value={auditType}
            onChange={setAuditType}
            options={AUDIT_TYPE_OPTIONS()}
          />
        </div>
      </Modal>
    </>
  );
}
