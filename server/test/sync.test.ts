import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, HOME, uuid, type Harness } from './harness.ts';

let h: Harness;
let token: string;
let homeId: string;

const room = (name: string) => ({ name });
const reading = (readAt: string, value: number) => ({ readAt, value, peak: null, offPeak: null, source: 'manual' });
const push = async (...ops: unknown[]) => (await h.api('POST', '/v1/sync/push', { ops }, token)).body.results;
const changes = async (since = 0, limit = 500) => (await h.api('GET', `/v1/sync/changes?homeId=${homeId}&since=${since}&limit=${limit}`, undefined, token)).body;

beforeAll(async () => {
  h = await createHarness();
  token = (await h.signUp('sync@example.com')).token;
  homeId = uuid();
  const [r] = await push({ opId: uuid(), entity: 'home', id: homeId, homeId, op: 'upsert', baseVersion: null, data: HOME });
  expect(r.status).toBe('applied');
});
afterAll(async () => h.close());

describe('push', () => {
  it('is idempotent: a retried operation is applied once and answered identically', async () => {
    const o = { opId: uuid(), entity: 'room', id: uuid(), homeId, op: 'upsert', baseVersion: null, data: room('ห้องทำงาน') };
    const [first] = await push(o);
    const [second] = await push(o);
    expect(first.status).toBe('applied');
    expect(second).toEqual(first);
    expect((await h.db.query('SELECT 1 FROM records WHERE id = $1', [o.id])).rowCount).toBe(1);
  });

  it('detects conflicting edits and returns the server copy', async () => {
    const id = uuid();
    await push({ opId: uuid(), entity: 'room', id, homeId, op: 'upsert', baseVersion: null, data: room('A') });
    const [devA] = await push({ opId: uuid(), entity: 'room', id, homeId, op: 'upsert', baseVersion: 1, data: room('จากเครื่อง A') });
    expect(devA).toMatchObject({ status: 'applied', version: 2 });
    const [devB] = await push({ opId: uuid(), entity: 'room', id, homeId, op: 'upsert', baseVersion: 1, data: room('จากเครื่อง B') });
    expect(devB.status).toBe('conflict');
    expect(devB.server).toMatchObject({ id, version: 2, data: { name: 'จากเครื่อง A' } });
    // After rebasing on version 2 the edit goes through.
    const [retry] = await push({ opId: uuid(), entity: 'room', id, homeId, op: 'upsert', baseVersion: 2, data: room('จากเครื่อง B') });
    expect(retry).toMatchObject({ status: 'applied', version: 3 });
  });

  it('an edit to a record deleted elsewhere is a conflict with the tombstone', async () => {
    const id = uuid();
    await push({ opId: uuid(), entity: 'room', id, homeId, op: 'upsert', baseVersion: null, data: room('ลบ') });
    await push({ opId: uuid(), entity: 'room', id, homeId, op: 'delete', baseVersion: 1 });
    const [r] = await push({ opId: uuid(), entity: 'room', id, homeId, op: 'upsert', baseVersion: 1, data: room('แก้') });
    expect(r.status).toBe('conflict');
    expect(r.server.deleted).toBe(true);
  });

  it('validates every record on the server and reports which field failed', async () => {
    const [bad] = await push({
      opId: uuid(), entity: 'appliance', id: uuid(), homeId, op: 'upsert', baseVersion: null,
      data: { name: 'x', kind: 'ac', sizeId: null, watts: -5, quantity: 1, roomId: null, hoursPerDay: 30, weekendHours: null, standbyEnabled: false, standbyWatts: 0, usagePeriod: 'both' },
    });
    expect(bad.status).toBe('rejected');
    expect(bad.code).toBe('VALIDATION_ERROR');
    expect(bad.message).toMatch(/watts/);
    expect(bad.message).toMatch(/hoursPerDay/);
    const [bill] = await push({
      opId: uuid(), entity: 'bill', id: uuid(), homeId, op: 'upsert', baseVersion: null,
      data: { periodStart: '2026-11-20', periodEnd: '2026-10-20', kwh: 1, amount: 1, meterReading: null, peakKwh: null, offPeakKwh: null, ftSatang: null, vatAmount: null },
    });
    expect(bill.code).toBe('VALIDATION_ERROR');
    const [malformed] = (await h.api('POST', '/v1/sync/push', { ops: [{ opId: 'nope' }] }, token)).body.results;
    expect(malformed.status).toBe('rejected');
  });

  it('refuses to reuse a record id from another home or entity', async () => {
    const id = uuid();
    await push({ opId: uuid(), entity: 'room', id, homeId, op: 'upsert', baseVersion: null, data: room('x') });
    const [r] = await push({ opId: uuid(), entity: 'reading', id, homeId, op: 'upsert', baseVersion: 1, data: reading('2026-12-01T00:00:00+07:00', 5) });
    expect(r.code).toBe('ID_CONFLICT');
  });
});

