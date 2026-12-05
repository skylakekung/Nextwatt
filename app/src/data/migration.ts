/**
 * Guest → account migration.
 *
 * Steps (each safe to interrupt and resume):
 *  1. A migration id is generated and persisted in the guest namespace BEFORE
 *     anything is sent, together with a frozen snapshot of the payload.
 *  2. The payload is uploaded in one request; the server stores everything in
 *     one transaction and remembers the migration id, so re-sending after a
 *     timeout returns the original result instead of creating duplicates.
 *  3. The app pulls the migrated homes from the server into the account's
 *     local database and checks that every record arrived.
 *  4. Only then is the guest data deleted from the device.
 *
 * If any step fails the guest data stays untouched and the user can retry.
 */
import type { EntityDataMap, HomeData, RecordEntity } from '@nextwatt/shared';
import { getJson, setJson, type KVStore } from '../lib/kv.ts';
import { ApiError, type Api } from '../lib/api.ts';
import type { LocalDb } from './local-db.ts';
import type { SyncEngine } from './sync.ts';
import { tr } from '../i18n.ts';

export interface MigrationPayload {
  migrationId: string;
  homes: { home: { id: string; data: HomeData }; records: { id: string; entity: RecordEntity; data: EntityDataMap[RecordEntity] }[] }[];
}

export interface PendingMigration {
  migrationId: string;
  userId: string;
  payload: MigrationPayload;
  startedAt: string;
  /** Set once the server confirmed the upload. */
  uploadedAt: string | null;
  result: MigrationResult | null;
}

export interface MigrationResult {
  migrationId: string;
  homeIds: string[];
  counts: Record<string, number>;
  skipped: { id: string; entity: string; reason: string }[];
  replayed: boolean;
}

export type MigrationStage = 'preparing' | 'uploading' | 'verifying' | 'cleaning' | 'done';

const KEY = 'nw:guest:migration';

export async function pendingMigration(kv: KVStore): Promise<PendingMigration | null> {
  return getJson<PendingMigration>(kv, KEY);
}

export function buildPayload(guest: LocalDb, migrationId: string): MigrationPayload {
  return {
    migrationId,
    homes: guest.homes().map((h) => ({
      home: { id: h.id, data: h.data },
      records: (guest.recs.get(h.id) ?? []).map((r) => ({ id: r.id, entity: r.entity, data: r.data })),
    })),
  };
}

export class MigrationError extends Error {
  stage: MigrationStage;
  constructor(stage: MigrationStage, message: string) {
    super(message);
    this.stage = stage;
  }
}

/**
 * Run (or resume) the migration of `guest` into the signed-in account.
 * `userDb`/`sync` belong to the account. Returns the server result.
 */
export async function migrateGuest(opts: {
  kv: KVStore;
  api: Api;
  guest: LocalDb;
  userId: string;
  userDb: LocalDb;
  sync: SyncEngine;
  onStage?: (s: MigrationStage) => void;
}): Promise<MigrationResult> {
  const { kv, api, guest, userId, userDb, sync, onStage } = opts;
  onStage?.('preparing');
  let pending = await pendingMigration(kv);
  if (pending && pending.userId !== userId) {
    // Started for another account and never finished: the server will refuse
    // that id for this user, so start over with a fresh id.
    pending = null;
  }
  if (!pending) {
    if (guest.homes().length === 0) throw new MigrationError('preparing', tr('ไม่มีข้อมูลในเครื่องให้ย้าย'));
    const migrationId = crypto.randomUUID();
    pending = { migrationId, userId, payload: buildPayload(guest, migrationId), startedAt: new Date().toISOString(), uploadedAt: null, result: null };
    await setJson(kv, KEY, pending);
  }

  if (!pending.result) {
    onStage?.('uploading');
    let result: MigrationResult;
    try {
      result = await api.post<MigrationResult>('/v1/migrations/guest', pending.payload, { timeoutMs: 60_000 });
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'ID_CONFLICT')) throw e;
      // These homes already exist on the server: either an earlier upload for
      // THIS account whose answer was lost under a different migration id, or
      // they were moved into ANOTHER account from this device.
      await sync.sync();
      const homeIds = pending.payload.homes.map((h) => h.home.id);
      if (!homeIds.every((id) => userDb.home(id))) {
        throw new MigrationError('uploading', tr('ข้อมูลในเครื่องนี้ถูกย้ายเข้าบัญชีอื่นไปแล้ว เข้าสู่ระบบด้วยบัญชีนั้นเพื่อใช้งานต่อ หรือลบสำเนาในเครื่องได้'));
      }
      result = { migrationId: pending.migrationId, homeIds, counts: {}, skipped: [], replayed: true };
    }
    pending = { ...pending, uploadedAt: new Date().toISOString(), result };
    await setJson(kv, KEY, pending);
  }
  const result = pending.result!;

  onStage?.('verifying');
  await sync.sync();
  const expected = new Map<string, number>();
  for (const h of pending.payload.homes) expected.set(h.home.id, h.records.length);
  const skippedByHome = new Map<string, number>();
  const skippedIds = new Set(result.skipped.map((s) => s.id));
  for (const h of pending.payload.homes) skippedByHome.set(h.home.id, h.records.filter((r) => skippedIds.has(r.id)).length);
  for (const [homeId, n] of expected) {
    if (!userDb.home(homeId)) throw new MigrationError('verifying', tr('ย้ายข้อมูลแล้วแต่ยังตรวจสอบบ้านในบัญชีไม่ได้ ลองอีกครั้ง'));
    const got = (userDb.recs.get(homeId) ?? []).length;
    if (got < n - (skippedByHome.get(homeId) ?? 0)) throw new MigrationError('verifying', tr('ข้อมูลบางส่วนยังไม่ครบ ลองตรวจสอบอีกครั้ง'));
  }

  onStage?.('cleaning');
  await guest.wipe();
  await kv.remove(KEY);
  if (!userDb.meta.currentHomeId || !userDb.home(userDb.meta.currentHomeId)) await userDb.setMeta({ currentHomeId: result.homeIds[0] ?? null });
  onStage?.('done');
  return result;
}
