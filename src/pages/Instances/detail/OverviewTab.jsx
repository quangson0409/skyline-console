import React from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, Col, Descriptions, Row, Space, Tag } from 'antd';
import {
  ApartmentOutlined,
  DesktopOutlined,
  EditOutlined,
  GlobalOutlined,
  SafetyOutlined,
  SettingOutlined,
  TagOutlined,
} from '@ant-design/icons';
import { useTranslation } from '@/core/i18n';
import { IdNameCell, formatTime } from '@/components/ResourcePage/helpers';
import { hasConfigDrive } from '@/pages/Instances/resources';
import CopyableText from '@/pages/Instances/detail/CopyableText';
import ResourceTopologyCard from '@/pages/Instances/detail/ResourceTopologyCard';

const cardTitleIcon = { color: '#0068ff' };
const muted = { color: '#94a3b8' };

function CardTitle({ icon, text, extra }) {
  const title = (
    <Space>
      {icon}
      <span>{text}</span>
    </Space>
  );
  if (!extra) return title;
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
      {title}
      {extra}
    </div>
  );
}

function LinkButton({ icon, disabled, onClick, children }) {
  return (
    <Button
      type="link"
      size="small"
      icon={icon}
      disabled={disabled}
      onClick={onClick}
      style={{ padding: 0, fontWeight: 600, color: '#0068ff' }}
    >
      {children}
    </Button>
  );
}

// legacy errorCard: server fault
function FaultCard({ fault, showDetails }) {
  const { t } = useTranslation();
  return (
    <Card
      size="small"
      title={<span style={{ color: '#ef4444' }}>{t('Error')}</span>}
      style={{ marginBottom: 16, borderRadius: 8, borderColor: '#fecaca' }}
    >
      <Descriptions column={1} size="small" bordered>
        <Descriptions.Item label={t('Message')}>{fault.message}</Descriptions.Item>
        {showDetails && fault.details ? (
          <Descriptions.Item label={t('Details')}>
            <pre style={{ whiteSpace: 'pre-wrap', margin: 0, fontSize: 11, maxHeight: 240, overflow: 'auto' }}>
              {fault.details}
            </pre>
          </Descriptions.Item>
        ) : null}
        <Descriptions.Item label={t('Code')}>{fault.code}</Descriptions.Item>
        <Descriptions.Item label={t('Created At')}>{formatTime(fault.created)}</Descriptions.Item>
      </Descriptions>
    </Card>
  );
}

/**
 * "Details" tab of the instance detail: network, flavor, image, security and tags cards,
 * the server fault and the resource topology.
 * `securityGroups` are the groups of the interface picked in the Security Groups tab.
 */
