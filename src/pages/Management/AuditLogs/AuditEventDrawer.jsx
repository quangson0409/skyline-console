/**
 * Everything audit-proxy recorded about one event: who (user, project, roles, IP, browser), what (method, path,
 * action, resource, request values with secrets masked) and how it ended (status, error, request id, duration).
 */
import React from 'react';
import { Descriptions, Drawer, Tag, Typography } from 'antd';
import { formatTime } from '@/components/ResourcePage';
import { JsonBlock } from '@/components/CodeBlock';
import { t } from '@/core/i18n';
import { detailPairs } from './auditDetails';

const { Text } = Typography;
const mono = { fontFamily: 'monospace', fontSize: 12 };
const dash = (v) => (v === null || v === undefined || v === '' ? '-' : v);

export default function AuditEventDrawer({ event, onClose, outcomeColor, outcomeText, sourceText }) {
  const e = event || {};
  const roles = Array.isArray(e.roles) ? e.roles : [];
  const fields = Array.isArray(e.fields) ? e.fields : [];
  const pairs = detailPairs(e.details);
  return (
    <Drawer open={Boolean(event)} onClose={onClose} width={640} title={e.action || t('Event details')} destroyOnClose>
      <Descriptions column={1} size="small" bordered title={t('Who')}>
        <Descriptions.Item label={t('Time')}>{formatTime(e.ts)}</Descriptions.Item>
        <Descriptions.Item label={t('User')}>
          <div>{dash(e.user_name)}</div>
          {e.user_id ? (
            <Text type="secondary" style={mono}>
              {e.user_id}
            </Text>
          ) : null}
          {e.actor && e.actor !== 'user' ? <Tag style={{ marginLeft: 8 }}>{e.actor}</Tag> : null}
        </Descriptions.Item>
        {e.on_behalf_of ? <Descriptions.Item label={t('On behalf of')}>{e.on_behalf_of}</Descriptions.Item> : null}
        <Descriptions.Item label={t('Project')}>
          <div>{dash(e.project_name)}</div>
          {e.project_id ? (
            <Text type="secondary" style={mono}>
              {e.project_id}
            </Text>
          ) : null}
        </Descriptions.Item>
        <Descriptions.Item label={t('Role names')}>
          {roles.length ? roles.map((r) => <Tag key={r}>{r}</Tag>) : '-'}
        </Descriptions.Item>
        <Descriptions.Item label={t('Client IP')}>
          <span style={mono}>{dash(e.client_ip)}</span>
        </Descriptions.Item>
        <Descriptions.Item label={t('Browser / client')}>
          <Text style={{ fontSize: 12 }}>{dash(e.user_agent)}</Text>
        </Descriptions.Item>
        <Descriptions.Item label={t('Source')}>{sourceText[e.source] || dash(e.source)}</Descriptions.Item>
      </Descriptions>

      <Descriptions column={1} size="small" bordered title={t('What')} style={{ marginTop: 20 }}>
        <Descriptions.Item label={t('Action')}>{dash(e.action)}</Descriptions.Item>
        <Descriptions.Item label={t('Service')}>{dash(e.service)}</Descriptions.Item>
        <Descriptions.Item label={t('Request')}>
          <span style={mono}>
            {e.method} {e.path}
          </span>
        </Descriptions.Item>
        <Descriptions.Item label={t('Resource')}>
          <div>{[e.resource_type, e.resource_name].filter(Boolean).join(': ') || '-'}</div>
          {e.resource_id ? (
            <Text type="secondary" style={mono} copyable>
              {e.resource_id}
            </Text>
          ) : null}
        </Descriptions.Item>
        <Descriptions.Item label={t('Changed Fields')}>{fields.length ? fields.join(', ') : '-'}</Descriptions.Item>
        <Descriptions.Item label={t('Request values')}>
          {pairs.length ? (
            <>
              <table style={{ ...mono, borderCollapse: 'collapse' }}>
                <tbody>
                  {pairs.map(([k, v]) => (
                    <tr key={k}>
                      <td style={{ paddingRight: 12, color: 'var(--sk-text-tertiary)', verticalAlign: 'top' }}>{k}</td>
                      <td style={{ wordBreak: 'break-all' }}>{v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {t('Secret values (passwords, tokens, keys, user data...) are masked as ***.')}
              </Text>
            </>
          ) : (
            '-'
          )}
        </Descriptions.Item>
      </Descriptions>

      <Descriptions column={1} size="small" bordered title={t('Result')} style={{ marginTop: 20 }}>
        <Descriptions.Item label={t('Result')}>
          <Tag color={outcomeColor[e.outcome] || 'default'}>
            {outcomeText[e.outcome] || dash(e.outcome)}
            {e.http_status ? ` ${e.http_status}` : ''}
          </Tag>
        </Descriptions.Item>
        {e.error ? <Descriptions.Item label={t('Error')}>{e.error}</Descriptions.Item> : null}
        <Descriptions.Item label={t('Request ID')}>
          {e.request_id ? (
            <Text style={mono} copyable>
              {e.request_id}
            </Text>
          ) : (
            '-'
          )}
        </Descriptions.Item>
        <Descriptions.Item label={t('Duration (ms)')}>{dash(e.duration_ms)}</Descriptions.Item>
      </Descriptions>

      {e.details && typeof e.details === 'object' ? (
        <div style={{ marginTop: 20 }}>
          <Typography.Title level={5}>{t('Raw request values')}</Typography.Title>
          <JsonBlock value={e.details} maxHeight={320} />
        </div>
      ) : null}
    </Drawer>
  );
}
