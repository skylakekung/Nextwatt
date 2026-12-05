/**
 * Reference data (tariffs), alerts, guest-to-account migration, support.
 */
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { aad } from '../crypto/field-crypto.ts';
import { isUniqueViolation } from '../db/index.ts';
import { err, parse, zodDetails } from '../http/errors.ts';
import { requireAuth } from '../http/auth.ts';
import { supportMail } from '../mail/templates.ts';
import { encHome, encRecord } from '../services/homes.ts';
import { refreshHomeAlerts } from '../services/alerts.ts';
import { latestBundle } from '../services/tariffs.ts';
import { decUser, userById } from '../services/users.ts';
import { ENTITY_SCHEMAS, RECORD_ENTITIES, email, homeData, type RecordEntity } from '@nextwatt/shared';

export function registerMiscRoutes(app: FastifyInstance, ctx: AppContext): void {
  // ---- Tariff reference data (public: guests need it too) -----------------
  app.get('/v1/reference/tariffs', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const bundle = await latestBundle(ctx);
    if (!bundle) throw err.notFound('ยังไม่มีข้อมูลอัตราค่าไฟ');
    const etag = `"tariffs-${bundle.revision}"`;
    reply.header('ETag', etag).header('Cache-Control', 'no-cache');
    if (req.headers['if-none-match'] === etag) return reply.status(304).send();
    return { bundle, servedAt: ctx.now().toISOString() };
  });

  // ---- Alerts -------------------------------------------------------------
  app.get('/v1/alerts', async (req) => {
    const auth = requireAuth(req);
    const homes = await ctx.db.query<{ home_id: string }>(
      'SELECT m.home_id FROM home_members m JOIN homes h ON h.id = m.home_id WHERE m.user_id = $1 AND h.deleted_at IS NULL',
      [auth.userId],
    );
    for (const h of homes.rows) await refreshHomeAlerts(ctx, h.home_id).catch((e) => req.log.warn({ err: e }, 'alert refresh failed'));
    const r = await ctx.db.query<{ id: string; home_id: string | null; kind: string; data_enc: string; created_at: Date; read_at: Date | null }>(
      'SELECT id, home_id, kind, data_enc, created_at, read_at FROM alerts WHERE user_id = $1 ORDER BY created_at DESC LIMIT 200',
      [auth.userId],
    );
    return {
      alerts: r.rows.map((a) => ({
        id: a.id,
        homeId: a.home_id,
        kind: a.kind,
        ...ctx.crypto.decryptJson<{ titleTh: string; bodyTh: string; link: string | null }>(a.data_enc, aad('alerts', 'data_enc', a.id)),
        createdAt: new Date(a.created_at).toISOString(),
        read: a.read_at !== null,
      })),
    };
  });

  app.post('/v1/alerts/read', async (req) => {
    const auth = requireAuth(req);
    const body = parse(z.object({ ids: z.array(z.uuid()).max(500).optional() }), req.body ?? {});
    if (body.ids) {
      await ctx.db.query('UPDATE alerts SET read_at = $3 WHERE user_id = $1 AND id = ANY($2::uuid[]) AND read_at IS NULL', [auth.userId, body.ids, ctx.now()]);
    } else {
      await ctx.db.query('UPDATE alerts SET read_at = $2 WHERE user_id = $1 AND read_at IS NULL', [auth.userId, ctx.now()]);
    }
    return { status: 'ok' };
  });

  // ---- Guest → account migration ------------------------------------------
  const migrationBody = z.object({
    migrationId: z.uuid(),
    homes: z
      .array(
        z.object({
          home: z.object({ id: z.uuid(), data: z.unknown() }),
          records: z.array(z.object({ id: z.uuid(), entity: z.enum(RECORD_ENTITIES), data: z.unknown() })).max(20_000),
        }),
      )
      .min(1)
      .max(20),
  });

  /**
   * Moves a guest's local homes into the signed-in account in ONE transaction:
   * either everything is stored or nothing is. Records keep the ids generated
   * on the device and the migration id is recorded, so re-sending after an
   * interrupted request returns the first result instead of duplicating data.
   */
  app.post('/v1/migrations/guest', { bodyLimit: 8 * 1024 * 1024, config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req) => {
    const auth = requireAuth(req);
    const body = parse(migrationBody, req.body);
    const prior = await ctx.db.query<{ user_id: string; result: unknown }>('SELECT user_id, result FROM guest_migrations WHERE id = $1', [body.migrationId]);
    if (prior.rows[0]) {
      if (prior.rows[0].user_id !== auth.userId) throw err.conflict('INVALID_MIGRATION', 'รหัสการย้ายข้อมูลไม่ถูกต้อง');
      const stored = prior.rows[0].result;
      return { ...(typeof stored === 'string' ? JSON.parse(stored) : (stored as object)), replayed: true };
    }
    const now = ctx.now();
    const skipped: { id: string; entity: string; reason: string }[] = [];
    const counts: Record<string, number> = {};
    const homeIds: string[] = [];
    await ctx.db.tx(async (q) => {
      for (const h of body.homes) {
        if (homeIds.includes(h.home.id)) throw err.conflict('ID_CONFLICT', 'รหัสบ้านซ้ำในข้อมูลที่ส่งมา');
        const parsedHome = homeData.safeParse(h.home.data);
        if (!parsedHome.success) throw err.badRequest('INVALID_HOME', 'ข้อมูลบ้านไม่ถูกต้อง', zodDetails(parsedHome.error));
        const clash = await q.query('SELECT 1 FROM homes WHERE id = $1', [h.home.id]);
        if (clash.rowCount) throw err.conflict('ID_CONFLICT', 'ข้อมูลนี้ถูกย้ายเข้าบัญชีแล้ว หรือรหัสซ้ำ');
        await q.query('INSERT INTO homes(id, owner_id, data_enc, created_at, updated_at, updated_by) VALUES ($1,$2,$3,$4,$4,$2)', [
          h.home.id,
          auth.userId,
          encHome(ctx, h.home.id, parsedHome.data),
          now,
        ]);
        await q.query("INSERT INTO home_members(home_id, user_id, role, created_at) VALUES ($1,$2,'owner',$3)", [h.home.id, auth.userId, now]);
        homeIds.push(h.home.id);
        for (const r of h.records) {
          const parsed = ENTITY_SCHEMAS[r.entity as RecordEntity].safeParse(r.data);
          if (!parsed.success) {
            skipped.push({ id: r.id, entity: r.entity, reason: zodDetails(parsed.error).map((d) => d.message).join('; ') });
            continue;
          }
          const ins = await q.query(
            `INSERT INTO records(id, home_id, entity, data_enc, created_by, updated_by, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$5,$6,$6) ON CONFLICT (id) DO NOTHING`,
            [r.id, h.home.id, r.entity, encRecord(ctx, r.id, r.entity, parsed.data), auth.userId, now],
          );
          if (!ins.rowCount) {
            skipped.push({ id: r.id, entity: r.entity, reason: 'duplicate id' });
            continue;
          }
          counts[r.entity] = (counts[r.entity] ?? 0) + 1;
        }
      }
      const result = { migrationId: body.migrationId, homeIds, counts, skipped };
      await q.query('INSERT INTO guest_migrations(id, user_id, result, completed_at) VALUES ($1,$2,$3,$4)', [body.migrationId, auth.userId, JSON.stringify(result), now]);
    }).catch((e) => {
      if (isUniqueViolation(e)) throw err.conflict('ID_CONFLICT', 'ข้อมูลนี้ถูกย้ายเข้าบัญชีแล้ว หรือรหัสซ้ำ');
      throw e;
    });
    for (const id of homeIds) await refreshHomeAlerts(ctx, id).catch(() => undefined);
    return { migrationId: body.migrationId, homeIds, counts, skipped, replayed: false };
  });

  // ---- Support / problem reports ------------------------------------------
  app.post('/v1/support', { config: { rateLimit: { max: 5, timeWindow: '1 hour' } } }, async (req, reply) => {
    const body = parse(
      z.object({
        kind: z.enum(['contact', 'report']),
        message: z.string().trim().min(5, 'ข้อความสั้นเกินไป').max(4000),
        replyEmail: email.optional(),
        appVersion: z.string().max(40).optional(),
        platform: z.string().max(40).optional(),
      }),
      req.body,
    );
    let replyTo = body.replyEmail;
    const userId = req.auth?.userId ?? null;
    if (userId) {
      const u = await userById(ctx.db, userId);
      if (u) replyTo = decUser(ctx, u.id, 'email_enc', u.email_enc);
    }
    if (!replyTo) throw err.badRequest('VALIDATION_ERROR', 'กรุณาใส่อีเมลสำหรับตอบกลับ', [{ path: 'replyEmail', message: 'กรุณาใส่อีเมล' }]);
    const id = randomUUID();
    const message = `${body.message}\n\n— app ${body.appVersion ?? '?'} · ${body.platform ?? '?'}`;
    await ctx.db.query('INSERT INTO support_messages(id, user_id, kind, message_enc, reply_enc, created_at) VALUES ($1,$2,$3,$4,$5,$6)', [
      id,
      userId,
      body.kind,
      ctx.crypto.encrypt(message, aad('support_messages', 'message_enc', id)),
      ctx.crypto.encrypt(replyTo, aad('support_messages', 'reply_enc', id)),
      ctx.now(),
    ]);
    await ctx.mailer.send(supportMail(ctx.config.SUPPORT_EMAIL, body.kind, replyTo, userId, message));
    return reply.status(202).send({ status: 'received', replyTo });
  });
}
