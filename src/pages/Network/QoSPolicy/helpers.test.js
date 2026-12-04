import { describe, it, expect, vi } from 'vitest';

vi.mock('@/core/i18n', () => ({ t: (key) => key }));
vi.mock('@/api/neutron', () => ({ neutronApi: {} }));
vi.mock('@/api/keystone', () => ({ keystoneApi: {} }));
vi.mock('@/store/authStore', () => ({ useAuthStore: Object.assign(() => ({}), { getState: () => ({}) }) }));

const {
  hasBandwidthRule,
  getRuleValue,
  createBandwidthLimitRuleAction,
  editBandwidthEgressRuleAction,
  deleteBandwidthEgressRuleAction,
} = await import('./helpers.jsx');

const policy = {
  id: 'p',
  rules: [
    { id: 'r1', type: 'minimum_bandwidth', direction: 'egress', min_kbps: 10240 },
    { id: 'r2', type: 'bandwidth_limit', direction: 'ingress', max_kbps: 2048, max_burst_kbps: 1024 },
  ],
};

describe('QoS rule helpers match on rule type', () => {
  it('min-bw egress does not count as a bandwidth-limit egress rule', () =>
    expect(hasBandwidthRule(policy, 'egress')).toBe(false));
  it('create bandwidth-limit still allowed with only ingress limit + egress min-bw', () =>
    expect(createBandwidthLimitRuleAction().allowed(policy)).toBe(true));
  it('edit/delete egress limit hidden when only min-bw egress exists', () => {
    expect(editBandwidthEgressRuleAction().allowed(policy)).toBe(false);
    expect(deleteBandwidthEgressRuleAction().allowed(policy)).toBe(false);
  });
  it('formats min-bw rule in Mbps', () => expect(getRuleValue(policy.rules[0])).toContain('10 Mbps'));
});
