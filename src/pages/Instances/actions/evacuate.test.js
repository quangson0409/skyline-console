import { describe, expect, it, vi } from 'vitest';
import { buildEvacuateBody, evacuateTargetHosts, isComputeHostDown, submitEvacuate } from './evacuate';

const svc = (host, state, extra = {}) => ({
  host,
  binary: 'nova-compute',
  state,
  status: 'enabled',
  forced_down: false,
  ...extra,
});

describe('evacuate helpers', () => {
  it('host down when state is down', () => expect(isComputeHostDown([svc('c0', 'down')], 'c0')).toBe(true));
  it('host down when forced_down even if state is up', () =>
    expect(isComputeHostDown([svc('c0', 'up', { forced_down: true })], 'c0')).toBe(true));
  it('host up', () => expect(isComputeHostDown([svc('c0', 'up')], 'c0')).toBe(false));
  it('unknown host is not down', () => expect(isComputeHostDown([svc('c1', 'down')], 'c0')).toBe(false));
  it('targets exclude current, down and disabled hosts', () =>
    expect(
      evacuateTargetHosts([svc('c0', 'down'), svc('c1', 'up'), svc('c2', 'up', { status: 'disabled' })], 'c0')
    ).toEqual(['c1']));
  it('body omits empty fields', () => expect(buildEvacuateBody({ host: '', adminPass: '' })).toEqual({}));
  it('body keeps host and password', () =>
    expect(buildEvacuateBody({ host: 'c1', adminPass: 'x' })).toEqual({ host: 'c1', adminPass: 'x' }));
  it('retries once at default version on 406', async () => {
    const api = {
      evacuateServer: vi
        .fn()
        .mockRejectedValueOnce({ response: { status: 406 } })
        .mockResolvedValueOnce({}),
    };
    await expect(submitEvacuate(api, 'srv', { host: 'c1' })).resolves.toEqual({ microversionUsed: 'default' });
    expect(api.evacuateServer.mock.calls[1][2]).toBeNull();
  });
  it('does not retry on other errors', async () => {
    const api = { evacuateServer: vi.fn().mockRejectedValue({ response: { status: 409 } }) };
    await expect(submitEvacuate(api, 'srv', {})).rejects.toBeTruthy();
    expect(api.evacuateServer).toHaveBeenCalledTimes(1);
  });
  it('retries once at default version on a 400 that mentions version', async () => {
    const api = {
      evacuateServer: vi
        .fn()
        .mockRejectedValueOnce({
          response: {
            status: 400,
            data: { badRequest: { message: 'Invalid microversion: Version 2.95 is not supported' } },
          },
        })
        .mockResolvedValueOnce({}),
    };
    await expect(submitEvacuate(api, 'srv', {})).resolves.toEqual({ microversionUsed: 'default' });
    expect(api.evacuateServer).toHaveBeenCalledTimes(2);
    expect(api.evacuateServer.mock.calls[1][2]).toBeNull();
  });
  it('does not retry on a 400 without version', async () => {
    const api = {
      evacuateServer: vi.fn().mockRejectedValue({ response: { status: 400, data: { message: 'bad host' } } }),
    };
    await expect(submitEvacuate(api, 'srv', {})).rejects.toBeTruthy();
    expect(api.evacuateServer).toHaveBeenCalledTimes(1);
  });
});
