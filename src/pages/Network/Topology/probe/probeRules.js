/**
 * Static security group evaluation for the Packet Probe (no packet is sent).
 * Mirrors Neutron ingress semantics: a rule matches when direction, ethertype, protocol and port range
 * (ICMP: type) match; protocol null/'any' matches everything; a port with port_security_enabled=false
 * is not filtered at all, and a port with security enabled but no group drops all ingress.
 */
const PROTOCOL_ALIASES = {
  tcp: ['tcp', '6'],
  udp: ['udp', '17'],
  icmp: ['icmp', '1'],
  'ipv6-icmp': ['ipv6-icmp', 'icmpv6', '58'],
};

// ICMP echo request type, used as the "port" of an ICMP probe
const ECHO_TYPE = { IPv4: 8, IPv6: 128 };

export const ethertypeOf = (ip) => (String(ip || '').includes(':') ? 'IPv6' : 'IPv4');

const protocolMatches = (ruleProto, proto) => {
  const value = String(ruleProto ?? '').toLowerCase();
  if (!value || value === 'any') return true;
  return (PROTOCOL_ALIASES[proto] || [proto]).includes(value);
};

export const ruleMatches = (rule, { protocol, port, ethertype }) => {
  if (rule.direction !== 'ingress') return false;
  if ((rule.ethertype || 'IPv4') !== ethertype) return false;
  const isIcmp = protocol === 'icmp';
  const proto = isIcmp && ethertype === 'IPv6' ? 'ipv6-icmp' : protocol;
  if (!protocolMatches(rule.protocol, proto)) return false;
  // protocol-less rules and ICMP rules without a type cover every port / type
  if (rule.port_range_min == null) return true;
  if (isIcmp) return Number(rule.port_range_min) === ECHO_TYPE[ethertype];
  const max = rule.port_range_max ?? rule.port_range_min;
  return port >= Number(rule.port_range_min) && port <= Number(max);
};

/**
 * @returns {{ verdict: 'allowed' | 'blocked' | 'unknown', reason: string, rule?: object, group?: object }}
 *   reason: 'port-security-disabled' | 'no-port' | 'no-groups' | 'rule' | 'no-rule'
 */
export const evaluateIngress = ({ port, groups = [], protocol, portNumber, ethertype = 'IPv4' }) => {
  if (!port) return { verdict: 'unknown', reason: 'no-port' };
  if (port.port_security_enabled === false) return { verdict: 'allowed', reason: 'port-security-disabled' };
  if (!groups.length) return { verdict: 'blocked', reason: 'no-groups' };
  for (const group of groups) {
    const rule = (group.security_group_rules || []).find((r) =>
      ruleMatches(r, { protocol, port: portNumber, ethertype })
    );
    if (rule) return { verdict: 'allowed', reason: 'rule', rule, group };
  }
  return { verdict: 'blocked', reason: 'no-rule' };
};

/** Human readable source of a matching rule: CIDR, remote group or "any" */
export const ruleSource = (rule, groups = [], ethertype = 'IPv4') => {
  if (rule?.remote_ip_prefix) return rule.remote_ip_prefix;
  if (rule?.remote_group_id) {
    const g = groups.find((x) => x.id === rule.remote_group_id);
    return `SG ${g?.name || rule.remote_group_id.slice(0, 8)}`;
  }
  return ethertype === 'IPv6' ? '::/0' : '0.0.0.0/0';
};
