import { col, selectTableField } from '@/components/Tables/SelectTable';
import { t } from '@/core/i18n';
import { isMirrorablePort } from './helpers';

const portColumns = () => [
  col(t('Name'), 'name', { render: (v, r) => v || r.id }),
  col(t('Fixed IPs'), 'fixed_ips', {
    render: (ips) => (ips || []).map((f) => f.ip_address).join(', ') || '-',
  }),
  col(t('Device Owner'), 'device_owner', { render: (v) => v || '-' }),
  col(t('Status'), 'status'),
];

/** Single-port select table for an ActionModal form; the value is `[portId]` */
export const portField = ({ name, label, ports, tip, disabledFunc }) =>
  selectTableField({
    name,
    label,
    tip,
    required: true,
    data: ports,
    columns: portColumns(),
    searchKeys: ['name', 'id', 'device_owner'],
    disabledFunc: (port) => !isMirrorablePort(port) || Boolean(disabledFunc?.(port)),
  });
