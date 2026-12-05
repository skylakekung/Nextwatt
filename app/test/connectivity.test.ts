import { describe, expect, it, vi } from 'vitest';
import { Connectivity } from '../src/lib/connectivity.ts';

describe('Connectivity monitor', () => {
  it('emits one offline and one reconnect per transition, however many requests fail', () => {
    const c = new Connectivity();
    const events: string[] = [];
    c.on('offline', () => events.push('offline'));
    c.on('reconnect', () => events.push('reconnect'));
    c.reportReachability(false);
    c.reportReachability(false);
    c.reportReachability(false);
    expect(c.state.online).toBe(false);
    c.reportReachability(true);
    c.reportReachability(true);
    expect(events).toEqual(['offline', 'reconnect']);
  });

  it('probes the server again after it became unreachable', async () => {
    vi.useFakeTimers();
    let up = false;
    const c = new Connectivity(async () => up);
    const reconnect = vi.fn();
    c.on('reconnect', reconnect);
    c.reportReachability(false);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(c.state.online).toBe(false);
    up = true;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(c.state.online).toBe(true);
    expect(reconnect).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
