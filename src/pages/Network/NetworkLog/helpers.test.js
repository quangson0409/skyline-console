import { describe, it, expect, vi } from 'vitest';
import { neutronApi } from '@/api/neutron';

vi.mock('@/api/neutron', () => ({
  neutronApi: { resources: { logs: {} }, listSecurityGroups: vi.fn(), listPorts: vi.fn() },
}));
vi.mock('@/api/keystone', () => ({ keystoneApi: {} }));
vi.mock('@/components/ResourcePage', () => ({
  IdNameCell: () => null,
  deleteAction: (o) => o,
  nameColumn: () => ({}),
  timeColumn: () => ({}),
  yesNo: (v) => v,
}));

const {
  buildCreatePayload,
  buildUpdatePayload,
  validateScope,
  logDashboardUrl,
  isStaleSelection,
  loadProjectSgs,
  loadProjectPorts,
} = await import('./helpers.jsx');

const base = { name: 'l1', event: 'DROP', enabled: true, project_id: 'p1' };

describe('buildCreatePayload', () => {
  it('sg scope', () => {
    expect(buildCreatePayload({ ...base, scope: 'sg', resource_id: 'sg1', target_id: 'x' })).toEqual({
      name: 'l1',
      resource_type: 'security_group',
      resource_id: 'sg1',
      event: 'DROP',
      enabled: true,
      project_id: 'p1',
    });
  });
  it('port scope', () => {
    expect(buildCreatePayload({ ...base, scope: 'port', resource_id: 'sg1', target_id: 'pt1' })).toEqual({
      name: 'l1',
      resource_type: 'security_group',
      target_id: 'pt1',
      event: 'DROP',
      enabled: true,
      project_id: 'p1',
    });
  });
  it('both scope with description', () => {
    expect(
      buildCreatePayload({ ...base, description: 'd', scope: 'both', resource_id: 'sg1', target_id: 'pt1' })
    ).toEqual({
      name: 'l1',
      description: 'd',
      resource_type: 'security_group',
      resource_id: 'sg1',
      target_id: 'pt1',
      event: 'DROP',
      enabled: true,
      project_id: 'p1',
    });
  });
  it('all scope', () => {
    expect(buildCreatePayload({ ...base, description: '', scope: 'all', resource_id: 'sg1' })).toEqual({
      name: 'l1',
      resource_type: 'security_group',
      event: 'DROP',
      enabled: true,
      project_id: 'p1',
    });
  });
});

describe('buildUpdatePayload', () => {
  it('keeps only name, description, enabled', () => {
    expect(
      buildUpdatePayload({ name: 'a', description: 'd', enabled: false, event: 'DROP', resource_id: 'x' })
    ).toEqual({ name: 'a', description: 'd', enabled: false });
  });
});

describe('validateScope', () => {
  it('rejects incomplete scopes', () => {
    expect(validateScope({ scope: 'sg' })).not.toBeNull();
    expect(validateScope({ scope: 'port' })).not.toBeNull();
    expect(validateScope({ scope: 'both', resource_id: 'x' })).not.toBeNull();
    expect(validateScope({ scope: 'both', target_id: 'y' })).not.toBeNull();
    expect(validateScope({})).not.toBeNull();
  });
  it('accepts complete scopes', () => {
    expect(validateScope({ scope: 'all' })).toBeNull();
    expect(validateScope({ scope: 'both', resource_id: 'x', target_id: 'y' })).toBeNull();
  });
});

describe('logDashboardUrl', () => {
  it('null without base', () => {
    expect(logDashboardUrl('', { id: 'i1', name: 'n' })).toBeNull();
  });
  it('rison and URL escapes', () => {
    const url = logDashboardUrl('http://h:5601', { id: 'i1', name: "it's!" });
    expect(url.startsWith('http://h:5601/app/discover#/?_g=')).toBe(true);
    expect(url).toContain(encodeURIComponent('\'"i1" or "it!\'s!!"\''));
  });
  it('KQL escapes a backslash before the double quote', () => {
    // name a\"b -> a\\\"b
    const url = logDashboardUrl('http://h:5601', { id: 'i1', name: 'a\\"b' });
    expect(url).toContain(encodeURIComponent('\'"i1" or "a\\\\\\"b"\''));
  });
  it('strips trailing slashes from the base', () => {
    const url = logDashboardUrl('http://h:5601//', { id: 'i1', name: 'n' });
    expect(url.startsWith('http://h:5601/app/discover#/?_g=')).toBe(true);
  });
});

describe('isStaleSelection', () => {
  it('is stale only for a non-empty value missing from the list', () => {
    expect(isStaleSelection(undefined, ['a'])).toBe(false);
    expect(isStaleSelection('', ['a'])).toBe(false);
    expect(isStaleSelection('a', ['a', 'b'])).toBe(false);
    expect(isStaleSelection('x', ['a', 'b'])).toBe(true);
    expect(isStaleSelection('x', [])).toBe(true);
  });
});

describe('project-scoped loaders', () => {
  it('reject on failure instead of resolving []', async () => {
    neutronApi.listSecurityGroups.mockRejectedValue(new Error('boom'));
    neutronApi.listPorts.mockRejectedValue(new Error('boom'));
    await expect(loadProjectSgs('p1')).rejects.toThrow('boom');
    await expect(loadProjectPorts('p1')).rejects.toThrow('boom');
  });
  it('resolve the list on success', async () => {
    neutronApi.listSecurityGroups.mockResolvedValue({ security_groups: [{ id: 's1' }] });
    neutronApi.listPorts.mockResolvedValue({});
    expect(await loadProjectSgs('p1')).toEqual([{ id: 's1' }]);
    expect(await loadProjectPorts('p1')).toEqual([]);
  });
});
