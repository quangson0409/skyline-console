import { describe, expect, it, vi } from 'vitest';

vi.mock('@/api/core/client', () => ({ handleSessionExpired: () => {}, isTokenExpired: () => false }));
vi.mock('@/core/i18n', () => ({ t: (s) => s }));

const { canRequestQuota, customQuotaPayload, quotaChanges, quotaRows, requestRow } = await import('./requestHelpers');
const { taskFilters, taskStatus, adjutantErrorMessage } = await import('@/api/console/adjutant');

const sizes = {
  small: { nova: { cores: 20, instances: 10 }, cinder: { volumes: 10 } },
  medium: { nova: { cores: 40, instances: 20 }, cinder: { volumes: 20 } },
};

describe('quotaRows', () => {
  it('lists every key of the sizes with current quota, usage and each size', () => {
    const region = {
      region: 'HN',
      current_quota: { nova: { cores: 20, instances: 10, ram: 51200 }, cinder: { volumes: 10 } },
      current_usage: { nova: { cores: 4 }, cinder: { volumes: 2 } },
    };
    const rows = quotaRows(region, sizes, ['small', 'medium']);
    expect(rows.map((r) => r.key)).toEqual(['nova.cores', 'nova.instances', 'cinder.volumes']);
    expect(rows[0]).toMatchObject({ current: 20, usage: 4, 'size:small': 20, 'size:medium': 40 });
    expect(rows[1].usage).toBeUndefined();
  });

  it('copes with an empty answer', () => {
    expect(quotaRows(undefined, undefined, undefined)).toEqual([]);
  });
});

describe('requestRow', () => {
  it('reads a quota task', () => {
    const row = requestRow({
      uuid: 'u1',
      task_type: 'update_quota',
      keystone_user: { username: 'alice', project_name: 'demo' },
      project_id: 'p1',
      actions: [{ data: { size: 'medium', regions: ['HN'], project_id: 'p1' }, valid: true }],
      task_notes: ["'update_quota' task needs approval."],
      action_notes: { UpdateProjectQuotasAction: ['ok'] },
      created_on: '2026-12-25T01:00:00Z',
    });
    expect(row).toMatchObject({
      type: 'update_quota',
      status: 'pending',
      summary: 'medium',
      regions: ['HN'],
      requester: 'alice',
      requesterProject: 'demo',
      valid: true,
    });
    expect(row.notes).toHaveLength(2);
  });

  it('reads a project task and marks invalid actions', () => {
    const row = requestRow({
      uuid: 'u2',
      task_type: 'request_project',
      completed: true,
      approved: true,
      keystone_user: { user_id: 'id-1' },
      actions: [{ data: { project_name: 'team-a', description: 'lab' }, valid: false }],
    });
    expect(row).toMatchObject({
      status: 'completed',
      summary: 'team-a',
      description: 'lab',
      requester: 'id-1',
      valid: false,
    });
  });
});

describe('adjutant helpers', () => {
  it('derives the status from the flags', () => {
    expect(taskStatus({ cancelled: true, approved: true })).toBe('cancelled');
    expect(taskStatus({ approved: true })).toBe('approved');
    expect(taskStatus({})).toBe('pending');
  });

  it('builds the task filters', () => {
    expect(JSON.parse(taskFilters())).toEqual({
      task_type: { in: ['update_quota', 'request_custom_quota', 'request_project'] },
      cancelled: { exact: false },
      approved: { exact: false },
    });
    expect(JSON.parse(taskFilters({ status: 'all' }))).toEqual({
      task_type: { in: ['update_quota', 'request_custom_quota', 'request_project'] },
    });
  });

  it('reads Adjutant error bodies', () => {
    expect(adjutantErrorMessage({ errors: ['a', 'b'] })).toBe('a b');
    expect(adjutantErrorMessage({ errors: { size: ['invalid'] } })).toBe('size: invalid');
    expect(adjutantErrorMessage({})).toBe('');
  });

  it('knows who may request quota', () => {
    expect(canRequestQuota(['member'])).toBe(false);
    expect(canRequestQuota(['member', 'project_admin'])).toBe(true);
    expect(canRequestQuota([{ name: 'admin' }])).toBe(true);
  });
});

describe('custom quota', () => {
  const rows = [
    { key: 'nova.cores', service: 'nova', resource: 'cores', current: 20 },
    { key: 'nova.ram', service: 'nova', resource: 'ram', current: 51200 },
    { key: 'cinder.gigabytes', service: 'cinder', resource: 'gigabytes', current: 1000 },
  ];

  it('sends only the values that differ from the current quota', () => {
    const values = { 'nova.cores': 40, 'nova.ram': 51200, 'cinder.gigabytes': null };
    expect(customQuotaPayload(values, rows)).toEqual({ nova: { cores: 40 } });
    expect(customQuotaPayload({}, rows)).toEqual({});
    expect(customQuotaPayload({ 'cinder.gigabytes': 0 }, rows)).toEqual({ cinder: { gigabytes: 0 } });
  });

  it('pairs each new value with the stored previous value of the first region', () => {
    const changes = quotaChanges({ nova: { cores: 40, ram: 102400 } }, { HN: { nova: { cores: 20 } } });
    expect(changes).toEqual([
      { key: 'nova.cores', service: 'nova', resource: 'cores', from: 20, to: 40 },
      { key: 'nova.ram', service: 'nova', resource: 'ram', from: undefined, to: 102400 },
    ]);
  });

  it('maps a request_custom_quota task to a quota row with changes and reason', () => {
    const row = requestRow({
      uuid: 'u1',
      task_type: 'request_custom_quota',
      project_id: 'p1',
      keystone_user: { username: 'alice', project_name: 'demo' },
      actions: [
        {
          valid: true,
          data: {
            quota: { nova: { cores: 40 } },
            previous: { HN: { nova: { cores: 20 } } },
            regions: ['HN'],
            reason: 'ci',
          },
        },
      ],
    });
    expect(row).toMatchObject({
      isQuota: true,
      regions: ['HN'],
      reason: 'ci',
      requesterProject: 'demo',
      status: 'pending',
    });
    expect(row.changes).toEqual([{ key: 'nova.cores', service: 'nova', resource: 'cores', from: 20, to: 40 }]);
  });
});
