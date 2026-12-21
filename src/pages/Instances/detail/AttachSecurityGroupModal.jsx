import React, { useState } from 'react';
import { Alert, Form, Modal, Select, Space, Tag, message } from 'antd';
import { SafetyOutlined } from '@ant-design/icons';
import { useTranslation } from '@/core/i18n';
import { novaApi } from '@/api/compute/nova';

/**
 * Attach one of the project security groups (not yet on the instance) to the instance.
 * `attached` are the instance security groups; `onAttached` runs after nova accepted it.
 */
export default function AttachSecurityGroupModal({
  open,
  instance,
  projectSecurityGroups,
  attached,
  onClose,
  onAttached,
}) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const candidates = projectSecurityGroups.filter(
    (sg) => !attached.some((att) => att.id === sg.id || att.name === sg.name)
  );

  const close = () => {
    onClose();
    setSelected(null);
  };

  const handleAttach = async () => {
    if (!selected) return;
    setSubmitting(true);
    try {
      await novaApi.addSecurityGroup(instance.id, selected);
      message.success(t('Security group attached to the instance successfully'));
      close();
      onAttached();
    } catch (err) {
      message.error(err.response?.data?.badRequest?.message || err.message || t('Failed to attach security group'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={
        <Space>
          <SafetyOutlined style={{ color: '#0068ff' }} />
          <span>{t('Attach Security Group to Instance')}</span>
        </Space>
      }
      open={open}
      onCancel={close}
      onOk={handleAttach}
      confirmLoading={submitting}
      okText={t('Attach to Instance')}
      cancelText={t('Cancel')}
      okButtonProps={{ disabled: !selected, style: { backgroundColor: '#0068ff' } }}
      destroyOnHidden
    >
      <div style={{ marginTop: 12 }}>
        <p style={{ color: 'var(--sk-text-secondary)', fontSize: 13, marginBottom: 16 }}>
          {t('Select a security group in the project to attach to instance')} <b>{instance?.name}</b>:
        </p>

        <Form layout="vertical">
          <Form.Item label={t('Security Group')} required>
            <Select
              placeholder={t('Select security group')}
              value={selected}
              onChange={setSelected}
              style={{ width: '100%' }}
              options={candidates.map((sg) => ({
                value: sg.name,
                label: (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>
                      <b>{sg.name}</b> {sg.description ? `— ${sg.description}` : ''}
                    </span>
                    <Tag color="blue" style={{ fontSize: 10 }}>
                      {t('{count} rules', { count: sg.security_group_rules?.length || 0 })}
                    </Tag>
                  </div>
                ),
              }))}
            />
          </Form.Item>
        </Form>

        {candidates.length === 0 && (
          <Alert
            type="info"
            showIcon
            message={t('All security groups in the project are already attached to this instance.')}
          />
        )}
      </div>
    </Modal>
  );
}
