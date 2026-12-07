import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { createPoller } = await import('./useAutoRefresh');

describe('createPoller', () => {
  let paused;
  const pausedFor = () => paused;

  beforeEach(() => {
    vi.useFakeTimers();
    paused = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs once after the delay, counted', async () => {
    const run = vi.fn(async () => {});
    createPoller(run, { pausedFor }).start(1000);
    await vi.advanceTimersByTimeAsync(999);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(true);
    await vi.advanceTimersByTimeAsync(60000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('waits for a pause that started before the tick', async () => {
    const run = vi.fn(async () => {});
    paused = 5000;
    createPoller(run, { pausedFor }).start(1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).not.toHaveBeenCalled();
    paused = 0;
    await vi.advanceTimersByTimeAsync(5000);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(true);
  });

  it('re-arms after the pause when the poll itself was refused, without counting it again', async () => {
    const run = vi.fn(async () => {
      // the first poll gets the 429: the pause is noted while it runs
      if (run.mock.calls.length === 1) paused = 7000;
    });
    createPoller(run, { pausedFor }).start(1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).toHaveBeenCalledTimes(1);
    paused = 0;
    await vi.advanceTimersByTimeAsync(7000);
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[1]).toEqual([false]);
  });

  it('does not re-arm once stopped', async () => {
    let poller;
    const run = vi.fn(async () => {
      paused = 3000;
      poller.stop(); // the data changed and the effect cleaned up while the poll was in flight
    });
    poller = createPoller(run, { pausedFor });
    poller.start(1000);
    await vi.advanceTimersByTimeAsync(1000);
    paused = 0;
    await vi.advanceTimersByTimeAsync(10000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('stop cancels a pending tick', async () => {
    const run = vi.fn(async () => {});
    const poller = createPoller(run, { pausedFor });
    poller.start(1000);
    poller.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(run).not.toHaveBeenCalled();
  });
});
