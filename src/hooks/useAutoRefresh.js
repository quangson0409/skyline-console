import { useCallback, useEffect, useRef, useState } from 'react';
import { rateLimitedFor } from '@/api/core/rateLimit';

/**
 * Port of the legacy list "watcher" (containers/List: dataDurationTransition / dataDurationAuto):
 * - while any item is in a transition status, refresh every 10s;
 * - otherwise, when auto refresh is on, refresh every 30s for at most 10 minutes;
 *   user operations (actions, refresh, selection, paging) reset that budget.
 */
export const TRANSITION_DURATION = 10 * 1000;
export const AUTO_DURATION = 30 * 1000;
export const AUTO_TOTAL = 10 * 60 * 1000;

const TRANSITION_RE =
  /(ing|^build|^pending|^queued|^reboot|^hard_reboot|^resize|^verify_resize|^migrat|^rescue$|^shelved$|in[-_]progress|^saving|^uploading|^attaching|^detaching|^backing-up|^restoring|^retyping|^extending|^maintenance$)/i;

// task_state / OS-EXT-STS:task_state set means nova is still working on the server
export const defaultIsTransition = (item = {}) => {
  if (!item || typeof item !== 'object') return false;
  if (item['OS-EXT-STS:task_state'] || item.task_state) return true;
  const status = item.status ?? item.provisioning_status ?? item.provision_state;
  if (typeof status !== 'string' || !status) return false;
  if (/^(error|active|available|in-use|down|up|shutoff|stopped|paused|suspended)$/i.test(status)) return false;
  return TRANSITION_RE.test(status);
};

/**
 * One polling timer. A tick that falls inside a 429 pause waits for the pause to end. When the poll itself
 * is refused (the pause is set once it returns), the data does not change and nothing else would re-arm,
 * so the poll is retried when the pause ends; run(false) marks such a retry, which must not be charged to
 * the auto refresh budget a second time.
 */
export function createPoller(run, { pausedFor = rateLimitedFor, schedule = setTimeout, cancel = clearTimeout } = {}) {
  let timer;
  let stopped = false;
  const arm = (delay, counted) => {
    timer = schedule(async () => {
      const wait = pausedFor();
      if (wait > 0) {
        arm(wait, counted);
        return;
      }
      await run(counted);
      const after = pausedFor();
      if (!stopped && after > 0) arm(after, false);
    }, delay);
  };
  return {
    start: (delay) => arm(delay, true),
    stop: () => {
      stopped = true;
      cancel(timer);
    },
  };
}

export function useAutoRefresh({
  data,
  refetch,
  isTransition = defaultIsTransition,
  enabled = true,
  initialAuto = true,
}) {
  const [autoRefresh, setAutoRefresh] = useState(initialAuto);
  const countRef = useRef(0);
  const refetchRef = useRef(refetch);
  refetchRef.current = refetch;

  const list = Array.isArray(data) ? data : data ? [data] : [];
  const hasTransition =
    enabled &&
    list.some((it) => {
      try {
        return isTransition(it);
      } catch {
        return false;
      }
    });

  const resetAutoRefresh = useCallback(() => {
    countRef.current = 0;
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    // a quiet poll is skipped while the API asks us to back off, and retried when the pause ends
    if (hasTransition) {
      const poller = createPoller(() => refetchRef.current({ quiet: true }));
      poller.start(TRANSITION_DURATION);
      return poller.stop;
    }
    if (!autoRefresh || countRef.current * AUTO_DURATION >= AUTO_TOTAL) return undefined;
    const poller = createPoller((counted) => {
      if (counted) countRef.current += 1;
      return refetchRef.current({ quiet: true });
    });
    poller.start(AUTO_DURATION);
    return poller.stop;
    // data identity changes after every load, which re-arms the next tick
  }, [data, hasTransition, autoRefresh, enabled]);

  const toggleAutoRefresh = useCallback((value) => {
    countRef.current = 0;
    setAutoRefresh(value);
  }, []);

  return { autoRefresh, setAutoRefresh: toggleAutoRefresh, resetAutoRefresh, hasTransition };
}

export default useAutoRefresh;
