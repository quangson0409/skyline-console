import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.fn(() => Promise.resolve({}));
const post = vi.fn(() => Promise.resolve({}));
const patch = vi.fn(() => Promise.resolve({}));
vi.mock('../core/client', () => ({
  default: {
    get: (...args) => get(...args),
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
  get.mockClear();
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
    expect(config.headers['OpenStack-API-Version']).toBeUndefined();
  });

  it('asks every call for JSON (Watcher answers XML to the axios default Accept)', async () => {
    await watcherApi.listAuditsDetail();
    await watcherApi.createAudit({ audit_type: 'ONESHOT' });
    await watcherApi.createAudit({ audit_type: 'CONTINUOUS', start_time: '2026-12-04T10:00:00' });
    expect(get.mock.calls[0][1].headers.Accept).toBe('application/json');
    expect(post.mock.calls[0][2].headers.Accept).toBe('application/json');
    expect(post.mock.calls[1][2].headers).toEqual({
      Accept: 'application/json',
      'OpenStack-API-Version': 'infra-optim 1.1',
    });
  });

  it('sends infra-optim 1.1 when start_time or end_time is set', async () => {
    await watcherApi.createAudit({ audit_type: 'CONTINUOUS', interval: '3600', start_time: '2026-12-04T10:00:00' });
    expect(post.mock.calls[0][2].headers['OpenStack-API-Version']).toBe('infra-optim 1.1');
    await watcherApi.createAudit({ audit_type: 'CONTINUOUS', interval: '3600', end_time: '2026-12-05T10:00:00' });
    expect(post.mock.calls[1][2].headers['OpenStack-API-Version']).toBe('infra-optim 1.1');
  });
});

describe('watcher paging (max_limit 1000, top-level `next`)', () => {
  it('pageActionPlans asks for one page, newest first, filtered by audit_uuid, as JSON', async () => {
    get.mockResolvedValueOnce({
      action_plans: [{ uuid: 'p1' }],
      next: `http://x${BASE}/action_plans/detail?marker=p1`,
    });
    const res = await watcherApi.pageActionPlans({ limit: 20, marker: 'p0', audit_uuid: 'au-1' });
    const [url, config] = get.mock.calls[0];
    expect(url).toBe(`${BASE}/action_plans/detail`);
    expect(config.params).toEqual({
      limit: 20,
      marker: 'p0',
      sort_key: 'created_at',
      sort_dir: 'desc',
      audit_uuid: 'au-1',
    });
    expect(config.headers.Accept).toBe('application/json');
    expect(res).toMatchObject({ items: [{ uuid: 'p1' }], hasNext: true, marker: 'p1' });
  });

  it('listAllActions follows `next` and filters by action_plan_uuid', async () => {
    get
      .mockResolvedValueOnce({ actions: [{ uuid: 'a1' }], next: `http://x${BASE}/actions/detail?limit=1&marker=a1` })
      .mockResolvedValueOnce({ actions: [{ uuid: 'a2' }], next: null });
    const res = await watcherApi.listAllActions({ action_plan_uuid: 'ap-1' });
    expect(res.actions.map((a) => a.uuid)).toEqual(['a1', 'a2']);
    expect(get.mock.calls[0][1].params).toEqual({ action_plan_uuid: 'ap-1' });
    expect(get.mock.calls[1][1].params).toEqual({ action_plan_uuid: 'ap-1', marker: 'a1' });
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
    expect(patch.mock.calls[0].slice(0, 2)).toEqual([
      `${BASE}/action_plans/ap-1`,
      [{ op: 'replace', path: '/state', value: 'CANCELLED' }],
    ]);
    expect(patch.mock.calls[1].slice(0, 2)).toEqual([
      `${BASE}/action_plans/ap-2`,
      [{ op: 'replace', path: '/state', value: 'CANCELLING' }],
    ]);
  });

  it('cancelAudit patches /state to CANCELLED', async () => {
    await watcherApi.cancelAudit('au-1');
    expect(patch.mock.calls[0].slice(0, 2)).toEqual([
      `${BASE}/audits/au-1`,
      [{ op: 'replace', path: '/state', value: 'CANCELLED' }],
    ]);
  });
});
