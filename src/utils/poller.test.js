import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPoller } from './poller';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe('createPoller', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('never overlaps', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const run = vi.fn(async () => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await sleep(12000);
      inFlight -= 1;
      return 'ok';
    });
    const onResult = vi.fn();
    const poller = createPoller({ run, intervalMs: 5000, onResult });
    poller.start();
    await vi.advanceTimersByTimeAsync(30000);
    poller.stop();
    expect(run.mock.calls.length).toBeGreaterThan(0);
    expect(run.mock.calls.length).toBeLessThanOrEqual(3);
    expect(maxInFlight).toBe(1);
  });

  it('schedules each run intervalMs after the previous one settles', async () => {
    const run = vi.fn(async () => {
      await sleep(1000);
      return 1;
    });
    const poller = createPoller({ run, intervalMs: 5000 });
    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    // first run settles at 1 s, next fires at 6 s
    await vi.advanceTimersByTimeAsync(5900);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(run).toHaveBeenCalledTimes(2);
    poller.stop();
  });

  it('pauses while paused() is true', async () => {
    let isPaused = true;
    const run = vi.fn(async () => 1);
    const poller = createPoller({ run, intervalMs: 5000, paused: () => isPaused });
    poller.start();
    await vi.advanceTimersByTimeAsync(20000);
    expect(run).not.toHaveBeenCalled();
    isPaused = false;
    await vi.advanceTimersByTimeAsync(5000);
    expect(run).toHaveBeenCalledTimes(1);
    poller.stop();
  });

  it('stop() cancels the pending timer', async () => {
    const run = vi.fn(async () => 1);
    const poller = createPoller({ run, intervalMs: 5000 });
    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    const calls = run.mock.calls.length;
    poller.stop();
    await vi.advanceTimersByTimeAsync(60000);
    expect(run.mock.calls.length).toBe(calls);
  });

  it('stop() during an in-flight run drops its result and schedules nothing', async () => {
    const run = vi.fn(async () => {
      await sleep(3000);
      return 'late';
    });
    const onResult = vi.fn();
    const poller = createPoller({ run, intervalMs: 5000, onResult });
    poller.start();
    await vi.advanceTimersByTimeAsync(1000);
    poller.stop();
    await vi.advanceTimersByTimeAsync(60000);
    expect(onResult).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('reports errors through onError and keeps polling', async () => {
    let n = 0;
    const run = vi.fn(async () => {
      n += 1;
      if (n === 1) throw new Error('boom');
      return n;
    });
    const onResult = vi.fn();
    const onError = vi.fn();
    const poller = createPoller({ run, intervalMs: 5000, onResult, onError });
    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0].message).toBe('boom');
    await vi.advanceTimersByTimeAsync(5000);
    expect(onResult).toHaveBeenCalledWith(2);
    poller.stop();
  });

  it('start() twice does not double the schedule', async () => {
    const run = vi.fn(async () => 1);
    const poller = createPoller({ run, intervalMs: 5000 });
    poller.start();
    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    poller.stop();
  });
});
