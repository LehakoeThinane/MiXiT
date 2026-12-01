import { afterEach, describe, expect, it, vi } from 'vitest';

import { createShutdown, type ShutdownDeps } from './shutdown.js';

function deps(overrides: Partial<ShutdownDeps> = {}) {
  const calls: string[] = [];
  const d: ShutdownDeps = {
    close: vi.fn(async () => void calls.push('close')),
    stopBackgroundWork: vi.fn(() => void calls.push('stop')),
    flush: vi.fn(async () => void calls.push('flush')),
    exit: vi.fn((code: number) => void calls.push(`exit:${code}`)),
    log: { info: vi.fn(), error: vi.fn() },
    timeoutMs: 10_000,
    ...overrides,
  };
  return { d, calls };
}

afterEach(() => vi.useRealTimers());

describe('createShutdown', () => {
  it('stops background work, closes the app, flushes, then exits 0', async () => {
    const { d, calls } = deps();
    await createShutdown(d)('SIGTERM');
    expect(calls).toEqual(['stop', 'close', 'flush', 'exit:0']);
  });

  it('runs once even if the signal arrives twice', async () => {
    const { d } = deps();
    const shutdown = createShutdown(d);
    await Promise.all([shutdown('SIGTERM'), shutdown('SIGINT')]);
    expect(d.close).toHaveBeenCalledTimes(1);
    expect(d.exit).toHaveBeenCalledTimes(1);
  });

  it('exits 1 if closing fails', async () => {
    const { d } = deps({ close: vi.fn(async () => Promise.reject(new Error('db gone'))) });
    await createShutdown(d)('SIGTERM');
    expect(d.exit).toHaveBeenCalledWith(1);
  });

  it('still exits 0 if the Sentry flush fails', async () => {
    const { d } = deps({ flush: vi.fn(async () => Promise.reject(new Error('offline'))) });
    await createShutdown(d)('SIGTERM');
    expect(d.exit).toHaveBeenCalledWith(0);
  });

  it('forces exit 1 after the timeout when close hangs', async () => {
    vi.useFakeTimers();
    const { d } = deps({ close: vi.fn(() => new Promise(() => {})), timeoutMs: 10_000 });
    void createShutdown(d)('SIGTERM');
    await vi.advanceTimersByTimeAsync(9_999);
    expect(d.exit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(d.exit).toHaveBeenCalledWith(1);
  });
});
