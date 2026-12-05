/**
 * Home membership and authorisation. Every per-home read or write goes through
 * `requireRole`, so permissions are enforced on the server regardless of what
 * the app shows. Non-members get 404 (a home's existence is not revealed).
 */
import type { AppContext } from '../context.ts';
import type { Queryable } from '../db/index.ts';
import { aad } from '../crypto/field-crypto.ts';
import { err } from '../http/errors.ts';
import { ROLE_RANK, type HomeData, type Role, type ServerRecord, type SyncEntity } from '@nextwatt/shared';

export interface HomeRow {
  id: string;
  owner_id: string;
  data_enc: string | null;
  version: number;
  seq: number;
  updated_at: Date;
  updated_by: string | null;
  deleted_at: Date | null;
}

export async function roleIn(q: Queryable, homeId: string, userId: string): Promise<Role | null> {
  const r = await q.query<{ role: Role }>(
    'SELECT m.role FROM home_members m JOIN homes h ON h.id = m.home_id WHERE m.home_id = $1 AND m.user_id = $2 AND h.deleted_at IS NULL',
    [homeId, userId],
  );
  return r.rows[0]?.role ?? null;
}

export async function requireRole(q: Queryable, homeId: string, userId: string, min: Role): Promise<Role> {
  const role = await roleIn(q, homeId, userId);
  if (!role) throw err.notFound('ไม่พบบ้านนี้ หรือคุณไม่ได้เป็นสมาชิกแล้ว');
  if (ROLE_RANK[role] < ROLE_RANK[min]) throw err.forbidden();
  return role;
}

export function encHome(ctx: AppContext, id: string, data: HomeData): string {
  return ctx.crypto.encryptJson(data, aad('homes', 'data_enc', id));
}

export function decHome(ctx: AppContext, row: Pick<HomeRow, 'id' | 'data_enc'>): HomeData | null {
  return row.data_enc ? ctx.crypto.decryptJson<HomeData>(row.data_enc, aad('homes', 'data_enc', row.id)) : null;
}

export function encRecord(ctx: AppContext, id: string, entity: string, data: unknown): string {
  return ctx.crypto.encryptJson(data, aad(`records/${entity}`, 'data_enc', id));
}

export function decRecord<T = unknown>(ctx: AppContext, id: string, entity: string, enc: string | null): T | null {
  return enc ? ctx.crypto.decryptJson<T>(enc, aad(`records/${entity}`, 'data_enc', id)) : null;
}

export interface RecordRow {
  id: string;
  home_id: string;
  entity: string;
  version: number;
  seq: number;
  data_enc: string | null;
  updated_at: Date;
  updated_by: string | null;
  deleted_at: Date | null;
}

export function recordDto(ctx: AppContext, r: RecordRow): ServerRecord {
  return {
    id: r.id,
    homeId: r.home_id,
    entity: r.entity as SyncEntity,
    version: r.version,
    seq: r.seq,
    data: r.deleted_at ? null : decRecord(ctx, r.id, r.entity, r.data_enc),
    deleted: r.deleted_at !== null,
    updatedAt: new Date(r.updated_at).toISOString(),
    updatedBy: r.updated_by,
  };
}

export function homeRecordDto(ctx: AppContext, h: HomeRow): ServerRecord<HomeData> {
  return {
    id: h.id,
    homeId: h.id,
    entity: 'home',
    version: h.version,
    seq: h.seq,
    data: h.deleted_at ? null : decHome(ctx, h),
    deleted: h.deleted_at !== null,
    updatedAt: new Date(h.updated_at).toISOString(),
    updatedBy: h.updated_by,
  };
}

/** Lock the home row so writes to one home are serialised (sync cursor safety). */
export async function lockHome(q: Queryable, homeId: string): Promise<HomeRow | null> {
  const r = await q.query<HomeRow>(
    'SELECT id, owner_id, data_enc, version, seq, updated_at, updated_by, deleted_at FROM homes WHERE id = $1 FOR UPDATE',
    [homeId],
  );
  return r.rows[0] ?? null;
}

/** Default rooms for a new home (the "no room" bucket is roomId = null). */
export const DEFAULT_ROOMS = ['ห้องนอน', 'ห้องนั่งเล่น', 'ครัว', 'ห้องน้ำ'];
