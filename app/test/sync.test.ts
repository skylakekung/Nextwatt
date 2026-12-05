// @vitest-environment node
/**
 * Offline-first sync against the real API: idempotent retries, lost
 * responses, conflicts between devices, permission rejections and removal.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { HomeData } from '@nextwatt/shared';
import { LocalDb } from '../src/data/local-db.ts';
import { SyncEngine } from '../src/data/sync.ts';
import { NetworkError } from '../src/lib/api.ts';
import { MemoryKV } from '../src/lib/kv.ts';
import { HOME, appliance, control, createHarness, makeApi, type FetchControl, type Harness } from './server.ts';

let h: Harness;
let ownerToken: string;
let viewerToken: string;

interface Device {
  db: LocalDb;
  sync: SyncEngine;
  net: FetchControl;
}
async function device(token: string, kv = new MemoryKV()): Promise<Device> {
  const net = control();
  const db = await new LocalDb(kv, 'user:test', true).load();
  return { db, net, sync: new SyncEngine(db, makeApi(h, net, () => token)) };
}
const serverRows = async (id: string) => (await h.db.query<{ version: number }>('SELECT version FROM records WHERE id = $1', [id])).rows;

beforeAll(async () => {
  h = await createHarness();
  ownerToken = (await h.signUp('owner@example.com', { name: 'เจ้าของ' })).token;
  viewerToken = (await h.signUp('viewer@example.com', { name: 'คนดู' })).token;
});
afterAll(async () => h.close());

describe('sync between devices', () => {
  it('a home and its records created on one device appear on another', async () => {
    const a = await device(ownerToken);
    const home = await a.db.createHome(HOME as HomeData);
    await a.db.upsert(home.id, 'appliance', appliance('แอร์ห้องนอน'));
    await a.sync.sync();
    expect(a.db.outbox).toEqual([]);
    expect(a.db.home(home.id)!.version).toBe(1);

    const b = await device(ownerToken);
    await b.sync.sync();
    expect(b.db.home(home.id)!.data.name).toBe(HOME.name);
    expect(b.db.records(home.id, 'appliance').map((r) => r.data.name)).toEqual(['แอร์ห้องนอน']);
  });

  it('offline edits stay queued and are not marked synced until the server confirms', async () => {
    const a = await device(ownerToken);
    await a.sync.sync();
    const homeId = a.db.homes()[0].id;
    a.net.offline = true;
    const rec = await a.db.upsert(homeId, 'appliance', appliance('พัดลม', { kind: 'fan', sizeId: null, watts: 50 }));
    await expect(a.sync.sync()).rejects.toBeInstanceOf(NetworkError);
    expect(a.sync.status.state).toBe('offline');
    expect(a.db.record(homeId, rec.id)!.version).toBeNull();
    expect(a.db.pendingCount()).toBe(1);
    a.net.offline = false;
    await a.sync.sync();
    expect(a.db.record(homeId, rec.id)!.version).toBe(1);
    expect(a.db.pendingCount()).toBe(0);
  });

  it('a lost response is retried with the same operation id and applied once', async () => {
    const kv = new MemoryKV();
    const a = await device(ownerToken, kv);
    await a.sync.sync();
    const homeId = a.db.homes()[0].id;
    const rec = await a.db.upsert(homeId, 'reading', { readAt: '2026-12-01T08:00:00+07:00', value: 1500, peak: null, offPeak: null, source: 'manual' });
    a.net.loseNextResponses = 1; // the push reaches the server, the answer does not
    await expect(a.sync.sync()).rejects.toBeInstanceOf(NetworkError);
    const op = a.db.outbox.find((o) => o.id === rec.id)!;
    expect(op.attempted).toBe(true);
    // Edit again before the retry: the sent op must stay byte-identical.
    await a.db.upsert(homeId, 'reading', { readAt: '2026-12-01T08:00:00+07:00', value: 1501, peak: null, offPeak: null, source: 'manual' }, rec.id);
    // The app restarts; the queue is read back from storage.
    const restarted = await device(ownerToken, kv);
    expect(restarted.db.outbox.find((o) => o.opId === op.opId)).toMatchObject({ data: op.data, baseVersion: op.baseVersion });
    await restarted.sync.sync();
    expect(await serverRows(rec.id)).toEqual([{ version: 2 }]); // created once (v1), edited once (v2)
    expect(restarted.db.record(homeId, rec.id)!.data).toMatchObject({ value: 1501 });
    expect(restarted.db.pendingCount()).toBe(0);
  });
});

describe('conflicts', () => {
  async function twoDevices() {
    const a = await device(ownerToken);
    const b = await device(ownerToken);
    await a.sync.sync();
    const homeId = a.db.homes()[0].id;
    const rec = await a.db.upsert(homeId, 'appliance', appliance('ทีวี', { kind: 'tv', sizeId: null, watts: 120, hoursPerDay: 4 }));
    await a.sync.sync();
    await b.sync.sync();
    return { a, b, homeId, id: rec.id };
  }

  it('edits to different fields on two devices are merged', async () => {
    const { a, b, homeId, id } = await twoDevices();
    await a.db.upsert(homeId, 'appliance', { ...a.db.record(homeId, id)!.data, hoursPerDay: 6 } as never, id);
    await b.db.upsert(homeId, 'appliance', { ...b.db.record(homeId, id)!.data, watts: 150 } as never, id);
    await a.sync.sync();
    await b.sync.sync();
    await a.sync.sync();
    for (const d of [a, b]) expect(d.db.record(homeId, id)!.data).toMatchObject({ hoursPerDay: 6, watts: 150 });
    expect(b.db.openIssues()).toEqual([]);
  });

  it('the same field edited on two devices: the first to sync wins and the other is told', async () => {
    const { a, b, homeId, id } = await twoDevices();
    await a.db.upsert(homeId, 'appliance', { ...a.db.record(homeId, id)!.data, hoursPerDay: 2 } as never, id);
    await b.db.upsert(homeId, 'appliance', { ...b.db.record(homeId, id)!.data, hoursPerDay: 9 } as never, id);
    await a.sync.sync();
    await b.sync.sync();
    expect(b.db.record(homeId, id)!.data).toMatchObject({ hoursPerDay: 2 });
    const [issue] = b.db.openIssues();
    expect(issue).toMatchObject({ kind: 'server-won', fields: ['hoursPerDay'], recordId: id });
    expect((issue.local as { hoursPerDay: number }).hoursPerDay).toBe(9); // kept so the user can re-apply it
  });

  it('a delete of something edited elsewhere is not applied and the record comes back', async () => {
    const { a, b, homeId, id } = await twoDevices();
    await a.db.upsert(homeId, 'appliance', { ...a.db.record(homeId, id)!.data, name: 'ทีวีใหม่' } as never, id);
    await a.sync.sync();
    await b.db.remove(homeId, id);
    await b.sync.sync();
    expect(b.db.openIssues()[0]).toMatchObject({ kind: 'delete-blocked', recordId: id });
    expect((b.db.record(homeId, id)!.data as { name: string }).name).toBe('ทีวีใหม่');
    expect(await serverRows(id)).toHaveLength(1);
  });

  it('an edit to something deleted elsewhere is reported and removed locally', async () => {
    const { a, b, homeId, id } = await twoDevices();
    await a.db.remove(homeId, id);
    await a.sync.sync();
    await b.db.upsert(homeId, 'appliance', { ...b.db.record(homeId, id)!.data, quantity: 3 } as never, id);
    await b.sync.sync();
    expect(b.db.openIssues()[0]).toMatchObject({ kind: 'deleted-remotely', recordId: id });
    expect(b.db.record(homeId, id)).toBeUndefined();
  });
});

describe('permissions and membership', () => {
  it("a viewer's offline edit is rejected by the server and reverted", async () => {
    const owner = await device(ownerToken);
    await owner.sync.sync();
    const homeId = owner.db.homes()[0].id;
    const inv = await h.api('POST', `/v1/homes/${homeId}/invites`, { kind: 'link', role: 'viewer' }, ownerToken);
    const token = /#token=(.+)$/.exec(inv.body.link)![1];
    expect((await h.api('POST', '/v1/invites/accept', { token }, viewerToken)).status).toBe(200);

    const v = await device(viewerToken);
    await v.sync.sync();
    expect(v.db.home(homeId)!.role).toBe('viewer');
    const target = v.db.records(homeId, 'appliance')[0];
    await v.db.upsert(homeId, 'appliance', { ...target.data, name: 'แก้โดยคนดู' }, target.id);
    await v.sync.sync();
    expect(v.db.openIssues()[0]).toMatchObject({ kind: 'rejected', recordId: target.id });
    expect((v.db.record(homeId, target.id)!.data as { name: string }).name).toBe(target.data.name);
    expect(v.db.pendingCount()).toBe(0);
  });

  it("a viewer's rejected delete is undone: the record comes back", async () => {
    const v = await device(viewerToken);
    await v.sync.sync();
    const homeId = v.db.homes()[0].id;
    const target = v.db.records(homeId, 'appliance')[0];
    await v.db.remove(homeId, target.id);
    expect(v.db.record(homeId, target.id)).toBeUndefined();
    await v.sync.sync();
    expect(v.db.openIssues().some((i) => i.kind === 'rejected' && i.recordId === target.id)).toBe(true);
    expect(v.db.record(homeId, target.id)?.data).toEqual(target.data);
  });

  it('a home the user was removed from disappears from the device with a notice', async () => {
    const v = await device(viewerToken);
    await v.sync.sync();
    const homeId = v.db.homes()[0].id;
    const viewerId = (await h.api('GET', '/v1/me', undefined, viewerToken)).body.user.id;
    expect((await h.api('DELETE', `/v1/homes/${homeId}/members/${viewerId}`, undefined, ownerToken)).status).toBe(204);
    await v.sync.sync();
    expect(v.db.home(homeId)).toBeUndefined();
    expect(v.db.openIssues().some((i) => i.kind === 'home-removed')).toBe(true);
  });
});
