import { describe, it, expect, vi } from 'vitest';

vi.mock('@/core/i18n', () => ({ t: (key) => key }));
vi.mock('@/api/network/neutron', () => ({
  neutronApi: {
    listQosRuleTypes: vi.fn(),
    listExtensions: vi.fn(),
    createMinimumBandwidthRule: vi.fn(),
    updateMinimumBandwidthRule: vi.fn(),
    deleteMinimumBandwidthRule: vi.fn(),
  },
}));
vi.mock('@/api/identity/keystone', () => ({ keystoneApi: {} }));
vi.mock('@/store/authStore', () => ({ useAuthStore: Object.assign(() => ({}), { getState: () => ({}) }) }));

const { neutronApi } = await import('@/api/network/neutron');
const {
  hasBandwidthRule,
  loadQosCapabilities,
  qosCapabilities,
  createMinimumBandwidthRuleAction,
  editMinimumBandwidthRuleAction,
  deleteMinimumBandwidthRuleAction,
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
  it('formats min-bw rule in Mbps', () => {
    expect(getRuleValue(policy.rules[0])).toBe('Minimum Bandwidth Egress: 10 Mbps');
    expect(getRuleValue({ ...policy.rules[0], direction: 'ingress', min_kbps: 2048 })).toBe(
      'Minimum Bandwidth Ingress: 2 Mbps'
    );
  });
});

describe('minimum bandwidth rule actions', () => {
  const directionOptions = async () => {
    const items = await createMinimumBandwidthRuleAction().getFormItems({ id: 'p', rules: [] });
    return items.find((i) => i.name === 'direction').options.map((o) => o.value);
  };

  it('no min-bw actions before capabilities load', () => {
    expect(qosCapabilities()).toEqual({ minBandwidth: false, minBandwidthIngress: false });
    expect(createMinimumBandwidthRuleAction().allowed(policy)).toBe(false);
  });

  it('create allowed when supported and a direction is free', async () => {
    neutronApi.listQosRuleTypes.mockResolvedValue({ rule_types: [{ type: 'minimum_bandwidth' }] });
    neutronApi.listExtensions.mockResolvedValue({ extensions: [{ alias: 'qos-bw-minimum-ingress' }] });
    await loadQosCapabilities();
    expect(createMinimumBandwidthRuleAction().allowed(policy)).toBe(true);
    expect(await directionOptions()).toEqual(['egress', 'ingress']);
  });

  it('create hidden when every offered direction is taken', () => {
    const full = { ...policy, rules: [...policy.rules, { id: 'r3', type: 'minimum_bandwidth', direction: 'ingress' }] };
    expect(createMinimumBandwidthRuleAction().allowed(full)).toBe(false);
  });

  it('direction options exclude ingress without the extension', async () => {
    neutronApi.listExtensions.mockResolvedValue({ extensions: [] });
    await loadQosCapabilities(true);
    expect(await directionOptions()).toEqual(['egress']);

    expect(createMinimumBandwidthRuleAction().allowed(policy)).toBe(false);
  });

  it('create form carries the warning', async () => {
    const items = await createMinimumBandwidthRuleAction().getFormItems(policy);
    expect(items.find((i) => i.type === 'alert')).toMatchObject({ alertType: 'warning' });
  });

  it('create sends min_kbps = Mbps x 1024', async () => {
    await createMinimumBandwidthRuleAction().onSubmit({ min_kbps: 10, direction: 'egress' }, policy);
    expect(neutronApi.createMinimumBandwidthRule).toHaveBeenCalledWith('p', {
      minimum_bandwidth_rule: { min_kbps: 10240, direction: 'egress' },
    });
  });

  it('edit targets the min-bw rule, not the bandwidth-limit rule', async () => {
    await editMinimumBandwidthRuleAction('egress').onSubmit({ min_kbps: 20 }, policy);
    expect(neutronApi.updateMinimumBandwidthRule).toHaveBeenCalledWith('p', 'r1', {
      minimum_bandwidth_rule: { min_kbps: 20480 },
    });
  });

  it('edit/delete only allowed where a min-bw rule exists', () => {
    expect(editMinimumBandwidthRuleAction('egress').allowed(policy)).toBe(true);
    expect(editMinimumBandwidthRuleAction('ingress').allowed(policy)).toBe(false);
    expect(deleteMinimumBandwidthRuleAction('ingress').allowed(policy)).toBe(false);
  });

  it('delete targets the min-bw rule', async () => {
    await deleteMinimumBandwidthRuleAction('egress').onSubmit(policy);
    expect(neutronApi.deleteMinimumBandwidthRule).toHaveBeenCalledWith('p', 'r1');
  });
});

describe('loadQosCapabilities retry', () => {
  it('does not cache a failed load', async () => {
    neutronApi.listQosRuleTypes.mockRejectedValueOnce(new Error('boom'));
    neutronApi.listExtensions.mockResolvedValueOnce({ extensions: [] });
    const failed = await loadQosCapabilities(true);
    expect(failed.minBandwidth).toBe(false);
    neutronApi.listQosRuleTypes.mockResolvedValueOnce({ rule_types: [{ type: 'minimum_bandwidth' }] });
    neutronApi.listExtensions.mockResolvedValueOnce({ extensions: [] });
    const ok = await loadQosCapabilities();
    expect(ok.minBandwidth).toBe(true);
  });
});
