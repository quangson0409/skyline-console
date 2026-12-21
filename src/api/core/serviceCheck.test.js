import { beforeEach, describe, expect, it, vi } from 'vitest';

const listExtensions = vi.fn();
const hasEndpoint = vi.fn();

vi.mock('@/api/network/neutron', () => ({ default: { listExtensions: (...a) => listExtensions(...a) } }));
vi.mock('@/api/core/endpoints', () => ({ hasEndpoint: (...a) => hasEndpoint(...a) }));

const { isServiceAvailable, serviceLabel } = await import('./serviceCheck');
const { loadNeutronExtensions, resetNeutronExtensions, subscribeNeutronExtensions } = await import(
  '../network/neutronExtensions'
);

describe('serviceCheck', () => {
  beforeEach(() => {
    resetNeutronExtensions();
    listExtensions.mockReset();
    hasEndpoint.mockReset();
    hasEndpoint.mockReturnValue(true);
  });

  it('is optimistic before the extension list loads', () => {
    expect(isServiceAvailable('neutron-ext:logging')).toBe(true);
  });

  it('follows the loaded extension list', async () => {
    listExtensions.mockResolvedValue({ extensions: [{ alias: 'qos' }] });
    await loadNeutronExtensions();
    expect(isServiceAvailable('neutron-ext:logging')).toBe(false);

    resetNeutronExtensions();
    listExtensions.mockResolvedValue({ extensions: [{ alias: 'logging' }] });
    await loadNeutronExtensions();
    expect(isServiceAvailable('neutron-ext:logging')).toBe(true);
  });

  it('is false without the neutron endpoint whatever the list', async () => {
    listExtensions.mockResolvedValue({ extensions: [{ alias: 'logging' }] });
    await loadNeutronExtensions();
    hasEndpoint.mockImplementation((s) => s !== 'neutron');
    expect(isServiceAvailable('neutron-ext:logging')).toBe(false);
  });

  it('resolves null on failure and retries next call', async () => {
    listExtensions.mockRejectedValue(new Error('boom'));
    expect(await loadNeutronExtensions()).toBeNull();
    expect(await loadNeutronExtensions()).toBeNull();
    expect(listExtensions).toHaveBeenCalledTimes(2);
  });

  it('reloads after a reset while a menu is subscribed', async () => {
    listExtensions.mockResolvedValue({ extensions: [{ alias: 'qos' }] });
    const unsubscribe = subscribeNeutronExtensions(() => {});
    await loadNeutronExtensions();
    expect(isServiceAvailable('neutron-ext:logging')).toBe(false);

    resetNeutronExtensions();
    expect(isServiceAvailable('neutron-ext:logging')).toBe(true); // unknown again
    await loadNeutronExtensions(); // joins the reload started by reset
    expect(listExtensions).toHaveBeenCalledTimes(2);
    expect(isServiceAvailable('neutron-ext:logging')).toBe(false);
    unsubscribe();
  });

  it('delegates plain keys to hasEndpoint', () => {
    hasEndpoint.mockReturnValue(false);
    expect(isServiceAvailable('cinder')).toBe(false);
    expect(hasEndpoint).toHaveBeenCalledWith('cinder');
  });

  it('labels extension keys', () => {
    expect(serviceLabel('neutron-ext:logging')).toBe('neutron (logging)');
    expect(serviceLabel('cinder')).toBe('cinder');
  });
});
