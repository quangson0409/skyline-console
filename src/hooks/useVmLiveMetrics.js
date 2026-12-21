import { useEffect, useRef, useState } from 'react';
import { novaApi } from '@/api/compute/nova';
import { createPoller } from '@/utils/poller';
import { createBuffer, diagRates } from '@/utils/vmMetrics';

const LIVE_INTERVAL_MS = 5000;
const BUFFER_SIZE = 120;
const MAX_ERRORS = 3;

const INITIAL = { mode: 'live', reason: null, points: [], latest: null, raw: null };

// client.js rejects with the raw axios error, so the status is on err.response.
const statusOf = (err) => err?.response?.status ?? err?.status ?? null;

const isHidden = () => typeof document !== 'undefined' && document.hidden === true;

/**
 * Live (5 s) VM metrics from Nova server diagnostics.
 *
 * Returns `{ mode, reason, points, latest, raw }`:
 * - `mode`: 'live' | 'fallback' | 'stopped'.
 * - `reason`: null | 'forbidden' (403) | 'not_running' (409) | 'errors' (3 consecutive failures).
 * - `points`: up to 120 `{ t, cpuPercent, disks, nics }` (t in unix seconds) built from consecutive samples.
 * - `latest`: the last point, `raw`: the last raw diagnostics payload (for disk and NIC labels).
 *
 * Polling never overlaps, pauses while the browser tab is hidden, and stops on unmount, when `enabled` becomes
 * false, and after a 403, a 409 or 3 consecutive errors. Turning `enabled` on again retries live mode.
 */
export function useVmLiveMetrics({ serverId, enabled }) {
  const [state, setState] = useState(INITIAL);
  const bufferRef = useRef(null);
  const lastServerRef = useRef(null);

  useEffect(() => {
    if (lastServerRef.current !== serverId) {
      lastServerRef.current = serverId;
      bufferRef.current = createBuffer(BUFFER_SIZE);
      setState(INITIAL);
    }
    if (!enabled || !serverId) return undefined;

    setState((s) => (s.mode === 'live' && s.reason === null ? s : { ...s, mode: 'live', reason: null }));

    const buffer = bufferRef.current;
    // The previous sample is not kept across a pause: a long gap would average into one misleading point.
    let prev = null;
    let errors = 0;
    let poller = null;

    const halt = (mode, reason) => {
      poller?.stop();
      setState((s) => ({ ...s, mode, reason }));
    };

    poller = createPoller({
      intervalMs: LIVE_INTERVAL_MS,
      paused: isHidden,
      run: () => novaApi.getServerDiagnostics(serverId),
      onResult: (raw) => {
        errors = 0;
        const t = Date.now() / 1000;
        const cur = { t, raw };
        if (prev && t > prev.t) {
          const rates = diagRates(prev.raw, raw, t - prev.t);
          if (rates) buffer.push({ t: Math.round(t), ...rates });
        }
        // A response that lands while the tab is hidden must not re-seed prev, or the first sample after the
        // tab returns would average over the whole hidden gap.
        prev = isHidden() ? null : cur;
        const points = buffer.points();
        setState({ mode: 'live', reason: null, points, latest: points[points.length - 1] || null, raw });
      },
      onError: (err) => {
        const status = statusOf(err);
        if (status === 409) {
          halt('stopped', 'not_running');
          return;
        }
        if (status === 403) {
          halt('fallback', 'forbidden');
          return;
        }
        errors += 1;
        if (errors >= MAX_ERRORS) halt('fallback', 'errors');
      },
    });

    // Drop the previous sample when the tab hides, so the first sample after return starts a fresh delta.
    const onVisibility = () => {
      if (isHidden()) prev = null;
    };
    document.addEventListener('visibilitychange', onVisibility);

    poller.start();
    return () => {
      poller.stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [serverId, enabled]);

  return state;
}

export default useVmLiveMetrics;
