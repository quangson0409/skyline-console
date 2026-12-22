/**
 * Pure logic of the Port Mirroring page (Neutron Tap-as-a-Service): status and direction maps,
 * form validation and request payloads. No React and no API calls, so it is unit tested directly.
 */
import { t } from '@/core/i18n';
import { isIP } from '@/components/network/ip';

/** Neutron extension aliases: `taas` gates the whole page, the other two gate a tab / a field */
export const TAAS_EXT = 'neutron-ext:taas';
export const VLAN_FILTER_EXT = 'neutron-ext:taas-vlan-filter';
export const TAP_MIRROR_EXT = 'neutron-ext:tap-mirror';

export const DIRECTIONS = ['IN', 'OUT', 'BOTH'];
export const MIRROR_TYPES = ['erspanv1', 'gre'];
export const VLAN_ID_MAX = 4094;
export const TUNNEL_ID_MAX = 4294967295;

export const taasStatus = () => ({
  ACTIVE: t('Active'),
  DOWN: t('Down'),
  BUILD: t('Build'),
  ERROR: t('Error'),
});

export const taasStatusOptions = () => Object.entries(taasStatus()).map(([key, label]) => ({ key, label }));

export const isTaasTransition = (item) => item?.status === 'BUILD';

/** TaaS direction is seen from the instance behind the source port: IN = network to instance */
export const directionText = () => ({
  IN: t('IN (traffic to the port)'),
  OUT: t('OUT (traffic from the port)'),
  BOTH: t('BOTH'),
});

export const mirrorTypeText = () => ({ erspanv1: 'ERSPAN v1', gre: 'GRE' });

export const firstId = (value) => (Array.isArray(value) ? value[0] : value);

const isBlank = (v) => v === undefined || v === null || v === '';

/* ---------------- VLAN filter ("9,18,27-36") ---------------- */

export const normalizeVlanFilter = (value) => String(value ?? '').replace(/\s+/g, '');

/** Error message for a VLAN filter, or null when it is empty or valid */
export const vlanFilterError = (value) => {
  const text = normalizeVlanFilter(value);
  if (!text) return null;
  for (const part of text.split(',')) {
    const match = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!match) return t('Use VLAN IDs or ranges separated by commas, for example 9,18,27-36.');
    const low = Number(match[1]);
    const high = match[2] === undefined ? low : Number(match[2]);
    if (high > VLAN_ID_MAX || low > VLAN_ID_MAX) {
      return t('VLAN IDs must be between 0 and {max}.', { max: VLAN_ID_MAX });
    }
    if (low > high) return t('The VLAN range {range} starts after it ends.', { range: part });
  }
  return null;
};

/* ---------------- tap mirror directions ({ IN: <tunnel id>, OUT: <tunnel id> }) ---------------- */

export const tunnelIdError = (value) => {
  if (isBlank(value)) return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= TUNNEL_ID_MAX
    ? null
    : t('The tunnel ID must be an integer between 0 and {max}.', { max: TUNNEL_ID_MAX });
};

export const buildDirections = ({ direction_in, direction_out } = {}) => {
  const directions = {};
  if (!isBlank(direction_in)) directions.IN = Number(direction_in);
  if (!isBlank(direction_out)) directions.OUT = Number(direction_out);
  return directions;
};

export const directionsError = (values) =>
  Object.keys(buildDirections(values)).length ? null : t('Enter a tunnel ID for IN, OUT or both.');

/** "IN: 99, OUT: 100" (an lport mirror stores null tunnel IDs: "BOTH") */
export const formatDirections = (directions) => {
  const text = Object.entries(directions || {})
    .map(([key, id]) => (isBlank(id) ? key : `${key}: ${id}`))
    .join(', ');
  return text || '-';
};

export const remoteIpError = (value) => {
  if (isBlank(value)) return null;
  return isIP(String(value).trim()) ? null : t('Enter a valid IPv4 or IPv6 address.');
};

/* ---------------- payloads ---------------- */

const withDescription = (payload, description) => (description ? { ...payload, description } : payload);

export const buildTapServicePayload = ({ name, description, port_id } = {}) =>
  withDescription({ name, port_id: firstId(port_id) }, description);

export const buildTapFlowPayload = ({
  name,
  description,
  tap_service_id,
  source_port,
  direction,
  vlan_filter,
} = {}) => {
  const payload = withDescription(
    { name, tap_service_id: firstId(tap_service_id), source_port: firstId(source_port), direction },
    description
  );
  const vlans = normalizeVlanFilter(vlan_filter);
  return vlans ? { ...payload, vlan_filter: vlans } : payload;
};

export const buildTapMirrorPayload = ({ name, description, port_id, mirror_type, remote_ip, ...rest } = {}) =>
  withDescription(
    {
      name,
      port_id: firstId(port_id),
      mirror_type,
      remote_ip: String(remote_ip ?? '').trim(),
      directions: buildDirections(rest),
    },
    description
  );

/** Every TaaS resource only accepts name and description on update */
export const buildUpdatePayload = ({ name, description } = {}) => ({ name, description: description || '' });

/* ---------------- ports ---------------- */

/** Router, DHCP and other network-owned ports cannot be mirrored or used as a tap service port */
export const isMirrorablePort = (port) => !String(port?.device_owner || '').startsWith('network:');

export const portLabel = (port) =>
  port ? port.name || (port.fixed_ips || []).map((f) => f.ip_address).join(', ') || port.id : undefined;

export const decorateTapService = (service, ports = {}) => ({
  ...service,
  port_name: portLabel(ports[service.port_id]),
});

export const decorateTapFlow = (flow, { services = {}, ports = {} } = {}) => ({
  ...flow,
  tap_service_name: services[flow.tap_service_id]?.name,
  source_port_name: portLabel(ports[flow.source_port]),
});

export const decorateTapMirror = (mirror, ports = {}) => ({
  ...mirror,
  port_name: portLabel(ports[mirror.port_id]),
});

/**
 * TaaS driver behind neutron, guessed from the agent list (admin only): 'ovs' when an Open vSwitch agent
 * runs, 'ovn' when only OVN agents do, null when unknown. The OVN driver of TaaS only implements tap
 * mirrors: creating a tap service or a tap flow fails with a NotImplementedError (HTTP 500, no details).
 */
export const taasBackend = (agents = []) => {
  const types = (agents || []).map((agent) => String(agent?.agent_type || ''));
  if (types.some((type) => /open ?vswitch/i.test(type))) return 'ovs';
  if (types.some((type) => /^ovn\b/i.test(type))) return 'ovn';
  return null;
};

export const OVN_TAAS_HINT =
  'With the OVN driver, Tap-as-a-Service supports only tap mirrors: tap services and tap flows cannot be created. Use Tap Mirrors (GRE / ERSPAN) instead.';

/** A tap service / tap flow create that fails on the server is most likely the OVN driver refusing it */
const plain = (text, vars = {}) => text.replace(/\{(\w+)\}/g, (all, key) => (key in vars ? vars[key] : all));

export const explainTaasCreateError = (err, translate = plain) => {
  const status = err?.response?.status;
  if (status !== 500 && status !== 501) return err;
  const explained = new Error(
    `${translate('Neutron could not create it (HTTP {status}).', { status })} ${translate(OVN_TAAS_HINT)}`
  );
  explained.cause = err;
  return explained;
};
