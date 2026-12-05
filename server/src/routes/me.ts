/**
 * Account profile management: name, photo, phone, email change (OTP to the new
 * address), notification and consent preferences, data export, deletion.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { isUniqueViolation } from '../db/index.ts';
import { aad } from '../crypto/field-crypto.ts';
import { verifyPassword } from '../crypto/secrets.ts';
import { err, parse } from '../http/errors.ts';
import { requireAuth } from '../http/auth.ts';
import { accountDeletedMail, dataExportMail, emailChangedNotice } from '../mail/templates.ts';
import { decUser, encUser, toProfile, userByEmail, userById, userByPhone } from '../services/users.ts';
import { decHome, recordDto, type HomeRow, type RecordRow } from '../services/homes.ts';
import { consumeEmailCode, issueEmailCode } from './auth.ts';
import { email, phone, userPrefs } from '@nextwatt/shared';

// ~150 KB of base64 → a 256×256 JPEG fits easily. The app resizes before upload.
const avatar = z
  .string()
  .max(200_000)
  .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, 'รูปไม่ถูกต้อง');

export function registerMeRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/v1/me', async (req) => {
    const auth = requireAuth(req);
    const user = await userById(ctx.db, auth.userId);
    if (!user) throw err.unauthorized();
    const pending = await ctx.db.query<{ target_enc: string; id: string }>(
      "SELECT id, target_enc FROM email_codes WHERE user_id = $1 AND purpose = 'change_email' AND consumed_at IS NULL AND expires_at > $2 ORDER BY created_at DESC LIMIT 1",
      [auth.userId, ctx.now()],
    );
    const p = pending.rows[0];
    return {
      user: toProfile(ctx, user),
      pendingEmail: p ? ctx.crypto.decrypt(p.target_enc, aad('email_codes', 'target_enc', p.id)) : null,
    };
  });

  app.patch('/v1/me', async (req) => {
    const auth = requireAuth(req);
    const body = parse(
      z.object({
        name: z.string().trim().min(1).max(60).optional(),
        avatar: avatar.nullable().optional(),
        prefs: userPrefs.partial().optional(),
      }),
      req.body,
    );
    const user = (await userById(ctx.db, auth.userId))!;
    const profile = toProfile(ctx, user);
    const now = ctx.now();
    if (body.name !== undefined) {
      await ctx.db.query('UPDATE users SET name_enc = $2, updated_at = $3 WHERE id = $1', [user.id, encUser(ctx, user.id, 'name_enc', body.name), now]);
    }
    if (body.avatar !== undefined) {
      await ctx.db.query('UPDATE users SET avatar_enc = $2, updated_at = $3 WHERE id = $1', [
        user.id,
        body.avatar ? encUser(ctx, user.id, 'avatar_enc', body.avatar) : null,
        now,
      ]);
    }
    if (body.prefs) {
      const prefs = { ...profile.prefs, ...body.prefs };
      await ctx.db.query('UPDATE users SET prefs_enc = $2, updated_at = $3 WHERE id = $1', [user.id, encUser(ctx, user.id, 'prefs_enc', JSON.stringify(prefs)), now]);
    }
    return { user: toProfile(ctx, (await userById(ctx.db, user.id))!) };
  });

  // Phone changes need the current password (the number itself is never verified).
  app.put('/v1/me/phone', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const auth = requireAuth(req);
    const body = parse(z.object({ phone: phone.nullable(), currentPassword: z.string().min(1).max(128) }), req.body);
    const user = (await userById(ctx.db, auth.userId))!;
    if (!(await verifyPassword(user.password_hash, body.currentPassword))) throw err.badRequest('WRONG_PASSWORD', 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
    if (body.phone) {
      const other = await userByPhone(ctx, ctx.db, body.phone);
      if (other && other.id !== user.id) throw err.conflict('PHONE_IN_USE', 'เบอร์นี้ถูกใช้กับบัญชีอื่นแล้ว');
    }
    try {
      await ctx.db.query('UPDATE users SET phone_idx = $2, phone_enc = $3, updated_at = $4 WHERE id = $1', [
        user.id,
        body.phone ? ctx.crypto.blindIndex('phone', body.phone) : null,
        body.phone ? encUser(ctx, user.id, 'phone_enc', body.phone) : null,
        ctx.now(),
      ]);
    } catch (e) {
      if (isUniqueViolation(e)) throw err.conflict('PHONE_IN_USE', 'เบอร์นี้ถูกใช้กับบัญชีอื่นแล้ว');
      throw e;
    }
    return { user: toProfile(ctx, (await userById(ctx.db, user.id))!) };
  });

  // Step 1 of an email change: send a code to the new address. The old email
  // keeps working until the code is confirmed.
  app.post('/v1/me/email', { config: { rateLimit: { max: 5, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const auth = requireAuth(req);
    const body = parse(z.object({ newEmail: email }), req.body);
    const user = (await userById(ctx.db, auth.userId))!;
    if (decUser(ctx, user.id, 'email_enc', user.email_enc) === body.newEmail) throw err.badRequest('SAME_EMAIL', 'นี่คืออีเมลปัจจุบันของคุณ');
    if (await userByEmail(ctx, ctx.db, body.newEmail)) throw err.conflict('EMAIL_IN_USE', 'อีเมลนี้ถูกใช้กับบัญชีอื่นแล้ว');
    const r = await issueEmailCode(ctx, user, 'change_email', body.newEmail);
    return reply.status(202).send({ status: 'verification_sent', email: body.newEmail, resendAfterSeconds: r.resendAfterSeconds });
  });

  app.post('/v1/me/email/confirm', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const auth = requireAuth(req);
    const body = parse(z.object({ code: z.string().trim().max(10) }), req.body);
    const user = (await userById(ctx.db, auth.userId))!;
    const oldEmail = decUser(ctx, user.id, 'email_enc', user.email_enc);
    const { targetEnc, codeId } = await consumeEmailCode(ctx, user.id, 'change_email', body.code);
    const newEmail = await (async () => {
      const target = ctx.crypto.decrypt(targetEnc, aad('email_codes', 'target_enc', codeId));
      try {
        await ctx.db.query('UPDATE users SET email_idx = $2, email_enc = $3, updated_at = $4 WHERE id = $1', [
          user.id,
          ctx.crypto.blindIndex('email', target),
          encUser(ctx, user.id, 'email_enc', target),
          ctx.now(),
        ]);
      } catch (e) {
        if (isUniqueViolation(e)) throw err.conflict('EMAIL_IN_USE', 'อีเมลนี้ถูกใช้กับบัญชีอื่นแล้ว');
        throw e;
      }
      return target;
    })();
    await ctx.mailer
      .send(emailChangedNotice(oldEmail, decUser(ctx, user.id, 'name_enc', user.name_enc), newEmail))
      .catch((e) => req.log.warn({ err: e }, 'email-changed notice failed'));
    return { user: toProfile(ctx, (await userById(ctx.db, user.id))!) };
  });

  app.post('/v1/me/export', { config: { rateLimit: { max: 3, timeWindow: '1 hour' } } }, async (req, reply) => {
    const auth = requireAuth(req);
    const user = (await userById(ctx.db, auth.userId))!;
    const profile = toProfile(ctx, user);
    const homes = await ctx.db.query<HomeRow & { role: string }>(
      `SELECT h.id, h.owner_id, h.data_enc, h.version, h.seq, h.updated_at, h.updated_by, h.deleted_at, m.role
         FROM homes h JOIN home_members m ON m.home_id = h.id WHERE m.user_id = $1 AND h.deleted_at IS NULL`,
      [user.id],
    );
    const out = [];
    for (const h of homes.rows) {
      const recs = await ctx.db.query<RecordRow>(
        'SELECT id, home_id, entity, version, seq, data_enc, updated_at, updated_by, deleted_at FROM records WHERE home_id = $1 AND deleted_at IS NULL ORDER BY entity, seq',
        [h.id],
      );
      out.push({ id: h.id, role: h.role, home: decHome(ctx, h), records: recs.rows.map((r) => recordDto(ctx, r)) });
    }
    const exportDoc = {
      exportedAt: ctx.now().toISOString(),
      profile: { ...profile, avatar: profile.avatar ? '(image omitted)' : null },
      homes: out,
    };
    await ctx.mailer.send(dataExportMail(profile.email, profile.name, JSON.stringify(exportDoc, null, 2)));
    return reply.status(202).send({ status: 'sent', email: profile.email });
  });

  // In-app account deletion (required by Apple and Google). Deletes the user,
  // every home they own (with all its records) and their memberships elsewhere.
  // Records they created in other people's homes stay with those homes.
  app.delete('/v1/me', { config: { rateLimit: { max: 5, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const auth = requireAuth(req);
    const body = parse(z.object({ password: z.string().min(1).max(128), confirm: z.literal(true) }), req.body);
    const user = (await userById(ctx.db, auth.userId))!;
    if (!(await verifyPassword(user.password_hash, body.password))) throw err.badRequest('WRONG_PASSWORD', 'รหัสผ่านไม่ถูกต้อง');
    const profile = toProfile(ctx, user);
    await ctx.db.tx(async (q) => {
      await q.query('DELETE FROM homes WHERE owner_id = $1', [user.id]);
      await q.query('DELETE FROM users WHERE id = $1', [user.id]);
    });
    await ctx.mailer.send(accountDeletedMail(profile.email, profile.name)).catch((e) => req.log.warn({ err: e }, 'deletion mail failed'));
    return reply.status(204).send();
  });
}
