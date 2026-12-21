import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { hasEndpoint } from '@/api/core/endpoints';
import {
  getNeutronExtensions,
  loadNeutronExtensions,
  subscribeNeutronExtensions,
} from '@/api/network/neutronExtensions';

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
  const list = useSyncExternalStore(subscribeNeutronExtensions, getNeutronExtensions);
  // load on mount and whenever the list is cleared (a failed load is retried on the next reset/mount)
  useEffect(() => {
    if (list === null) loadNeutronExtensions();
  }, [list]);
  // new function identity when the list changes, so memoised menus recompute
  return useMemo(() => (key) => isServiceAvailable(key), [list]); // eslint-disable-line react-hooks/exhaustive-deps
};

export const serviceLabel = (key) =>
  typeof key === 'string' && key.startsWith(EXT_PREFIX) ? `neutron (${key.slice(EXT_PREFIX.length)})` : key;
