import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPoller } from './poller';

/** A run that stays in flight until the test settles it: finish(value) resolves the oldest open call. */
const heldRun = () => {
  const open = [];
  const run = vi.fn(() => new Promise((resolve) => open.push(resolve)));
  const finish = (value) => open.shift()(value);
  return { run, finish };
};

describe('createPoller', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('never overlaps', async () => {
    const { run, finish } = heldRun();
    const onResult = vi.fn();
    const poller = createPoller({ run, intervalMs: 5000, onResult });
    poller.start();
    // the first run is still in flight: however long it takes, no second run starts
    await vi.advanceTimersByTimeAsync(30000);
    expect(run).toHaveBeenCalledTimes(1);
    finish('ok');
    await vi.advanceTimersByTimeAsync(5000);
    expect(onResult).toHaveBeenCalledWith('ok');
    expect(run).toHaveBeenCalledTimes(2);
    poller.stop();
  });

  it('schedules each run intervalMs after the previous one settles', async () => {
    const { run, finish } = heldRun();
    const poller = createPoller({ run, intervalMs: 5000 });
    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    // the first run settles at 1 s, so the next fires at 6 s
    finish(1);
    await vi.advanceTimersByTimeAsync(4999);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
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
    const { run, finish } = heldRun();
    const onResult = vi.fn();
    const poller = createPoller({ run, intervalMs: 5000, onResult });
    poller.start();
    await vi.advanceTimersByTimeAsync(1000);
    poller.stop();
    finish('late');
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
