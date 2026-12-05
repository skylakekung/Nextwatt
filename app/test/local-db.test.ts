import { describe, expect, it } from 'vitest';
import type { HomeData } from '@nextwatt/shared';
import { LocalDb } from '../src/data/local-db.ts';
import { MemoryKV } from '../src/lib/kv.ts';

const HOME: HomeData = {
  name: 'บ้าน', type: 'house', province: 'BKK', provider: 'MEA', tariffPlan: 'normal', meterClass: 'standard', meterReadDay: 20,
  target: null, alertPercent: 80, alertPercentEnabled: true, alertForecastEnabled: true, readingReminderDays: null,
};

describe('LocalDb persistence', () => {
  it('survives an app restart: homes, records, outbox and the selected home', async () => {
    const kv = new MemoryKV();
    const db = await new LocalDb(kv, 'user:u1', true).load();
    const h = await db.createHome(HOME);
    await db.upsert(h.id, 'room', { name: 'ห้องนอน' });
    const again = await new LocalDb(kv, 'user:u1', true).load();
    expect(again.homes().map((x) => x.id)).toEqual([h.id]);
    expect(again.records(h.id, 'room').map((r) => r.data.name)).toEqual(['ห้องนอน']);
    expect(again.outbox).toHaveLength(2);
    expect(again.meta.currentHomeId).toBe(h.id);
  });

  it('keeps namespaces apart (guest data never mixes with an account)', async () => {
    const kv = new MemoryKV();
    const guest = await new LocalDb(kv, 'guest', false).load();
    await guest.createHome(HOME);
    const user = await new LocalDb(kv, 'user:u1', true).load();
    expect(user.homes()).toEqual([]);
    expect(guest.outbox).toEqual([]); // guests never queue anything for a server
  });

  it('recovers an edit when the app dies between writing the outbox and the record', async () => {
    const kv = new MemoryKV();
    const db = await new LocalDb(kv, 'user:u1', true).load();
    const h = await db.createHome(HOME);
    db.saveRecs = async () => {
      throw new Error('process killed');
    };
    await expect(db.upsert(h.id, 'room', { name: 'ครัว' })).rejects.toThrow('process killed');
    const restarted = await new LocalDb(kv, 'user:u1', true).load();
    expect(restarted.records(h.id, 'room').map((r) => r.data.name)).toEqual(['ครัว']);
    expect(restarted.outbox.filter((o) => o.entity === 'room')).toHaveLength(1);
  });

  it('a failed storage write surfaces as an error instead of silently losing data', async () => {
    const kv = new MemoryKV();
    const db = await new LocalDb(kv, 'guest', false).load();
    kv.failWrites = 1;
    await expect(db.createHome(HOME)).rejects.toThrow(/storage failure/);
  });
});

describe('outbox', () => {
  it('coalesces unsent edits of one record into a single operation', async () => {
    const db = await new LocalDb(new MemoryKV(), 'user:u1', true).load();
    const h = await db.createHome(HOME);
    const r = await db.upsert(h.id, 'room', { name: 'a' });
    await db.upsert(h.id, 'room', { name: 'b' }, r.id);
    await db.upsert(h.id, 'room', { name: 'c' }, r.id);
    const ops = db.outbox.filter((o) => o.id === r.id);
    expect(ops).toHaveLength(1);
    expect(ops[0].data).toEqual({ name: 'c' });
  });

  it('deleting a record the server never saw just cancels its creation', async () => {
    const db = await new LocalDb(new MemoryKV(), 'user:u1', true).load();
    const h = await db.createHome(HOME);
    const r = await db.upsert(h.id, 'room', { name: 'ชั่วคราว' });
    await db.remove(h.id, r.id);
    expect(db.outbox.some((o) => o.id === r.id)).toBe(false);
  });

  it('never rewrites an operation that may already have reached the server', async () => {
    const db = await new LocalDb(new MemoryKV(), 'user:u1', true).load();
    const h = await db.createHome(HOME);
    const r = await db.upsert(h.id, 'room', { name: 'a' });
    const sent = db.outbox.find((o) => o.id === r.id)!;
    sent.attempted = true; // as the sync engine does right before sending
    await db.upsert(h.id, 'room', { name: 'b' }, r.id);
    const ops = db.outbox.filter((o) => o.id === r.id);
    expect(ops).toHaveLength(2);
    expect(ops[0]).toBe(sent);
    expect(ops[0].data).toEqual({ name: 'a' });
    expect(ops[1].data).toEqual({ name: 'b' });
  });

  it('refuses edits while locked (e.g. during guest migration)', async () => {
    const db = await new LocalDb(new MemoryKV(), 'guest', false).load();
    db.locked = 'กำลังย้ายข้อมูล';
    expect(() => db.createHome(HOME)).toThrow('กำลังย้ายข้อมูล');
  });

  it('wipe removes every key of the namespace and nothing else', async () => {
    const kv = new MemoryKV();
    const g = await new LocalDb(kv, 'guest', false).load();
    await g.createHome(HOME);
    const u = await new LocalDb(kv, 'user:u1', true).load();
    await u.createHome(HOME);
    await g.wipe();
    const keys = await kv.keys();
    expect(keys.some((k) => k.startsWith('nw:guest:'))).toBe(false);
    expect(keys.some((k) => k.startsWith('nw:user:u1:'))).toBe(true);
  });
});
