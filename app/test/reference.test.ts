// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REFERENCE_MAX_AGE_MS, ReferenceData } from '../src/data/reference.ts';
import { MemoryKV } from '../src/lib/kv.ts';
import { control, createHarness, makeApi, type Harness } from './server.ts';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => h.close());

describe('tariff reference data cache', () => {
  it('has no data (and therefore no calculations) before the first download', async () => {
    const ref = new ReferenceData(new MemoryKV(), makeApi(h, control(), () => null));
    await ref.load();
    expect(ref.bundle).toBeNull();
  });

  it('downloads, caches with its retrieval time, and re-validates with an ETag', async () => {
    const kv = new MemoryKV();
    const net = control();
    const ref = new ReferenceData(kv, makeApi(h, net, () => null));
    await ref.load();
    expect(await ref.refresh()).toBe('updated');
    expect(ref.bundle!.schedules.length).toBeGreaterThan(0);
    expect(ref.state.cached!.etag).toMatch(/tariffs-/);
    expect(await ref.refresh()).toBe('unchanged'); // 304

    // Survives a restart.
    const again = new ReferenceData(kv, makeApi(h, net, () => null));
    await again.load();
    expect(again.bundle!.schedules).toEqual(ref.bundle!.schedules);
  });

  it('offline: keeps the cached copy, reports the failure, and labels it old after 7 days', async () => {
    const net = control();
    const ref = new ReferenceData(new MemoryKV(), makeApi(h, net, () => null));
    await ref.load();
    await ref.refresh();
    net.offline = true;
    expect(await ref.refresh()).toBe('failed');
    expect(ref.bundle).not.toBeNull();
    expect(ref.state.lastError).toBeTruthy();
    const t = Date.parse(ref.state.cached!.retrievedAt);
    expect(ref.isOld(t + REFERENCE_MAX_AGE_MS - 1000)).toBe(false);
    expect(ref.isOld(t + REFERENCE_MAX_AGE_MS + 1000)).toBe(true);
  });
});
