import { describe, expect, it, vi } from 'vitest';

vi.mock('@/store/authStore', () => ({
  useAuthStore: { getState: () => ({ currentRegion: 'RegionOne', currentProject: { id: 'p1' } }) },
}));

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

const { buildServerBody, buildIronicBody } = await import('./utils');
const { normalizeServer, hasConfigDrive } = await import('../resources');

const base = {
  name: 'vm1',
  source: { value: 'image' },
  image: { selectedRowKeys: ['img1'], selectedRows: [{ id: 'img1' }] },
  flavor: { selectedRowKeys: ['fl1'] },
  networks: [{ value: { network: 'net1', ipType: 0 } }],
  securityGroup: { selectedRows: [{ id: 'sg1' }] },
  loginType: { value: 'keypair' },
  keypair: { selectedRowKeys: ['kp1'] },
  bootFromVolume: false,
};

const ironicBase = {
  name: 'bm1',
  image: { selectedRowKeys: ['img1'] },
  flavor: { selectedRowKeys: ['fl1'] },
  networks: [{ value: { network: 'net1', ipType: 0 } }],
  securityGroup: { selectedRows: [{ id: 'sg1' }] },
  loginType: { value: 'keypair' },
  keypair: { selectedRowKeys: ['kp1'] },
};

describe('config drive', () => {
  it('adds config_drive when checked', () =>
    expect(buildServerBody({ ...base, configDrive: true }).body.server.config_drive).toBe(true));
  it('payload unchanged when unchecked', () => {
    expect('config_drive' in buildServerBody(base).body.server).toBe(false);
    expect('config_drive' in buildServerBody({ ...base, configDrive: false }).body.server).toBe(false);
  });
  it('ironic adds config_drive when checked', () =>
    expect(buildIronicBody({ ...ironicBase, configDrive: true }).body.server.config_drive).toBe(true));
  it('ironic unchanged when unchecked', () =>
    expect('config_drive' in buildIronicBody(ironicBase).body.server).toBe(false));
  it('maps config_drive "True" to configDrive true', () =>
    expect(normalizeServer({ config_drive: 'True' }).configDrive).toBe(true));
  it('maps empty config_drive to false', () => {
    expect(normalizeServer({ config_drive: '' }).configDrive).toBe(false);
    expect(normalizeServer({}).configDrive).toBe(false);
  });
});

describe('hasConfigDrive', () => {
  it('is true for "True" and true', () => {
    expect(hasConfigDrive({ config_drive: 'True' })).toBe(true);
    expect(hasConfigDrive({ config_drive: true })).toBe(true);
  });
  it('is false for empty, missing and "false"', () => {
    expect(hasConfigDrive({ config_drive: '' })).toBe(false);
    expect(hasConfigDrive({})).toBe(false);
    expect(hasConfigDrive(undefined)).toBe(false);
    expect(hasConfigDrive({ config_drive: 'false' })).toBe(false);
  });
});
