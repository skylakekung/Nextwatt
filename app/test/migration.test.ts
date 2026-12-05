// @vitest-environment node
/**
 * Guest → account migration against the real API: interrupted uploads,
 * replays without duplicates, and local data deleted only after the server
 * confirmed and the account copy was verified.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { HomeData } from '@nextwatt/shared';
import { createHomeWithDefaults } from '../src/data/actions.ts';
import { LocalDb } from '../src/data/local-db.ts';
import { MigrationError, migrateGuest, pendingMigration, type MigrationStage } from '../src/data/migration.ts';
import { SyncEngine } from '../src/data/sync.ts';
import { NetworkError } from '../src/lib/api.ts';
import { MemoryKV } from '../src/lib/kv.ts';
import { HOME, control, createHarness, makeApi, type Harness } from './server.ts';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => h.close());

async function setup(email: string) {
  const { token, user } = await h.signUp(email);
  const kv = new MemoryKV();
  const guest = await new LocalDb(kv, 'guest', false).load();
  const homeId = await createHomeWithDefaults(guest, { ...(HOME as HomeData), name: 'บ้านในเครื่อง' }, {
    lastBill: { kwh: 300, amount: 1200, meterReading: 5000 },
    appliances: [{ kind: 'ac', quantity: 1 }, { kind: 'fridge', quantity: 1 }],
  });
  const net = control();
  const api = makeApi(h, net, () => token);
  const userDb = await new LocalDb(kv, `user:${user.id}`, true).load();
  const sync = new SyncEngine(userDb, api);
  return { kv, guest, homeId, net, api, userDb, sync, userId: user.id as string };
}
const countRecords = async (homeId: string) => (await h.db.query('SELECT 1 FROM records WHERE home_id = $1', [homeId])).rowCount;

describe('guest migration', () => {
  it('moves everything, verifies it, and only then deletes the local copy', async () => {
    const s = await setup('m1@example.com');
    const localCount = s.guest.records(s.homeId, 'room').length + s.guest.records(s.homeId, 'appliance').length + s.guest.records(s.homeId, 'bill').length + s.guest.records(s.homeId, 'reading').length;
    const stages: MigrationStage[] = [];
    const r = await migrateGuest({ ...s, onStage: (x) => stages.push(x) });
    expect(stages).toEqual(['preparing', 'uploading', 'verifying', 'cleaning', 'done']);
    expect(r.homeIds).toEqual([s.homeId]);
    expect(await countRecords(s.homeId)).toBe(localCount);
    expect(s.userDb.home(s.homeId)!.data.name).toBe('บ้านในเครื่อง');
    expect(s.guest.homes()).toEqual([]);
    expect(await pendingMigration(s.kv)).toBeNull();
  });

  it('an upload whose response was lost is replayed with the same id: no duplicates', async () => {
    const s = await setup('m2@example.com');
    s.net.loseNextResponses = 1;
    await expect(migrateGuest(s)).rejects.toBeInstanceOf(NetworkError);
    // Guest data untouched; the frozen payload and its id are on disk.
    expect(s.guest.homes()).toHaveLength(1);
    const p = await pendingMigration(s.kv);
    expect(p).toMatchObject({ userId: s.userId, uploadedAt: null });
    const n = await countRecords(s.homeId);
    expect(n).toBeGreaterThan(0); // the server did store it

    const r = await migrateGuest(s);
    expect(r.replayed).toBe(true);
    expect(r.migrationId).toBe(p!.migrationId);
    expect(await countRecords(s.homeId)).toBe(n);
    expect((await h.db.query('SELECT 1 FROM homes WHERE id = $1', [s.homeId])).rowCount).toBe(1);
    expect(s.guest.homes()).toEqual([]);
  });

  it('if verification cannot run (offline after upload) local data is kept and the retry finishes', async () => {
    const s = await setup('m3@example.com');
    const realPost = s.api.post.bind(s.api);
    s.api.post = (async (path: string, body?: unknown, ro?: never) => {
      const res = await realPost(path, body, ro);
      if (path === '/v1/migrations/guest') s.net.offline = true; // connection drops right after
      return res;
    }) as typeof s.api.post;
    await expect(migrateGuest(s)).rejects.toBeInstanceOf(NetworkError);
    expect(s.guest.homes()).toHaveLength(1);
    expect((await pendingMigration(s.kv))!.uploadedAt).not.toBeNull();
    s.net.offline = false;
    const r = await migrateGuest(s);
    expect(r.homeIds).toEqual([s.homeId]);
    expect(s.guest.homes()).toEqual([]);
  });

  it('data already moved into another account from this device is not copied again', async () => {
    const a = await setup('m4@example.com');
    a.net.loseNextResponses = 1; // A's upload is stored, the answer is lost
    await expect(migrateGuest(a)).rejects.toBeInstanceOf(NetworkError);
    // Account B signs in on the same device (same storage, same guest data).
    const bUser = await h.signUp('m5@example.com');
    const bApi = makeApi(h, control(), () => bUser.token);
    const bDb = await new LocalDb(a.kv, `user:${bUser.user.id}`, true).load();
    const err = await migrateGuest({ kv: a.kv, api: bApi, guest: a.guest, userId: bUser.user.id, userDb: bDb, sync: new SyncEngine(bDb, bApi) }).catch((e) => e);
    expect(err).toBeInstanceOf(MigrationError);
    expect(err.message).toMatch(/บัญชีอื่น/);
    expect(a.guest.homes()).toHaveLength(1); // nothing deleted
    expect(bDb.homes()).toEqual([]);
    // A signs back in: the homes are already in A's account, so it completes.
    const r = await migrateGuest(a);
    expect(r.homeIds).toEqual([a.homeId]);
    expect(a.guest.homes()).toEqual([]);
    expect((await h.db.query('SELECT 1 FROM homes WHERE id = $1', [a.homeId])).rowCount).toBe(1);
  });
});
