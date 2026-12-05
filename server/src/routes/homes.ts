/**
 * Households: listing, members and roles, invitations.
 * Creating/editing/deleting a home and its records goes through /v1/sync so
 * it works offline; this module covers the online-only sharing features.
 *
 * Roles: owner (everything, incl. members and deleting the home),
 * editor (appliances, meter readings, bills, rooms), viewer (read only).
 */
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Queryable } from '../db/index.ts';
import { aad } from '../crypto/field-crypto.ts';
import { newToken, tokenHash } from '../crypto/secrets.ts';
import { err, parse } from '../http/errors.ts';
import { requireAuth } from '../http/auth.ts';
import { inviteMail } from '../mail/templates.ts';
import { decUser, userById, userByPhone, toProfile } from '../services/users.ts';
import { decHome, homeRecordDto, requireRole, type HomeRow } from '../services/homes.ts';
import { ROLE_TH, email, looksLikeEmail, normalizeThaiPhone, type Role } from '@nextwatt/shared';

const uuidParam = z.object({ id: z.uuid() });

async function homeName(ctx: AppContext, q: Queryable, homeId: string): Promise<string> {
  const r = await q.query<HomeRow>('SELECT id, data_enc FROM homes WHERE id = $1', [homeId]);
  return r.rows[0] ? (decHome(ctx, r.rows[0])?.name ?? '') : '';
}

interface InviteRow {
  id: string;
  home_id: string;
  kind: 'email' | 'phone' | 'link';
  role: 'editor' | 'viewer';
  target_enc: string | null;
  invited_by: string | null;
  expires_at: Date;
  accepted_at: Date | null;
  declined_at: Date | null;
  revoked_at: Date | null;
  created_at: Date;
}

const INVITE_COLS = 'id, home_id, kind, role, target_enc, invited_by, expires_at, accepted_at, declined_at, revoked_at, created_at';

async function inviteSummary(ctx: AppContext, inv: InviteRow) {
  const inviter = inv.invited_by ? await userById(ctx.db, inv.invited_by) : null;
  return {
    id: inv.id,
    homeId: inv.home_id,
    homeName: await homeName(ctx, ctx.db, inv.home_id),
    inviterName: inviter ? decUser(ctx, inviter.id, 'name_enc', inviter.name_enc) : 'สมาชิก NEXTWATT',
    role: inv.role,
    kind: inv.kind,
    expiresAt: new Date(inv.expires_at).toISOString(),
  };
}

function isOpen(inv: InviteRow, now: Date): boolean {
  return !inv.revoked_at && !inv.declined_at && !(inv.kind !== 'link' && inv.accepted_at) && new Date(inv.expires_at) > now;
}

