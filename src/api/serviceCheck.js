import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { hasEndpoint } from '@/api/endpoints';
import { getNeutronExtensions, loadNeutronExtensions, subscribeNeutronExtensions } from '@/api/neutronExtensions';

const EXT_PREFIX = 'neutron-ext:';

/**
 * Whether a service (catalog key) or a neutron extension (`neutron-ext:<alias>`) is available.
 * An extension needs the neutron endpoint, and is assumed present until the extension list is known.
 */
export const isServiceAvailable = (key) => {
  if (typeof key === 'string' && key.startsWith(EXT_PREFIX)) {
    if (!hasEndpoint('neutron')) return false;
    const list = getNeutronExtensions();
    return list === null || list.includes(key.slice(EXT_PREFIX.length));
  }
  return hasEndpoint(key);
};

/** Hook form of isServiceAvailable: loads the extension list on mount and re-renders once it arrives */
export const useServiceCheck = () => {
  useEffect(() => {
    loadNeutronExtensions();
  }, []);
  const list = useSyncExternalStore(subscribeNeutronExtensions, getNeutronExtensions);
  // new function identity when the list changes, so memoised menus recompute
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useCallback((key) => isServiceAvailable(key), [list]);
};

export const serviceLabel = (key) =>
  typeof key === 'string' && key.startsWith(EXT_PREFIX) ? `neutron (${key.slice(EXT_PREFIX.length)})` : key;
