import React, { useEffect, useState } from 'react';
import { Col, Form, Input, InputNumber, Modal, Radio, Row, Select, Space, message } from 'antd';
import { ArrowDownOutlined, ArrowUpOutlined, SafetyOutlined } from '@ant-design/icons';
import { useTranslation } from '@/core/i18n';
import { neutronApi } from '@/api/network/neutron';
import { buildRulePayload } from '@/pages/Instances/detail/securityGroupRules';

const fullWidth = { width: '100%' };

/**
 * Add Rule modal of the instance Security Groups tab.
 * `values` (DEFAULT_RULE_VALUES or ruleToFormValues(rule)) prefill the form each time it opens;
 * `sg` is the security group that receives the rule. `onSaved` runs after the rule is created.
 */
export default function SecurityGroupRuleModal({ open, sg, values, projectSecurityGroups, onClose, onSaved }) {
  const { t } = useTranslation();
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open && values) form.setFieldsValue(values);
  }, [open, values, form]);

  const handleCreateRule = async (formValues) => {
    if (!sg?.id) return;
    setSubmitting(true);
    try {
      await neutronApi.createSecurityGroupRule(buildRulePayload(formValues, sg.id));
      message.success(t('Security group rule added and applied immediately'));
      onClose();
      form.resetFields();
      onSaved();
    } catch (err) {
      message.error(err.response?.data?.NeutronError?.message || err.message || t('Failed to add rule'));
    } finally {
      setSubmitting(false);
    }
  };

  const templateOptions = [
    { label: t('Custom TCP'), value: 'custom_tcp' },
    { label: t('Custom UDP'), value: 'custom_udp' },
    { label: t('All ICMP (Ping / Echo)'), value: 'custom_icmp' },
    { label: t('All TCP ports (1 - 65535)'), value: 'all_tcp' },
    { label: t('All UDP ports (1 - 65535)'), value: 'all_udp' },
    { label: t('All traffic (ANY protocol)'), value: 'all_traffic' },
    { label: t('{name} (TCP port {port})', { name: 'SSH', port: 22 }), value: 'ssh' },
    { label: t('{name} (TCP port {port})', { name: 'HTTP', port: 80 }), value: 'http' },
    { label: t('{name} (TCP port {port})', { name: 'HTTPS', port: 443 }), value: 'https' },
    { label: t('{name} (TCP port {port})', { name: 'MySQL', port: 3306 }), value: 'mysql' },
    { label: t('{name} (TCP port {port})', { name: 'PostgreSQL', port: 5432 }), value: 'postgres' },
    { label: t('{name} (TCP port {port})', { name: 'RDP', port: 3389 }), value: 'rdp' },
  ];

  return (
    <Modal
      title={
        <Space>
          <SafetyOutlined style={{ color: '#0068ff' }} />
          <span>
            {t('Add Security Group Rule')} {sg?.name ? `— ${sg.name}` : ''}
          </span>
        </Space>
      }
      open={open}
      onCancel={() => {
        onClose();
        form.resetFields();
      }}
      onOk={() => form.submit()}
      confirmLoading={submitting}
      okText={t('Apply Rule')}
      cancelText={t('Cancel')}
      okButtonProps={{ style: { backgroundColor: '#0068ff' } }}
      width={600}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={handleCreateRule}
        initialValues={{
          direction: 'ingress',
          ethertype: 'IPv4',
          ruleType: 'custom_tcp',
          port_min: 80,
          port_max: 80,
          remoteType: 'cidr',
          remote_ip_prefix: '0.0.0.0/0',
        }}
        style={{ marginTop: 16 }}
      >
        <Row gutter={16}>
          <Col span={12}>
            <Form.Item name="direction" label={t('Direction')} rules={[{ required: true }]}>
              <Radio.Group buttonStyle="solid" style={{ width: '100%', display: 'flex' }}>
                <Radio.Button value="ingress" style={{ flex: 1, textAlign: 'center', padding: '0 8px' }}>
                  <ArrowDownOutlined style={{ color: '#10b981', marginRight: 4 }} />
                  {t('Ingress')}
                </Radio.Button>
                <Radio.Button value="egress" style={{ flex: 1, textAlign: 'center', padding: '0 8px' }}>
                  <ArrowUpOutlined style={{ color: '#f59e0b', marginRight: 4 }} />
                  {t('Egress')}
                </Radio.Button>
              </Radio.Group>
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item name="ethertype" label={t('Ether Type')} rules={[{ required: true }]}>
              <Radio.Group buttonStyle="solid" style={{ width: '100%', display: 'flex' }}>
                <Radio.Button value="IPv4" style={{ flex: 1, textAlign: 'center' }}>
                  IPv4
                </Radio.Button>
                <Radio.Button value="IPv6" style={{ flex: 1, textAlign: 'center' }}>
                  IPv6
                </Radio.Button>
              </Radio.Group>
            </Form.Item>
          </Col>
        </Row>

        <Form.Item name="ruleType" label={t('Protocol / Port Template')} rules={[{ required: true }]}>
          <Select options={templateOptions} />
        </Form.Item>

        {/* Conditional Port inputs */}
        <Form.Item noStyle shouldUpdate={(prev, curr) => prev.ruleType !== curr.ruleType}>
          {({ getFieldValue }) => {
            const ruleType = getFieldValue('ruleType');
            if (ruleType === 'custom_tcp' || ruleType === 'custom_udp') {
              return (
                <Row gutter={16}>
                  <Col span={12}>
                    <Form.Item
                      name="port_min"
                      label={t('Port Min')}
                      rules={[{ required: true, message: t('Enter a port number (1 - 65535)') }]}
                    >
                      <InputNumber min={1} max={65535} style={fullWidth} placeholder="80" />
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Form.Item name="port_max" label={t('Port Max')}>
                      <InputNumber min={1} max={65535} style={fullWidth} placeholder={t('80 (if single port)')} />
                    </Form.Item>
                  </Col>
                </Row>
              );
            }
            return null;
          }}
        </Form.Item>

        <Row gutter={16}>
          <Col span={10}>
            <Form.Item name="remoteType" label={t('Remote Type')}>
              <Radio.Group>
                <Radio value="cidr">CIDR</Radio>
                <Radio value="sg">{t('Security Group')}</Radio>
              </Radio.Group>
            </Form.Item>
          </Col>
          <Col span={14}>
            <Form.Item
              noStyle
              shouldUpdate={(prev, curr) => prev.remoteType !== curr.remoteType || prev.ethertype !== curr.ethertype}
            >
              {({ getFieldValue }) => {
                const rType = getFieldValue('remoteType');
                const eth = getFieldValue('ethertype');
                if (rType === 'sg') {
                  return (
                    <Form.Item
                      name="remote_group_id"
                      label={t('Remote Security Group')}
                      rules={[{ required: true, message: t('Select security group') }]}
                    >
                      <Select
                        placeholder={t('Select group')}
                        options={projectSecurityGroups.map((it) => ({
                          value: it.id,
                          label: it.name,
                        }))}
                      />
                    </Form.Item>
                  );
                }
                return (
                  <Form.Item
                    name="remote_ip_prefix"
                    label={t('Remote CIDR')}
                    rules={[{ required: true, message: t('Enter a CIDR range') }]}
                  >
                    <Input placeholder={eth === 'IPv6' ? '::/0' : '0.0.0.0/0'} />
                  </Form.Item>
                );
              }}
            </Form.Item>
          </Col>
        </Row>

        <Form.Item name="description" label={t('Rule Description')}>
          <Input placeholder={t('e.g. Allow web HTTP or internal SSH access')} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