export function registerHomeRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/v1/homes', async (req) => {
    const auth = requireAuth(req);
    const r = await ctx.db.query<HomeRow & { role: Role; members: number }>(
      `SELECT h.id, h.owner_id, h.data_enc, h.version, h.seq, h.updated_at, h.updated_by, h.deleted_at, m.role,
              (SELECT count(*)::int FROM home_members mm WHERE mm.home_id = h.id) AS members
         FROM homes h JOIN home_members m ON m.home_id = h.id
        WHERE m.user_id = $1 AND h.deleted_at IS NULL
        ORDER BY h.created_at`,
      [auth.userId],
    );
    return { homes: r.rows.map((h) => ({ role: h.role, memberCount: Number(h.members), record: homeRecordDto(ctx, h) })) };
  });

  app.get('/v1/homes/:id/members', async (req) => {
    const auth = requireAuth(req);
    const { id } = parse(uuidParam, req.params);
    const role = await requireRole(ctx.db, id, auth.userId, 'viewer');
    const m = await ctx.db.query<{ user_id: string; role: Role; name_enc: string; email_enc: string; created_at: Date }>(
      `SELECT m.user_id, m.role, u.name_enc, u.email_enc, m.created_at FROM home_members m JOIN users u ON u.id = m.user_id
        WHERE m.home_id = $1 ORDER BY (m.role = 'owner') DESC, m.created_at`,
      [id],
    );
    const members = m.rows.map((r) => ({
      userId: r.user_id,
      role: r.role,
      name: decUser(ctx, r.user_id, 'name_enc', r.name_enc),
      // Only the owner sees other members' email addresses.
      email: role === 'owner' || r.user_id === auth.userId ? decUser(ctx, r.user_id, 'email_enc', r.email_enc) : null,
      isYou: r.user_id === auth.userId,
    }));
    let invites: unknown[] = [];
    if (role === 'owner') {
      const inv = await ctx.db.query<InviteRow>(`SELECT ${INVITE_COLS} FROM invites WHERE home_id = $1 ORDER BY created_at DESC`, [id]);
      const now = ctx.now();
      invites = inv.rows
        .filter((i) => isOpen(i, now))
        .map((i) => ({
          id: i.id,
          kind: i.kind,
          role: i.role,
          target: i.target_enc ? ctx.crypto.decrypt(i.target_enc, aad('invites', 'target_enc', i.id)) : null,
          expiresAt: new Date(i.expires_at).toISOString(),
        }));
    }
    return { role, members, invites };
  });

  app.patch('/v1/homes/:id/members/:userId', async (req) => {
    const auth = requireAuth(req);
    const { id, userId } = parse(z.object({ id: z.uuid(), userId: z.uuid() }), req.params);
    const body = parse(z.object({ role: z.enum(['editor', 'viewer']) }), req.body);
    await requireRole(ctx.db, id, auth.userId, 'owner');
    const r = await ctx.db.query("UPDATE home_members SET role = $3 WHERE home_id = $1 AND user_id = $2 AND role <> 'owner'", [id, userId, body.role]);
    if (!r.rowCount) throw err.notFound('ไม่พบสมาชิกนี้');
    return { status: 'updated' };
  });

  // Removing a member keeps the data they entered in the home.
  app.delete('/v1/homes/:id/members/:userId', async (req, reply) => {
    const auth = requireAuth(req);
    const { id, userId } = parse(z.object({ id: z.uuid(), userId: z.uuid() }), req.params);
    await requireRole(ctx.db, id, auth.userId, 'owner');
    if (userId === auth.userId) throw err.badRequest('OWNER_CANNOT_LEAVE', 'เจ้าของบ้านออกจากบ้านไม่ได้ ลบบ้านแทนได้');
    const r = await ctx.db.query("DELETE FROM home_members WHERE home_id = $1 AND user_id = $2 AND role <> 'owner'", [id, userId]);
    if (!r.rowCount) throw err.notFound('ไม่พบสมาชิกนี้');
    return reply.status(204).send();
  });

  app.post('/v1/homes/:id/leave', async (req, reply) => {
    const auth = requireAuth(req);
    const { id } = parse(uuidParam, req.params);
    const role = await requireRole(ctx.db, id, auth.userId, 'viewer');
    if (role === 'owner') throw err.badRequest('OWNER_CANNOT_LEAVE', 'เจ้าของบ้านออกจากบ้านไม่ได้ ลบบ้านแทนได้');
    await ctx.db.query('DELETE FROM home_members WHERE home_id = $1 AND user_id = $2', [id, auth.userId]);
    return reply.status(204).send();
  });

  // ---- Invitations ----------------------------------------------------------

  app.post('/v1/homes/:id/invites', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } }, async (req, reply) => {
    const auth = requireAuth(req);
    const { id } = parse(uuidParam, req.params);
    const body = parse(
      z.object({ kind: z.enum(['contact', 'link']), target: z.string().trim().max(254).optional(), role: z.enum(['editor', 'viewer']) }),
      req.body,
    );
    await requireRole(ctx.db, id, auth.userId, 'owner');
    const now = ctx.now();
    const inviteId = randomUUID();
    const expiresAt = new Date(now.getTime() + ctx.config.INVITE_TTL_DAYS * 86_400_000);
    const inviter = (await userById(ctx.db, auth.userId))!;
    const inviterName = decUser(ctx, inviter.id, 'name_enc', inviter.name_enc);
    const name = await homeName(ctx, ctx.db, id);

    if (body.kind === 'link') {
      const token = newToken();
      await ctx.db.query(
        'INSERT INTO invites(id, home_id, kind, role, token_hash, invited_by, expires_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
        [inviteId, id, 'link', body.role, tokenHash(token), auth.userId, expiresAt, now],
      );
      return reply.status(201).send({ id: inviteId, kind: 'link', link: `${ctx.config.PUBLIC_BASE_URL}/invite#token=${token}`, expiresAt: expiresAt.toISOString() });
    }

    const target = body.target ?? '';
    const alreadyMember = async (userId: string) =>
      (await ctx.db.query('SELECT 1 FROM home_members WHERE home_id = $1 AND user_id = $2', [id, userId])).rowCount > 0;

    if (looksLikeEmail(target)) {
      const addr = parse(email, target);
      const existing = await ctx.db.query<{ id: string }>('SELECT id FROM users WHERE email_idx = $1', [ctx.crypto.blindIndex('email', addr)]);
      if (existing.rows[0] && (await alreadyMember(existing.rows[0].id))) throw err.conflict('ALREADY_MEMBER', 'คนนี้เป็นสมาชิกของบ้านนี้แล้ว');
      const token = newToken();
      await ctx.db.query(
        `INSERT INTO invites(id, home_id, kind, role, token_hash, target_idx, target_enc, invited_by, expires_at, created_at)
         VALUES ($1,$2,'email',$3,$4,$5,$6,$7,$8,$9)`,
        [inviteId, id, body.role, tokenHash(token), ctx.crypto.blindIndex('email', addr), ctx.crypto.encrypt(addr, aad('invites', 'target_enc', inviteId)), auth.userId, expiresAt, now],
      );
      await ctx.mailer.send(inviteMail(addr, inviterName, name, ROLE_TH[body.role], `${ctx.config.PUBLIC_BASE_URL}/invite#token=${token}`, ctx.config.INVITE_TTL_DAYS));
      return reply.status(201).send({ id: inviteId, kind: 'email', target: addr, expiresAt: expiresAt.toISOString() });
    }

    const tel = normalizeThaiPhone(target);
    if (!tel) throw err.badRequest('INVALID_TARGET', 'ใส่อีเมลหรือเบอร์โทรศัพท์ให้ถูกต้อง');
    // Phone invites only reach people who already have an account with that
    // number; the invite appears in their app (no SMS is ever sent).
    const invitee = await userByPhone(ctx, ctx.db, tel);
    if (!invitee) throw err.notFound('ไม่พบบัญชีที่ผูกเบอร์นี้ เชิญด้วยอีเมลหรือลิงก์แทนได้');
    if (await alreadyMember(invitee.id)) throw err.conflict('ALREADY_MEMBER', 'คนนี้เป็นสมาชิกของบ้านนี้แล้ว');
    await ctx.db.query(
      `INSERT INTO invites(id, home_id, kind, role, target_idx, target_enc, invited_by, expires_at, created_at)
       VALUES ($1,$2,'phone',$3,$4,$5,$6,$7,$8)`,
      [inviteId, id, body.role, ctx.crypto.blindIndex('phone', tel), ctx.crypto.encrypt(tel, aad('invites', 'target_enc', inviteId)), auth.userId, expiresAt, now],
    );
    return reply.status(201).send({ id: inviteId, kind: 'phone', target: tel, expiresAt: expiresAt.toISOString() });
  });

  app.delete('/v1/homes/:id/invites/:inviteId', async (req, reply) => {
    const auth = requireAuth(req);
    const { id, inviteId } = parse(z.object({ id: z.uuid(), inviteId: z.uuid() }), req.params);
    await requireRole(ctx.db, id, auth.userId, 'owner');
    await ctx.db.query('UPDATE invites SET revoked_at = $3 WHERE id = $1 AND home_id = $2 AND revoked_at IS NULL', [inviteId, id, ctx.now()]);
    return reply.status(204).send();
  });

  /** Invitations addressed to my email or phone, shown in the app. */
  app.get('/v1/invites', async (req) => {
    const auth = requireAuth(req);
    const me = (await userById(ctx.db, auth.userId))!;
    const idx = [me.email_idx, me.phone_idx].filter(Boolean);
    const r = await ctx.db.query<InviteRow>(
      `SELECT ${INVITE_COLS} FROM invites i WHERE target_idx = ANY($1::bytea[])
          AND NOT EXISTS (SELECT 1 FROM home_members m WHERE m.home_id = i.home_id AND m.user_id = $2)
        ORDER BY created_at DESC`,
      [idx, auth.userId],
    );
    const now = ctx.now();
    return { invites: await Promise.all(r.rows.filter((i) => isOpen(i, now)).map((i) => inviteSummary(ctx, i))) };
  });

  async function findByToken(token: string): Promise<InviteRow> {
    const r = await ctx.db.query<InviteRow>(`SELECT ${INVITE_COLS} FROM invites WHERE token_hash = $1`, [tokenHash(token)]);
    const inv = r.rows[0];
    if (!inv) throw err.notFound('ไม่พบคำเชิญนี้');
    if (!isOpen(inv, ctx.now())) throw err.gone('INVITE_EXPIRED', 'คำเชิญนี้หมดอายุหรือถูกยกเลิกแล้ว');
    return inv;
  }

  async function findById(inviteId: string, userId: string): Promise<InviteRow> {
    const me = (await userById(ctx.db, userId))!;
    const r = await ctx.db.query<InviteRow & { target_idx: Buffer }>(`SELECT ${INVITE_COLS}, target_idx FROM invites WHERE id = $1`, [inviteId]);
    const inv = r.rows[0];
    const mine = inv && [me.email_idx, me.phone_idx].some((x) => x && inv.target_idx && Buffer.compare(Buffer.from(x), Buffer.from(inv.target_idx)) === 0);
    if (!inv || !mine) throw err.notFound('ไม่พบคำเชิญนี้');
    if (!isOpen(inv, ctx.now())) throw err.gone('INVITE_EXPIRED', 'คำเชิญนี้หมดอายุหรือถูกยกเลิกแล้ว');
    return inv;
  }

  const tokenBody = z.object({ token: z.string().min(20).max(100) });

  app.post('/v1/invites/preview', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    requireAuth(req);
    const { token } = parse(tokenBody, req.body);
    return { invite: await inviteSummary(ctx, await findByToken(token)) };
  });

  async function accept(inv: InviteRow, userId: string) {
    const me = (await userById(ctx.db, userId))!;
    if (inv.kind === 'email') {
      const r = await ctx.db.query<{ target_idx: Buffer }>('SELECT target_idx FROM invites WHERE id = $1', [inv.id]);
      if (Buffer.compare(Buffer.from(r.rows[0].target_idx), Buffer.from(me.email_idx)) !== 0) {
        throw err.forbidden('คำเชิญนี้ส่งถึงอีเมลอื่น เข้าสู่ระบบด้วยบัญชีของอีเมลนั้นก่อน');
      }
    }
    await ctx.db.tx(async (q) => {
      const existing = await q.query('SELECT 1 FROM home_members WHERE home_id = $1 AND user_id = $2', [inv.home_id, userId]);
      if (!existing.rowCount) {
        await q.query('INSERT INTO home_members(home_id, user_id, role, created_at) VALUES ($1,$2,$3,$4)', [inv.home_id, userId, inv.role, ctx.now()]);
      }
      if (inv.kind !== 'link') await q.query('UPDATE invites SET accepted_at = $2, accepted_by = $3 WHERE id = $1', [inv.id, ctx.now(), userId]);
    });
    return { homeId: inv.home_id, role: inv.role, user: toProfile(ctx, me).id };
  }

  app.post('/v1/invites/accept', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const auth = requireAuth(req);
    const body = parse(z.union([tokenBody, z.object({ inviteId: z.uuid() })]), req.body);
    const inv = 'token' in body ? await findByToken(body.token) : await findById(body.inviteId, auth.userId);
    const r = await accept(inv, auth.userId);
    return { homeId: r.homeId, role: r.role };
  });

  app.post('/v1/invites/:id/decline', async (req, reply) => {
    const auth = requireAuth(req);
    const { id } = parse(uuidParam, req.params);
    const inv = await findById(id, auth.userId);
    await ctx.db.query('UPDATE invites SET declined_at = $2 WHERE id = $1', [inv.id, ctx.now()]);
    return reply.status(204).send();
  });
}
