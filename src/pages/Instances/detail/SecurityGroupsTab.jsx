import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Card, Modal, Radio, Space, Table, Tag, message } from 'antd';
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
  DisconnectOutlined,
  EditOutlined,
  PlusOutlined,
  SafetyOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { useTranslation } from '@/core/i18n';
import { novaApi } from '@/api/compute/nova';
import { neutronApi } from '@/api/network/neutron';
import CopyableText from '@/pages/Instances/detail/CopyableText';
import AttachSecurityGroupModal from '@/pages/Instances/detail/AttachSecurityGroupModal';
import SecurityGroupRuleModal from '@/pages/Instances/detail/SecurityGroupRuleModal';
import { DEFAULT_RULE_VALUES, ruleToFormValues } from '@/pages/Instances/detail/securityGroupRules';

const PROTOCOL_COLORS = { TCP: 'blue', UDP: 'cyan', ICMP: 'gold' };

function ruleColumns({ t, isAdminPage, locked, allow, onEdit, onDelete }) {
  const columns = [
    {
      title: t('Direction'),
      dataIndex: 'direction',
      key: 'direction',
      width: 140,
      render: (d) => (
        <Tag
          color={d === 'INGRESS' ? 'green' : 'orange'}
          icon={d === 'INGRESS' ? <ArrowDownOutlined /> : <ArrowUpOutlined />}
          style={{ fontWeight: 600 }}
        >
          {d === 'INGRESS' ? t('Ingress') : t('Egress')}
        </Tag>
      ),
    },
    {
      title: t('Ether Type'),
      dataIndex: 'ethertype',
      key: 'ethertype',
      width: 100,
      render: (et) => <Tag color={et === 'IPv4' ? 'default' : 'purple'}>{et}</Tag>,
    },
    {
      title: t('Protocol'),
      dataIndex: 'protocol',
      key: 'protocol',
      width: 100,
      render: (p) => (
        <Tag color={PROTOCOL_COLORS[p] || 'geekblue'} style={{ fontWeight: 600 }}>
          {p}
        </Tag>
      ),
    },
    {
      title: t('Port Range'),
      dataIndex: 'portRange',
      key: 'portRange',
      width: 140,
      render: (pr) => (
        <code
          style={{
            fontSize: 12,
            color: 'var(--sk-text)',
            fontWeight: 600,
            background: 'var(--sk-surface-muted)',
            padding: '2px 6px',
            borderRadius: 4,
          }}
        >
          {pr}
        </code>
      ),
    },
    {
      title: t('Remote IP / CIDR / Group'),
      dataIndex: 'remote',
      key: 'remote',
      render: (rem) => (
        <code
          style={{
            fontSize: 12,
            color: 'var(--sk-text-3)',
            background: 'var(--sk-surface-subtle)',
            padding: '2px 6px',
            borderRadius: 4,
            border: '1px solid var(--sk-border)',
          }}
        >
          {rem}
        </code>
      ),
    },
    {
      title: t('Description'),
      dataIndex: 'description',
      key: 'description',
      render: (desc) => <span style={{ color: 'var(--sk-text-tertiary)', fontSize: 12 }}>{desc}</span>,
    },
  ];
  // legacy: rule actions only on project pages
  if (isAdminPage) return columns;
  return [
    ...columns,
    {
      title: t('Action'),
      key: 'action',
      width: 160,
      align: 'center',
      render: (_, rule) => (
        <Space size={4}>
          <Button
            type="link"
            size="small"
            icon={<EditOutlined />}
            disabled={locked || !allow('create_security_group_rule')}
            onClick={() => onEdit(rule)}
            style={{ padding: '0 4px', fontSize: 12 }}
          >
            {t('Edit')}
          </Button>
          <Button
            type="link"
            danger
            size="small"
            icon={<DeleteOutlined />}
            disabled={locked || !allow('delete_security_group_rule')}
            onClick={() => onDelete(rule)}
            style={{ padding: '0 4px', fontSize: 12 }}
          >
            {t('Delete')}
          </Button>
        </Space>
      ),
    },
  ];
}

const neutronError = (err, fallback) => err.response?.data?.NeutronError?.message || err.message || fallback;

/**
 * "Security Groups" tab of the instance detail: the groups of the instance (or of the picked
 * interface) with their rules, and the attach / detach / add / edit / delete rule operations.
 * `allow(policy)` checks an inline operation policy; `onRefresh(opts)` reloads the instance.
 */
