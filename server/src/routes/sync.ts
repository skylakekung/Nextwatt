/**
 * Offline-first synchronisation for registered users.
 *
 * Push: the app sends queued operations (create/update/delete of a home or a
 * per-home record). Each operation carries a client-generated opId (makes the
 * call idempotent: a retried op returns the stored result) and the record
 * version the client last saw (optimistic concurrency: a mismatch returns
 * `conflict` with the server copy so the app can merge or ask the user).
 * Nothing is reported as applied before it is committed.
 *
 * Pull: per home, every change with seq > cursor, including tombstones for
 * deletions. Writes to a home are serialised by locking its row, so seq values
 * within one home commit in order and a cursor never skips a change.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Queryable } from '../db/index.ts';
import { ApiError, err, parse, zodDetails } from '../http/errors.ts';
import { requireAuth } from '../http/auth.ts';
import {
  encHome,
  encRecord,
  homeRecordDto,
  lockHome,
  recordDto,
  roleIn,
  type HomeRow,
  type RecordRow,
} from '../services/homes.ts';
import { refreshHomeAlerts } from '../services/alerts.ts';
import {
  ENTITY_SCHEMAS,
  ENTITY_WRITE_ROLE,
  ROLE_RANK,
  syncOp,
  type SyncOp,
  type SyncOpResult,
} from '@nextwatt/shared';

const MAX_OPS = 200;
const RECORD_COLS = 'id, home_id, entity, version, seq, data_enc, updated_at, updated_by, deleted_at';

class Rejected extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

function validate(op: SyncOp): unknown {
  const schema = ENTITY_SCHEMAS[op.entity];
  const r = schema.safeParse(op.data);
  if (!r.success) {
    throw new Rejected('VALIDATION_ERROR', zodDetails(r.error).map((d) => `${d.path}: ${d.message}`).join('; '));
  }
  return r.data;
}

async function activeHomeCount(q: Queryable, userId: string): Promise<number> {
  const r = await q.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM home_members m JOIN homes h ON h.id = m.home_id WHERE m.user_id = $1 AND h.deleted_at IS NULL',
    [userId],
  );
  return Number(r.rows[0].n);
}

async function applyHomeOp(ctx: AppContext, q: Queryable, userId: string, op: SyncOp): Promise<SyncOpResult> {
  if (op.homeId !== op.id) throw new Rejected('INVALID_OP', 'homeId must equal id for home operations');
  const now = ctx.now();
  const home = await lockHome(q, op.id);
  if (!home) {
    if (op.op === 'delete') return { opId: op.opId, status: 'applied', version: 0, seq: 0 };
    if (op.baseVersion !== null) return { opId: op.opId, status: 'conflict', server: null };
    const data = validate(op);
    const r = await q.query<HomeRow>(
      `INSERT INTO homes(id, owner_id, data_enc, created_at, updated_at, updated_by) VALUES ($1,$2,$3,$4,$4,$2)
       RETURNING id, owner_id, data_enc, version, seq, updated_at, updated_by, deleted_at`,
      [op.id, userId, encHome(ctx, op.id, data as never), now],
    );
    await q.query("INSERT INTO home_members(home_id, user_id, role, created_at) VALUES ($1,$2,'owner',$3)", [op.id, userId, now]);
    return { opId: op.opId, status: 'applied', version: r.rows[0].version, seq: r.rows[0].seq };
  }
  const role = await q.query<{ role: string }>('SELECT role FROM home_members WHERE home_id = $1 AND user_id = $2', [op.id, userId]);
  if (!role.rows[0]) throw new Rejected('NOT_FOUND', 'ไม่พบบ้านนี้ หรือคุณไม่ได้เป็นสมาชิกแล้ว');
  if (role.rows[0].role !== 'owner') throw new Rejected('FORBIDDEN', 'เฉพาะเจ้าของบ้านแก้ไขการตั้งค่าบ้านได้');
  if (home.deleted_at) {
    if (op.op === 'delete') return { opId: op.opId, status: 'applied', version: home.version, seq: home.seq };
    return { opId: op.opId, status: 'conflict', server: homeRecordDto(ctx, home) };
  }
  if (op.baseVersion !== home.version) return { opId: op.opId, status: 'conflict', server: homeRecordDto(ctx, home) };
  if (op.op === 'delete') {
    if ((await activeHomeCount(q, userId)) <= 1) throw new Rejected('LAST_HOME', 'ลบบ้านสุดท้ายไม่ได้ ต้องมีอย่างน้อย 1 บ้าน');
    // Records are erased now; the home row stays as a tombstone (no data) so
    // other members' devices learn about the deletion on their next pull.
    await q.query('DELETE FROM records WHERE home_id = $1', [op.id]);
    await q.query('DELETE FROM invites WHERE home_id = $1', [op.id]);
    const r = await q.query<{ version: number; seq: number }>(
      "UPDATE homes SET data_enc = NULL, deleted_at = $2, updated_at = $2, updated_by = $3, version = version + 1, seq = nextval('change_seq') WHERE id = $1 RETURNING version, seq",
      [op.id, now, userId],
    );
    return { opId: op.opId, status: 'applied', version: r.rows[0].version, seq: r.rows[0].seq };
  }
  const data = validate(op);
  const r = await q.query<{ version: number; seq: number }>(
    "UPDATE homes SET data_enc = $2, updated_at = $3, updated_by = $4, version = version + 1, seq = nextval('change_seq') WHERE id = $1 RETURNING version, seq",
    [op.id, encHome(ctx, op.id, data as never), now, userId],
  );
  return { opId: op.opId, status: 'applied', version: r.rows[0].version, seq: r.rows[0].seq };
}

async function applyRecordOp(ctx: AppContext, q: Queryable, userId: string, op: SyncOp): Promise<SyncOpResult> {
  const now = ctx.now();
  const home = await lockHome(q, op.homeId);
  const role = home && !home.deleted_at ? await roleIn(q, op.homeId, userId) : null;
  if (!home || home.deleted_at || !role) throw new Rejected('NOT_FOUND', 'ไม่พบบ้านนี้ หรือคุณไม่ได้เป็นสมาชิกแล้ว');
  if (ROLE_RANK[role] < ROLE_RANK[ENTITY_WRITE_ROLE[op.entity]]) throw new Rejected('FORBIDDEN', 'สิทธิ์ดูอย่างเดียว แก้ไขข้อมูลบ้านนี้ไม่ได้');
  const existing = (await q.query<RecordRow>(`SELECT ${RECORD_COLS} FROM records WHERE id = $1 FOR UPDATE`, [op.id])).rows[0];
  if (!existing) {
    if (op.op === 'delete') return { opId: op.opId, status: 'applied', version: 0, seq: 0 };
    if (op.baseVersion !== null) return { opId: op.opId, status: 'conflict', server: null };
    const data = validate(op);
    const r = await q.query<{ version: number; seq: number }>(
      `INSERT INTO records(id, home_id, entity, data_enc, created_by, updated_by, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$5,$6,$6) RETURNING version, seq`,
      [op.id, op.homeId, op.entity, encRecord(ctx, op.id, op.entity, data), userId, now],
    );
    return { opId: op.opId, status: 'applied', version: r.rows[0].version, seq: r.rows[0].seq };
  }
  if (existing.home_id !== op.homeId || existing.entity !== op.entity) throw new Rejected('ID_CONFLICT', 'รหัสรายการซ้ำกับข้อมูลอื่น');
  if (existing.deleted_at) {
    if (op.op === 'delete') return { opId: op.opId, status: 'applied', version: existing.version, seq: existing.seq };
    return { opId: op.opId, status: 'conflict', server: recordDto(ctx, existing) };
  }
  if (op.baseVersion !== existing.version) return { opId: op.opId, status: 'conflict', server: recordDto(ctx, existing) };
  if (op.op === 'delete') {
    const r = await q.query<{ version: number; seq: number }>(
      "UPDATE records SET data_enc = NULL, deleted_at = $2, updated_at = $2, updated_by = $3, version = version + 1, seq = nextval('change_seq') WHERE id = $1 RETURNING version, seq",
      [op.id, now, userId],
    );
    return { opId: op.opId, status: 'applied', version: r.rows[0].version, seq: r.rows[0].seq };
  }
  const data = validate(op);
  const r = await q.query<{ version: number; seq: number }>(
    "UPDATE records SET data_enc = $2, updated_at = $3, updated_by = $4, version = version + 1, seq = nextval('change_seq') WHERE id = $1 RETURNING version, seq",
    [op.id, encRecord(ctx, op.id, op.entity, data), now, userId],
  );
  return { opId: op.opId, status: 'applied', version: r.rows[0].version, seq: r.rows[0].seq };
}

export async function applyOp(ctx: AppContext, userId: string, op: SyncOp): Promise<SyncOpResult> {
  const prior = await ctx.db.query<{ user_id: string; result: SyncOpResult }>('SELECT user_id, result FROM sync_ops WHERE op_id = $1', [op.opId]);
  if (prior.rows[0]) {
    if (prior.rows[0].user_id !== userId) return { opId: op.opId, status: 'rejected', code: 'INVALID_OP', message: 'opId already used' };
    return prior.rows[0].result;
  }
  try {
    return await ctx.db.tx(async (q) => {
      const result = op.entity === 'home' ? await applyHomeOp(ctx, q, userId, op) : await applyRecordOp(ctx, q, userId, op);
      // Conflicts are not stored: the client resolves and retries.
      if (result.status === 'applied') {
        await q.query('INSERT INTO sync_ops(op_id, user_id, result, created_at) VALUES ($1,$2,$3,$4)', [op.opId, userId, JSON.stringify(result), ctx.now()]);
      }
      return result;
    });
  } catch (e) {
    if (e instanceof Rejected) {
      const result: SyncOpResult = { opId: op.opId, status: 'rejected', code: e.code, message: e.message };
      await ctx.db
        .query('INSERT INTO sync_ops(op_id, user_id, result, created_at) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [op.opId, userId, JSON.stringify(result), ctx.now()])
        .catch(() => undefined);
      return result;
    }
    if (typeof e === 'object' && e && (e as { code?: string }).code === '23505') {
      return { opId: op.opId, status: 'rejected', code: 'ID_CONFLICT', message: 'รหัสรายการซ้ำกับข้อมูลอื่น' };
    }
    throw e;
  }
}

export function registerSyncRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post('/v1/sync/push', { bodyLimit: 2 * 1024 * 1024 }, async (req) => {
    const auth = requireAuth(req);
    const body = parse(z.object({ ops: z.array(z.unknown()).max(MAX_OPS) }), req.body);
    const results: SyncOpResult[] = [];
    const touched = new Set<string>();
    for (const raw of body.ops) {
      const parsed = syncOp.safeParse(raw);
      if (!parsed.success) {
        const opId = typeof raw === 'object' && raw && 'opId' in raw ? String((raw as { opId: unknown }).opId) : '';
        results.push({ opId, status: 'rejected', code: 'VALIDATION_ERROR', message: zodDetails(parsed.error).map((d) => `${d.path}: ${d.message}`).join('; ') });
        continue;
      }
      const r = await applyOp(ctx, auth.userId, parsed.data);
      results.push(r);
      if (r.status === 'applied') touched.add(parsed.data.homeId);
    }
    for (const homeId of touched) {
      await refreshHomeAlerts(ctx, homeId).catch((e) => req.log.warn({ err: e }, 'alert refresh failed'));
    }
    return { results };
  });

  app.get('/v1/sync/changes', async (req) => {
    const auth = requireAuth(req);
    const qs = parse(
      z.object({ homeId: z.uuid(), since: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(1000).default(500) }),
      req.query,
    );
    const role = await roleIn(ctx.db, qs.homeId, auth.userId);
    if (!role) {
      // Tell the device the home is gone for this user (deleted or removed).
      const h = await ctx.db.query<{ deleted_at: Date | null }>('SELECT deleted_at FROM homes WHERE id = $1', [qs.homeId]);
      throw new ApiError(404, h.rows[0]?.deleted_at ? 'HOME_DELETED' : 'NOT_A_MEMBER', 'ไม่พบบ้านนี้ หรือคุณไม่ได้เป็นสมาชิกแล้ว');
    }
    const home = (
      await ctx.db.query<HomeRow>('SELECT id, owner_id, data_enc, version, seq, updated_at, updated_by, deleted_at FROM homes WHERE id = $1', [qs.homeId])
    ).rows[0];
    const recs = await ctx.db.query<RecordRow>(
      `SELECT ${RECORD_COLS} FROM records WHERE home_id = $1 AND seq > $2 ORDER BY seq LIMIT $3`,
      [qs.homeId, qs.since, qs.limit + 1],
    );
    const hasMore = recs.rows.length > qs.limit;
    const rows = recs.rows.slice(0, qs.limit);
    const changes = rows.map((r) => recordDto(ctx, r));
    let cursor = rows.length ? rows[rows.length - 1].seq : qs.since;
    const includeHome = home.seq > qs.since && (!hasMore || home.seq <= cursor);
    if (includeHome) cursor = Math.max(cursor, home.seq);
    return {
      role,
      home: includeHome ? homeRecordDto(ctx, home) : null,
      changes,
      cursor,
      hasMore,
    };
  });
}

