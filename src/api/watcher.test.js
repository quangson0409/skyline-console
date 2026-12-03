import { beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.fn(() => Promise.resolve({}));
const patch = vi.fn(() => Promise.resolve({}));
vi.mock('./client', () => ({
  default: {
    post: (...args) => post(...args),
    patch: (...args) => patch(...args),
  },
}));
vi.mock('@/store/authStore', () => ({
  useAuthStore: { getState: () => ({ currentRegion: 'RegionOne' }) },
}));

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

const { watcherApi, cancelPlanState } = await import('./watcher');

const BASE = '/openstack/regionone/watcher/v1';

beforeEach(() => {
  post.mockClear();
  patch.mockClear();
  store.clear();
  store.set('skyline_endpoints', JSON.stringify({ watcher: '/api/openstack/regionone/watcher' }));
});

describe('watcher audit create microversion', () => {
  it('sends no microversion header without start/end time (API 1.0 default)', async () => {
    const body = { audit_template_uuid: 'tpl', audit_type: 'ONESHOT', auto_trigger: false };
    await watcherApi.createAudit(body);
    const [url, sent, config] = post.mock.calls[0];
    expect(url).toBe(`${BASE}/audits`);
    expect(sent).toEqual(body);
    expect(config).toBeUndefined();
  });

  it('sends infra-optim 1.1 when start_time or end_time is set', async () => {
    await watcherApi.createAudit({ audit_type: 'CONTINUOUS', interval: '3600', start_time: '2026-12-04T10:00:00' });
    expect(post.mock.calls[0][2].headers['OpenStack-API-Version']).toBe('infra-optim 1.1');
    await watcherApi.createAudit({ audit_type: 'CONTINUOUS', interval: '3600', end_time: '2026-12-05T10:00:00' });
    expect(post.mock.calls[1][2].headers['OpenStack-API-Version']).toBe('infra-optim 1.1');
  });
});

describe('watcher path ids', () => {
  it('encodes ids so a crafted route id cannot traverse to another service', async () => {
    await watcherApi.cancelAudit('../../nova/v2.1/servers/x');
    expect(patch.mock.calls[0][0]).toBe(`${BASE}/audits/..%2F..%2Fnova%2Fv2.1%2Fservers%2Fx`);
  });
});

describe('watcher cancel', () => {
  it('moves an ONGOING plan to CANCELLING and any other plan to CANCELLED (watcherclient.cancel)', () => {
    expect(cancelPlanState('ONGOING')).toBe('CANCELLING');
    expect(cancelPlanState('PENDING')).toBe('CANCELLED');
    expect(cancelPlanState('pending')).toBe('CANCELLED');
  });

  it('cancelActionPlan patches /state with the value matching the current state', async () => {
    await watcherApi.cancelActionPlan('ap-1', 'PENDING');
    await watcherApi.cancelActionPlan('ap-2', 'ONGOING');
    expect(patch.mock.calls[0]).toEqual([
      `${BASE}/action_plans/ap-1`,
      [{ op: 'replace', path: '/state', value: 'CANCELLED' }],
    ]);
    expect(patch.mock.calls[1]).toEqual([
      `${BASE}/action_plans/ap-2`,
      [{ op: 'replace', path: '/state', value: 'CANCELLING' }],
    ]);
  });

  it('cancelAudit patches /state to CANCELLED', async () => {
    await watcherApi.cancelAudit('au-1');
    expect(patch.mock.calls[0]).toEqual([
      `${BASE}/audits/au-1`,
      [{ op: 'replace', path: '/state', value: 'CANCELLED' }],
    ]);
  });
});