export default function OverviewTab({
  instance,
  volumes,
  networkList,
  securityGroups,
  serverGroup,
  ironic,
  isAdminPage,
  showFaultDetails,
  onResize,
  onEditTags,
  onShowSecurityGroups,
  onRefresh,
}) {
  const { t } = useTranslation();
  const tags = instance.tags || [];
  const flavor = instance.flavor;
  return (
    <Row gutter={[20, 20]}>
      {/* Left Column: Specs, Network, Image, Security Cards */}
      <Col xs={24} lg={14}>
        <Card
          size="small"
          title={<CardTitle icon={<ApartmentOutlined style={cardTitleIcon} />} text={t('Network Info')} />}
          style={{ marginBottom: 16, borderRadius: 8 }}
        >
          {networkList.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {networkList.map((item, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    background: 'var(--sk-surface-subtle)',
                    padding: '10px 14px',
                    borderRadius: 6,
                    border: '1px solid var(--sk-border)',
                  }}
                >
                  <Space size={12}>
                    <Tag color="blue" style={{ margin: 0, fontWeight: 600 }}>
                      {item.networkName}
                    </Tag>
                    <div>
                      <div style={{ fontWeight: 600, color: 'var(--sk-text)' }}>
                        IP: <CopyableText text={item.ip} />
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--sk-text-tertiary)' }}>
                        MAC: <code>{item.mac}</code>
                      </div>
                    </div>
                  </Space>
                  <Tag color={item.type === 'floating' ? 'cyan' : 'geekblue'}>{item.type}</Tag>
                </div>
              ))}
            </div>
          ) : (
            <span style={muted}>{t('No network ports')}</span>
          )}
        </Card>

        <Card
          size="small"
          title={
            <CardTitle
              icon={<DesktopOutlined style={cardTitleIcon} />}
              text={t('Flavor Info')}
              extra={
                <LinkButton icon={<SettingOutlined />} disabled={instance.locked} onClick={onResize}>
                  {t('Resize')}
                </LinkButton>
              }
            />
          }
          style={{ marginBottom: 16, borderRadius: 8 }}
        >
          <Descriptions column={2} size="small" bordered>
            <Descriptions.Item label={t('Name')}>
              <b>{flavor?.original_name || flavor?.name || flavor?.id || '-'}</b>
            </Descriptions.Item>
            <Descriptions.Item label="vCPU">
              <b>
                {flavor?.vcpus ?? '-'} {t('Cores')}
              </b>
            </Descriptions.Item>
            <Descriptions.Item label="RAM">
              <b>{flavor?.ram ? `${flavor.ram / 1024} GiB` : '-'}</b>
            </Descriptions.Item>
            <Descriptions.Item label={t('Root Disk')}>
              <b>{volumes[0]?.size ? `${volumes[0].size} GiB` : flavor?.disk ? `${flavor.disk} GiB` : '-'}</b>
            </Descriptions.Item>
          </Descriptions>
        </Card>

        <Card
          size="small"
          title={<CardTitle icon={<GlobalOutlined style={cardTitleIcon} />} text={t('Image Info')} />}
          style={{ marginBottom: 16, borderRadius: 8 }}
        >
          <Descriptions column={2} size="small" bordered>
            <Descriptions.Item label={t('Name')}>
              {instance.image?.name || volumes[0]?.volume_image_metadata?.image_name || t('Boot from Volume')}
            </Descriptions.Item>
            <Descriptions.Item label={t('OS Distro')}>
              <Tag color="cyan">
                {instance.image?.os_distro || volumes[0]?.volume_image_metadata?.os_distro || 'Linux'}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label={t('Image ID')} span={2}>
              {instance.image?.id ? (
                <Link to={`/compute/image${isAdminPage ? '-admin' : ''}/detail/${instance.image.id}`}>
                  {instance.image.id}
                </Link>
              ) : (
                <span style={muted}>{t('Booted from volume')}</span>
              )}
            </Descriptions.Item>
          </Descriptions>
        </Card>

        <Card
          size="small"
          title={<CardTitle icon={<SafetyOutlined style={cardTitleIcon} />} text={t('Security & Access')} />}
          style={{ marginBottom: 16, borderRadius: 8 }}
        >
          <Descriptions column={2} size="small" bordered>
            <Descriptions.Item label={t('Security Groups')}>
              {securityGroups.length > 0 ? (
                <Space wrap>
                  {securityGroups.map((sg, i) => (
                    <Tag key={i} color="blue" onClick={onShowSecurityGroups} style={{ cursor: 'pointer' }}>
                      {sg.name}
                    </Tag>
                  ))}
                </Space>
              ) : (
                <span style={muted}>default</span>
              )}
            </Descriptions.Item>
            <Descriptions.Item label={t('SSH Keypair')}>
              {instance.key_name ? (
                isAdminPage ? (
                  instance.key_name
                ) : (
                  <Link to={`/compute/keypair/detail/${encodeURIComponent(instance.key_name)}`}>
                    {instance.key_name}
                  </Link>
                )
              ) : (
                <span style={muted}>{t('None')}</span>
              )}
            </Descriptions.Item>
            <Descriptions.Item label={t('Config Drive')}>
              {hasConfigDrive(instance.raw) ? t('Yes') : t('No')}
            </Descriptions.Item>
            {!ironic && (
              <Descriptions.Item label={t('Server Group')} span={2}>
                {serverGroup ? (
                  <IdNameCell
                    id={serverGroup.id}
                    name={serverGroup.name}
                    href={`/compute/server-group${isAdminPage ? '-admin' : ''}/detail/${serverGroup.id}`}
                    bold={false}
                  />
                ) : (
                  '-'
                )}
              </Descriptions.Item>
            )}
            <Descriptions.Item label={t('Project ID')} span={2}>
              <CopyableText text={instance.tenant_id} />
            </Descriptions.Item>
          </Descriptions>
        </Card>

        <Card
          size="small"
          title={
            <CardTitle
              icon={<TagOutlined style={cardTitleIcon} />}
              text={t('Tags Info')}
              extra={
                <LinkButton icon={<EditOutlined />} onClick={onEditTags}>
                  {t('Edit')}
                </LinkButton>
              }
            />
          }
          style={{ borderRadius: 8 }}
        >
          {tags.length > 0 ? (
            <Space wrap>
              {tags.map((tag, idx) => (
                <Tag key={idx} color="geekblue">
                  {tag}
                </Tag>
              ))}
            </Space>
          ) : (
            <span style={muted}>{t('No tags')}</span>
          )}
        </Card>
      </Col>

      {/* Right Column: Skyline Signature Resource Topology */}
      <Col xs={24} lg={10}>
        {instance.fault?.message && <FaultCard fault={instance.fault} showDetails={showFaultDetails} />}
        <ResourceTopologyCard instance={instance} networkList={networkList} volumes={volumes} onRefresh={onRefresh} />
      </Col>
    </Row>
  );
}
