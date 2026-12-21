// Security group rules as the instance detail shows and edits them.
// A "rule row" is the display shape of a neutron rule: upper-cased direction / protocol,
// a port range string and a remote label. The Add Rule form works with a rule template
// (`ruleType`) that maps to the neutron protocol and port range.

/** neutron security_group_rule -> rule row of the Security Groups tab */
export function toRuleRow(r, t) {
  return {
    key: r.id,
    id: r.id,
    direction: (r.direction || 'ingress').toUpperCase(),
    ethertype: r.ethertype || 'IPv4',
    protocol: (r.protocol || 'ANY').toUpperCase(),
    portRange:
      r.port_range_min === r.port_range_max
        ? r.port_range_min !== null
          ? String(r.port_range_min)
          : t('All Ports')
        : r.port_range_min !== null && r.port_range_max !== null
          ? `${r.port_range_min} - ${r.port_range_max}`
          : t('All Ports'),
    remote: r.remote_ip_prefix
      ? r.remote_ip_prefix
      : r.remote_group_id
        ? `Group: ${r.remote_group_id.substring(0, 8)}...`
        : '0.0.0.0/0',
    description: r.description || '-',
  };
}

/** neutron security group -> security group card of the Security Groups tab */
export function toSecurityGroupView(sg, t) {
  return {
    id: sg.id || '',
    name: sg.name || sg.id || 'default',
    description: sg.description || '',
    rules: (sg.security_group_rules || []).map((r) => toRuleRow(r, t)),
  };
}

/** values of the Add Rule form when it is opened from "Add Rule" */
export const DEFAULT_RULE_VALUES = {
  direction: 'ingress',
  ethertype: 'IPv4',
  ruleType: 'custom_tcp',
  port_min: 80,
  port_max: 80,
  remoteType: 'cidr',
  remote_ip_prefix: '0.0.0.0/0',
  description: '',
};

// rule template -> [protocol, port_range_min, port_range_max]; null protocol = any
const FIXED_TEMPLATES = {
  custom_icmp: ['icmp', null, null],
  all_tcp: ['tcp', 1, 65535],
  all_udp: ['udp', 1, 65535],
  all_traffic: [null, null, null],
  ssh: ['tcp', 22, 22],
  http: ['tcp', 80, 80],
  https: ['tcp', 443, 443],
  mysql: ['tcp', 3306, 3306],
  postgres: ['tcp', 5432, 5432],
  rdp: ['tcp', 3389, 3389],
};

function templatePorts(values) {
  if (values.ruleType === 'custom_tcp' || values.ruleType === 'custom_udp') {
    const min = values.port_min ? Number(values.port_min) : null;
    const max = values.port_max ? Number(values.port_max) : min;
    return [values.ruleType === 'custom_udp' ? 'udp' : 'tcp', min, max];
  }
  return FIXED_TEMPLATES[values.ruleType] || ['tcp', null, null];
}

/** Add Rule form values -> POST /security-group-rules body */
export function buildRulePayload(values, securityGroupId) {
  const [protocol, port_range_min, port_range_max] = templatePorts(values);
  const ruleData = {
    security_group_id: securityGroupId,
    direction: values.direction,
    ethertype: values.ethertype,
    description: values.description || undefined,
  };
  if (protocol !== null) {
    ruleData.protocol = protocol;
  }
  if (port_range_min !== null) {
    ruleData.port_range_min = port_range_min;
    ruleData.port_range_max = port_range_max;
  }
  if (values.remoteType === 'sg' && values.remote_group_id) {
    ruleData.remote_group_id = values.remote_group_id;
  } else {
    ruleData.remote_ip_prefix = values.remote_ip_prefix || (values.ethertype === 'IPv6' ? '::/0' : '0.0.0.0/0');
  }
  return ruleData;
}

const TCP_PRESETS = { 22: 'ssh', 80: 'http', 443: 'https', 3306: 'mysql', 5432: 'postgres', 3389: 'rdp' };

/** rule row -> Add Rule form values (edit / clone a rule) */
export function ruleToFormValues(rule) {
  let ruleType = 'custom_tcp';
  let port_min = 80;
  let port_max = 80;

  const proto = (rule.protocol || 'TCP').toLowerCase();
  const ports = (rule.portRange || '').split('-').map((s) => s.trim());
  if (ports.length === 2) {
    port_min = Number(ports[0]) || 1;
    port_max = Number(ports[1]) || 65535;
  } else if (ports.length === 1 && !isNaN(Number(ports[0]))) {
    port_min = Number(ports[0]);
    port_max = Number(ports[0]);
  }

  if (proto === 'tcp') {
    if (port_min === port_max && TCP_PRESETS[port_min]) ruleType = TCP_PRESETS[port_min];
    else if (port_min === 1 && port_max === 65535) ruleType = 'all_tcp';
    else ruleType = 'custom_tcp';
  } else if (proto === 'udp') {
    ruleType = port_min === 1 && port_max === 65535 ? 'all_udp' : 'custom_udp';
  } else if (proto === 'icmp') {
    ruleType = 'custom_icmp';
  } else if (proto === 'any') {
    ruleType = 'all_traffic';
  }

  const isGroup = (rule.remote || '').startsWith('Group:');
  return {
    direction: (rule.direction || 'INGRESS').toLowerCase(),
    ethertype: rule.ethertype || 'IPv4',
    ruleType,
    port_min,
    port_max,
    remoteType: isGroup ? 'sg' : 'cidr',
    remote_ip_prefix: isGroup ? '0.0.0.0/0' : rule.remote || '0.0.0.0/0',
    description: rule.description !== '-' ? rule.description : '',
  };
}