describe('pull', () => {
  it('returns changes after a cursor, in pages, including deletions', async () => {
    const all = await changes(0);
    const cursor = all.cursor;
    const ids = Array.from({ length: 5 }, () => uuid());
    await push(...ids.map((id, i) => ({ opId: uuid(), entity: 'reading', id, homeId, op: 'upsert', baseVersion: null, data: reading(`2026-12-0${i + 1}T08:00:00+07:00`, 100 + i * 10) })));
    await push({ opId: uuid(), entity: 'reading', id: ids[0], homeId, op: 'delete', baseVersion: 1 });
    const p1 = await changes(cursor, 3);
    expect(p1.changes).toHaveLength(3);
    expect(p1.hasMore).toBe(true);
    const p2 = await changes(p1.cursor, 3);
    expect(p2.hasMore).toBe(false);
    const seen = [...p1.changes, ...p2.changes];
    // 4 live readings + 1 tombstone (the delete is the latest change for ids[0]).
    expect(seen.map((c: { id: string }) => c.id).sort()).toEqual([...ids].sort());
    expect(seen.filter((c: { deleted: boolean }) => c.deleted).map((c: { id: string }) => c.id)).toEqual([ids[0]]);
    const later = await changes(p2.cursor);
    expect(later.changes).toEqual([]);
    expect(later.home).toBeNull();
    const del = (await changes(cursor)).changes.find((c: { id: string }) => c.id === ids[0]);
    expect(del).toMatchObject({ deleted: true, data: null });
  });

  it('includes the home settings when they change', async () => {
    const before = await changes(0);
    const [r] = await push({ opId: uuid(), entity: 'home', id: homeId, homeId, op: 'upsert', baseVersion: before.home.version, data: { ...HOME, target: 999 } });
    expect(r.status).toBe('applied');
    const after = await changes(before.cursor);
    expect(after.home.data.target).toBe(999);
  });
});

describe('server-side alerts', () => {
  it('creates an alert when the forecast exceeds the target, once', async () => {
    const id = uuid();
    const [r] = await push({
      opId: uuid(), entity: 'appliance', id, homeId, op: 'upsert', baseVersion: null,
      data: { name: 'แอร์ใหญ่', kind: 'ac', sizeId: '24000', watts: 2100, quantity: 2, roomId: null, hoursPerDay: 12, weekendHours: null, standbyEnabled: false, standbyWatts: 0, usagePeriod: 'night' },
    });
    expect(r.status).toBe('applied');
    const a = await h.api('GET', '/v1/alerts', undefined, token);
    const forecast = a.body.alerts.filter((x: { titleTh: string }) => x.titleTh === 'ค่าไฟอาจเกินเป้าหมาย');
    expect(forecast).toHaveLength(1);
    expect(forecast[0].read).toBe(false);
    await h.api('POST', '/v1/alerts/read', {}, token);
    const again = await h.api('GET', '/v1/alerts', undefined, token);
    expect(again.body.alerts.filter((x: { titleTh: string }) => x.titleTh === 'ค่าไฟอาจเกินเป้าหมาย')).toHaveLength(1);
    expect(again.body.alerts.every((x: { read: boolean }) => x.read)).toBe(true);
  });
});
