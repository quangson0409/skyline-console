import { describe, expect, it, vi } from 'vitest';

vi.mock('@/api/core/client', () => ({ default: {} }));
vi.mock('@/store/authStore', () => ({ useAuthStore: { getState: () => ({}) } }));

const { toActualRule } = await import('./policy');

describe('toActualRule', () => {
  it('prefixes minimum bandwidth rule policies with neutron:', () => {
    expect(toActualRule('create_policy_minimum_bandwidth_rule')).toBe('neutron:create_policy_minimum_bandwidth_rule');
    expect(toActualRule('delete_policy_bandwidth_limit_rule')).toBe('neutron:delete_policy_bandwidth_limit_rule');
  });
});
