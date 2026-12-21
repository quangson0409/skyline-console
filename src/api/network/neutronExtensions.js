import neutronApi from '@/api/network/neutron';

/**
 * Neutron extension aliases, fetched once per page load (and again after the region/endpoints change).
 * A failed fetch resolves null and is not cached, so the next caller retries; `null` means "unknown".
 */
let aliases = null;
let inflight = null;
const listeners = new Set();

const notify = () => listeners.forEach((fn) => fn());

export const getNeutronExtensions = () => aliases;

export const subscribeNeutronExtensions = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export const loadNeutronExtensions = () => {
  if (aliases) return Promise.resolve(aliases);
  if (inflight) return inflight;
  const request = Promise.resolve()
    .then(() => neutronApi.listExtensions())
    .then((res) => {
      if (inflight !== request) return null; // reset while loading: drop the stale result
      aliases = (res?.extensions || []).map((e) => e.alias);
      inflight = null;
      notify();
      return aliases;
    })
    .catch(() => {
      if (inflight === request) inflight = null;
      return null;
    });
  inflight = request;
  return request;
};

export const resetNeutronExtensions = () => {
  const changed = aliases !== null || inflight !== null;
  aliases = null;
  inflight = null;
  if (changed) notify();
  // someone is watching (a mounted menu): reload so the gate becomes exact again
  if (listeners.size > 0) loadNeutronExtensions();
};
