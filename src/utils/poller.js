/**
 * A non-overlapping poller.
 *
 * - The first run fires right after `start()`.
 * - Each next run is scheduled `intervalMs` after the previous one settles, so a slow `run` never stacks requests.
 * - When `paused()` is true at fire time, the run is skipped and the next one is rescheduled.
 * - `stop()` cancels the pending timer and drops the result of a run that is still in flight.
 */
export function createPoller({ run, intervalMs, paused = () => false, onResult = () => {}, onError = () => {} }) {
  let timer = null;
  let active = false;
  // Bumped on every start/stop so a run started before stop() cannot report or reschedule.
  let generation = 0;

  const schedule = (gen, delay) => {
    if (!active || gen !== generation) return;
    timer = setTimeout(() => tick(gen), delay);
  };

  const tick = async (gen) => {
    timer = null;
    if (!active || gen !== generation) return;
    if (paused()) {
      schedule(gen, intervalMs);
      return;
    }
    try {
      const value = await run();
      if (active && gen === generation) onResult(value);
    } catch (err) {
      if (active && gen === generation) onError(err);
    }
    schedule(gen, intervalMs);
  };

  return {
    start() {
      if (active) return;
      active = true;
      generation += 1;
      schedule(generation, 0);
    },
    stop() {
      active = false;
      generation += 1;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

export default createPoller;