export default function SecurityGroupsTab({
  instance,
  securityGroups,
  projectSecurityGroups,
  ports,
  sgPortId,
  onSgPortChange,
  selectedSgPort,
  isAdminPage,
  allow,
  canManage,
  onManage,
  onRefresh,
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [attachOpen, setAttachOpen] = useState(false);
  const [ruleEditor, setRuleEditor] = useState({ open: false, sg: null, values: null });

  const openRuleEditor = (sg, values) => setRuleEditor({ open: true, sg, values });
  const closeRuleEditor = () => setRuleEditor((prev) => ({ ...prev, open: false }));

  // Delete a security group rule with confirmation
  const handleDeleteRule = (rule) => {
    Modal.confirm({
      title: t('Delete security group rule?'),
      content: (
        <div>
          <p>{t('Are you sure you want to delete this rule? The firewall rules will be updated immediately.')}</p>
          <div
            style={{
              background: 'var(--sk-surface-subtle)',
              padding: '10px 12px',
              borderRadius: 6,
              fontSize: 12,
              border: '1px solid var(--sk-border)',
              marginTop: 8,
            }}
          >
            <div>
              <b>{t('Direction')}:</b> {rule.direction}
            </div>
            <div>
              <b>{t('Protocol')}:</b> {rule.protocol}
            </div>
            <div>
              <b>{t('Port')}:</b> {rule.portRange}
            </div>
            <div>
              <b>{t('Remote')}:</b> {rule.remote}
            </div>
          </div>
        </div>
      ),
      okText: t('Delete Rule'),
      okType: 'danger',
      cancelText: t('Cancel'),
      onOk: async () => {
        try {
          await neutronApi.deleteSecurityGroupRule(rule.id);
          message.success(t('Security group rule deleted successfully'));
          onRefresh();
        } catch (err) {
          message.error(neutronError(err, t('Failed to delete rule')));
        }
      },
    });
  };

  // Detach a security group from instance
  const handleDetachSecurityGroup = (sg) => {
    Modal.confirm({
      title: `${t('Detach Security Group')}?`,
      content: t('Are you sure you want to detach security group "{name}" from this instance?', { name: sg.name }),
      okText: t('Detach'),
      okType: 'danger',
      cancelText: t('Cancel'),
      onOk: async () => {
        try {
          await novaApi.removeSecurityGroup(instance.id, sg.name);
          message.success(t('Security group detached from the instance successfully'));
          onRefresh();
        } catch (err) {
          message.error(err.response?.data?.badRequest?.message || err.message || t('Failed to detach security group'));
        }
      },
    });
  };

  // legacy Detail/SecurityGroup/action/Detach: PUT /ports/{id} { port: { security_groups } }
  const handleDetachPortSecurityGroup = (port, sg) => {
    Modal.confirm({
      title: t('Detach Security Group'),
      content: t('Are you sure to {action} "{name}"?', { action: t('detach security group'), name: sg.name }),
      okText: t('Detach'),
      okType: 'danger',
      cancelText: t('Cancel'),
      onOk: async () => {
        try {
          await neutronApi.updatePort(port.id, {
            security_groups: (port.security_groups || []).filter((it) => it !== sg.id),
          });
          message.success(t('Operation completed successfully'));
          onRefresh({ quiet: true });
        } catch (err) {
          message.error(neutronError(err, t('Operation failed')));
        }
      },
    });
  };

  const renderDetach = (sg) => {
    if (isAdminPage) return null;
    if (selectedSgPort) {
      // legacy Detail/SecurityGroup Detach: port level, only when more than one group
      if (securityGroups.length === 1 || !allow('update_port')) return null;
      return (
        <Button
          size="small"
          danger
          icon={<DisconnectOutlined />}
          onClick={() => handleDetachPortSecurityGroup(selectedSgPort, sg)}
        >
          {t('Detach')}
        </Button>
      );
    }
    if (!allow('os_compute_api:os-security-groups:remove')) return null;
    return (
      <Button
        size="small"
        danger
        icon={<DisconnectOutlined />}
        disabled={instance.locked}
        onClick={() => handleDetachSecurityGroup(sg)}
      >
        {t('Detach from Instance')}
      </Button>
    );
  };

  const renderGroup = (sg, idx) => (
    <Card
      key={sg.id || idx}
      size="small"
      title={
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <Space size={8} wrap>
            <SafetyOutlined style={{ color: '#0068ff', fontSize: 16 }} />
            <span style={{ fontWeight: 700, fontSize: 15, color: 'var(--sk-text)' }}>{sg.name}</span>
            <Tag color="blue" style={{ fontWeight: 600 }}>
              {sg.rules?.length || 0} {t('Rules')}
            </Tag>
            {sg.description && (
              <span style={{ color: 'var(--sk-text-tertiary)', fontSize: 12, fontWeight: 400 }}>
                — {sg.description}
              </span>
            )}
            {sg.id && (
              <Space size={4} style={{ fontSize: 12, color: 'var(--sk-text-tertiary)' }}>
                <span>ID:</span>
                <CopyableText text={sg.id} display={`${sg.id.substring(0, 10)}...`} />
              </Space>
            )}
          </Space>
          <Space size={8} wrap>
            {!isAdminPage && allow('create_security_group_rule') && (
              <Button
                type="primary"
                ghost
                size="small"
                icon={<PlusOutlined />}
                disabled={instance.locked}
                onClick={() => openRuleEditor(sg, DEFAULT_RULE_VALUES)}
                style={{ fontWeight: 600 }}
              >
                {t('Add Rule')}
              </Button>
            )}
            {renderDetach(sg)}
          </Space>
        </div>
      }
      bordered={false}
      style={{
        marginBottom: 16,
        borderRadius: 10,
        border: '1px solid var(--sk-border)',
        boxShadow: '0 1px 2px rgba(0,0,0,0.02)',
      }}
    >
      {sg.rules && sg.rules.length > 0 ? (
        <Table
          dataSource={sg.rules}
          pagination={false}
          rowKey="id"
          size="small"
          scroll={{ x: 760 }}
          columns={ruleColumns({
            t,
            isAdminPage,
            locked: instance.locked,
            allow,
            onEdit: (rule) => openRuleEditor(sg, ruleToFormValues(rule)),
            onDelete: handleDeleteRule,
          })}
        />
      ) : (
        <Alert message={t('There are no rules in this security group')} type="info" showIcon />
      )}
    </Card>
  );

  return (
    <div>
      {/* Security Groups Header Summary with Attach Action */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
          marginBottom: 16,
          background: 'var(--sk-surface-subtle)',
          padding: '12px 16px',
          borderRadius: 8,
          border: '1px solid var(--sk-border)',
        }}
      >
        <div>
          <div
            style={{
              fontWeight: 600,
              fontSize: 14,
              color: 'var(--sk-text)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <SafetyOutlined style={{ color: '#0068ff' }} />
            <span>{t('Security Groups')}</span>
            <Tag color="blue" style={{ margin: 0, fontWeight: 600 }}>
              {securityGroups.length}
            </Tag>
          </div>
          <div style={{ fontSize: 12, color: 'var(--sk-text-tertiary)', marginTop: 2 }}>
            {t('Manage security groups, add/edit/delete firewall rules and apply them directly to this instance.')}
          </div>
        </div>
        <Space wrap>
          {!isAdminPage && allow('os_compute_api:os-security-groups:add') && (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              disabled={instance.locked}
              onClick={() => setAttachOpen(true)}
              style={{ backgroundColor: '#0068ff', fontWeight: 600 }}
            >
              {t('Attach Security Group')}
            </Button>
          )}
          {!isAdminPage && canManage && (
            <Button icon={<SafetyOutlined />} onClick={onManage}>
              {t('Manage Security Group')}
            </Button>
          )}
          <Button
            icon={<SettingOutlined />}
            onClick={() => navigate(`/network/security-group${isAdminPage ? '-admin' : ''}`)}
          >
            {t('Manage Security Groups')}
          </Button>
        </Space>
      </div>

      {/* legacy per-interface view: pick a port to see / manage only its security groups */}
      {ports.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <Radio.Group
            value={sgPortId}
            onChange={(e) => onSgPortChange(e.target.value)}
            optionType="button"
            buttonStyle="solid"
            style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}
          >
            <Radio.Button value="all">{t('All Interfaces')}</Radio.Button>
            {ports.map((p) => (
              <Radio.Button key={p.id} value={p.id}>
                {t('Interface Name:')} {p.id.substring(0, 8)} · {t('Security Group Num:')}{' '}
                {(p.security_groups || []).length}
              </Radio.Button>
            ))}
          </Radio.Group>
          {selectedSgPort && selectedSgPort.port_security_enabled === false && (
            <Alert
              style={{ marginTop: 8 }}
              type="warning"
              showIcon
              message={t('Port security is disabled on this interface.')}
            />
          )}
        </div>
      )}

      {/* List of Security Groups Cards with Interactive Rules Table */}
      {securityGroups.length > 0 ? (
        securityGroups.map(renderGroup)
      ) : (
        <Alert
          message={t('No security groups configured')}
          description={t('Click "Attach Security Group" above to protect the instance with a suitable security group.')}
          type="info"
          showIcon
        />
      )}

      <AttachSecurityGroupModal
        open={attachOpen}
        instance={instance}
        projectSecurityGroups={projectSecurityGroups}
        attached={securityGroups}
        onClose={() => setAttachOpen(false)}
        onAttached={() => onRefresh()}
      />
      <SecurityGroupRuleModal
        open={ruleEditor.open}
        sg={ruleEditor.sg}
        values={ruleEditor.values}
        projectSecurityGroups={projectSecurityGroups}
        onClose={closeRuleEditor}
        onSaved={() => onRefresh()}
      />
    </div>
  );
}
