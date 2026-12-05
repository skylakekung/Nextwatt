/**
 * Email + password authentication.
 *
 * - Sign-up sends a 6-digit OTP by email; the account cannot sign in until
 *   the code is confirmed.
 * - Login accepts an email or a Thai phone number (phones are not verified —
 *   there is no SMS — so a number only works together with the password).
 * - Password reset links are single-use, expire, and revoke every session.
 * - Responses never reveal whether an email has an account.
 */
import { createHmac, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { isUniqueViolation } from '../db/index.ts';
import { aad } from '../crypto/field-crypto.ts';
import {
  burnPasswordCheck,
  hashPassword,
  newOtp,
  newToken,
  otpHash,
  safeEqual,
  tokenHash,
  verifyPassword,
} from '../crypto/secrets.ts';
import { ApiError, err, parse } from '../http/errors.ts';
import { bearer, requireAuth } from '../http/auth.ts';
import {
  accountExistsMail,
  passwordChangedNotice,
  resetPasswordMail,
  verifyEmailMail,
  changeEmailMail,
} from '../mail/templates.ts';
import {
  createSession,
  decUser,
  encUser,
  revokeAllSessions,
  toProfile,
  userByEmail,
  userById,
  userByPhone,
  type UserRow,
} from '../services/users.ts';
import { DEFAULT_PREFS, TERMS_VERSION, email, looksLikeEmail, normalizeThaiPhone, password, phone } from '@nextwatt/shared';

const MAX_OTP_ATTEMPTS = 5;

export function otpPepper(ctx: AppContext): Buffer {
  return createHmac('sha256', ctx.config.blindIndexKey).update('otp-pepper').digest();
}

/**
 * Create and email a one-time code. Enforces the resend cooldown and voids
 * earlier unused codes for the same purpose.
 */
export async function issueEmailCode(
  ctx: AppContext,
  user: UserRow,
  purpose: 'verify_email' | 'change_email',
  target: string,
): Promise<{ resendAfterSeconds: number }> {
  const now = ctx.now();
  const last = await ctx.db.query<{ created_at: Date }>(
    'SELECT created_at FROM email_codes WHERE user_id = $1 AND purpose = $2 ORDER BY created_at DESC LIMIT 1',
    [user.id, purpose],
  );
  const cooldown = ctx.config.OTP_RESEND_SECONDS * 1000;
  if (last.rows[0] && now.getTime() - new Date(last.rows[0].created_at).getTime() < cooldown) {
    const wait = Math.ceil((cooldown - (now.getTime() - new Date(last.rows[0].created_at).getTime())) / 1000);
    throw err.tooMany('OTP_COOLDOWN', `ขอรหัสใหม่ได้ใน ${wait} วินาที`, { retryAfterSeconds: wait });
  }
  const code = newOtp();
  const id = randomUUID();
  await ctx.db.query('UPDATE email_codes SET consumed_at = $3 WHERE user_id = $1 AND purpose = $2 AND consumed_at IS NULL', [user.id, purpose, now]);
  await ctx.db.query(
    `INSERT INTO email_codes(id, user_id, purpose, code_hash, target_idx, target_enc, expires_at, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      id,
      user.id,
      purpose,
      otpHash(code, id, otpPepper(ctx)),
      ctx.crypto.blindIndex('email', target),
      ctx.crypto.encrypt(target, aad('email_codes', 'target_enc', id)),
      new Date(now.getTime() + ctx.config.OTP_TTL_MINUTES * 60_000),
      now,
    ],
  );
  const name = decUser(ctx, user.id, 'name_enc', user.name_enc);
  const mail = purpose === 'verify_email'
    ? verifyEmailMail(target, name, code, ctx.config.OTP_TTL_MINUTES)
    : changeEmailMail(target, name, code, ctx.config.OTP_TTL_MINUTES);
  try {
    await ctx.mailer.send(mail);
  } catch (e) {
    // Let the user retry immediately rather than wait out the cooldown.
    await ctx.db.query('DELETE FROM email_codes WHERE id = $1', [id]);
    throw e;
  }
  return { resendAfterSeconds: ctx.config.OTP_RESEND_SECONDS };
}

/**
 * Check a code. Runs outside any transaction so a failed attempt is counted
 * even though the request fails; success is claimed with a guarded UPDATE so
 * a code can be used only once even under concurrent requests.
 */
export async function consumeEmailCode(
  ctx: AppContext,
  userId: string,
  purpose: 'verify_email' | 'change_email',
  code: string,
): Promise<{ targetEnc: string; codeId: string }> {
  const now = ctx.now();
  const r = await ctx.db.query<{ id: string; code_hash: Buffer; attempts: number; expires_at: Date; target_enc: string }>(
    `SELECT id, code_hash, attempts, expires_at, target_enc FROM email_codes
      WHERE user_id = $1 AND purpose = $2 AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1`,
    [userId, purpose],
  );
  const row = r.rows[0];
  if (!row) throw err.badRequest('INVALID_CODE', 'รหัสไม่ถูกต้อง หรือหมดอายุ กรุณาขอรหัสใหม่');
  if (new Date(row.expires_at) <= now) throw err.badRequest('CODE_EXPIRED', 'รหัสหมดอายุแล้ว กรุณาขอรหัสใหม่');
  if (row.attempts >= MAX_OTP_ATTEMPTS) throw err.badRequest('TOO_MANY_ATTEMPTS', 'ใส่รหัสผิดหลายครั้ง กรุณาขอรหัสใหม่');
  const ok = /^\d{6}$/.test(code) && safeEqual(Buffer.from(row.code_hash), otpHash(code, row.id, otpPepper(ctx)));
  if (!ok) {
    await ctx.db.query('UPDATE email_codes SET attempts = attempts + 1 WHERE id = $1', [row.id]);
    const left = MAX_OTP_ATTEMPTS - row.attempts - 1;
    throw err.badRequest('INVALID_CODE', left > 0 ? `รหัสไม่ถูกต้อง ลองได้อีก ${left} ครั้ง` : 'ใส่รหัสผิดหลายครั้ง กรุณาขอรหัสใหม่', { attemptsLeft: left });
  }
  const claimed = await ctx.db.query('UPDATE email_codes SET consumed_at = $2 WHERE id = $1 AND consumed_at IS NULL', [row.id, now]);
  if (!claimed.rowCount) throw err.badRequest('INVALID_CODE', 'รหัสนี้ถูกใช้ไปแล้ว');
  return { targetEnc: row.target_enc, codeId: row.id };
}

const registerBody = z.object({
  name: z.string().trim().min(1, 'กรุณากรอกชื่อ').max(60),
  email,
  phone: phone.nullish(),
  password,
  acceptTerms: z.literal(true, 'ต้องยอมรับข้อกำหนดการใช้งาน'),
  termsVersion: z.string().max(20).optional(),
});

const loginBody = z.object({
  identifier: z.string().trim().min(3).max(254),
  password: z.string().min(1).max(128),
  device: z.string().max(200).optional(),
});

export function registerAuthRoutes(app: FastifyInstance, ctx: AppContext): void {
  const strict = { rateLimit: { max: 10, timeWindow: '1 minute' } };

  app.post('/v1/auth/register', { config: strict }, async (req, reply) => {
    const body = parse(registerBody, req.body);
    const now = ctx.now();
    const existing = await userByEmail(ctx, ctx.db, body.email);
    if (body.phone) {
      const owner = await userByPhone(ctx, ctx.db, body.phone);
      if (owner && owner.id !== existing?.id) throw err.conflict('PHONE_IN_USE', 'เบอร์นี้ถูกใช้กับบัญชีอื่นแล้ว');
    }
    if (existing?.email_verified_at) {
      await ctx.mailer.send(accountExistsMail(body.email));
      return reply.status(202).send({ status: 'verification_sent', email: body.email, resendAfterSeconds: ctx.config.OTP_RESEND_SECONDS });
    }
    const passwordHash = await hashPassword(body.password);
    let user: UserRow;
    try {
      if (existing) {
        // Unverified sign-up retried: replace the pending details.
        await ctx.db.query(
          `UPDATE users SET name_enc=$2, phone_idx=$3, phone_enc=$4, password_hash=$5, terms_version=$6, terms_accepted_at=$7, updated_at=$7 WHERE id=$1`,
          [
            existing.id,
            encUser(ctx, existing.id, 'name_enc', body.name),
            body.phone ? ctx.crypto.blindIndex('phone', body.phone) : null,
            body.phone ? encUser(ctx, existing.id, 'phone_enc', body.phone) : null,
            passwordHash,
            TERMS_VERSION,
            now,
          ],
        );
        user = (await userById(ctx.db, existing.id))!;
      } else {
        const id = randomUUID();
        await ctx.db.query(
          `INSERT INTO users(id, email_idx, email_enc, phone_idx, phone_enc, name_enc, prefs_enc, password_hash, terms_version, terms_accepted_at, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$10)`,
          [
            id,
            ctx.crypto.blindIndex('email', body.email),
            encUser(ctx, id, 'email_enc', body.email),
            body.phone ? ctx.crypto.blindIndex('phone', body.phone) : null,
            body.phone ? encUser(ctx, id, 'phone_enc', body.phone) : null,
            encUser(ctx, id, 'name_enc', body.name),
            encUser(ctx, id, 'prefs_enc', JSON.stringify(DEFAULT_PREFS)),
            passwordHash,
            TERMS_VERSION,
            now,
          ],
        );
        user = (await userById(ctx.db, id))!;
      }
    } catch (e) {
      if (isUniqueViolation(e)) throw err.conflict('PHONE_IN_USE', 'เบอร์นี้ถูกใช้กับบัญชีอื่นแล้ว');
      throw e;
    }
    let resend = ctx.config.OTP_RESEND_SECONDS;
    try {
      resend = (await issueEmailCode(ctx, user, 'verify_email', body.email)).resendAfterSeconds;
    } catch (e) {
      // A code sent moments ago is still valid; do not fail the retried sign-up.
      if (!(e instanceof Error && 'code' in e && (e as { code: string }).code === 'OTP_COOLDOWN')) throw e;
    }
    return reply.status(202).send({ status: 'verification_sent', email: body.email, resendAfterSeconds: resend });
  });

  app.post('/v1/auth/verify-email', { config: strict }, async (req) => {
    const body = parse(z.object({ email, code: z.string().trim().max(10), device: z.string().max(200).optional() }), req.body);
    const user = await userByEmail(ctx, ctx.db, body.email);
    if (!user || user.email_verified_at) throw err.badRequest('INVALID_CODE', 'รหัสไม่ถูกต้อง หรือหมดอายุ กรุณาขอรหัสใหม่');
    await consumeEmailCode(ctx, user.id, 'verify_email', body.code);
    const session = await ctx.db.tx(async (q) => {
      await q.query('UPDATE users SET email_verified_at = $2, updated_at = $2 WHERE id = $1', [user.id, ctx.now()]);
      return createSession(ctx, q, user.id, body.device ?? null);
    });
    const fresh = (await userById(ctx.db, user.id))!;
    return { token: session.token, expiresAt: session.expiresAt.toISOString(), user: toProfile(ctx, fresh) };
  });

  app.post('/v1/auth/resend-code', { config: strict }, async (req, reply) => {
    const body = parse(z.object({ email }), req.body);
    const user = await userByEmail(ctx, ctx.db, body.email);
    let resendAfterSeconds = ctx.config.OTP_RESEND_SECONDS;
    if (user && !user.email_verified_at) {
      resendAfterSeconds = (await issueEmailCode(ctx, user, 'verify_email', body.email)).resendAfterSeconds;
    }
    return reply.status(202).send({ status: 'sent_if_pending', resendAfterSeconds });
  });

  app.post(
    '/v1/auth/login',
    {
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '5 minutes',
          keyGenerator: (req: { ip: string; body?: unknown }) =>
            `${req.ip}:${String((req.body as { identifier?: string } | undefined)?.identifier ?? '').toLowerCase()}`,
        },
      },
    },
    async (req, reply) => {
      const body = parse(loginBody, req.body);
      let user: UserRow | null = null;
      if (looksLikeEmail(body.identifier)) {
        const e = email.safeParse(body.identifier);
        if (e.success) user = await userByEmail(ctx, ctx.db, e.data);
      } else {
        const p = normalizeThaiPhone(body.identifier);
        if (p) user = await userByPhone(ctx, ctx.db, p);
      }
      if (!user) {
        await burnPasswordCheck(body.password);
        throw new ApiError(401, 'INVALID_CREDENTIALS', 'อีเมล เบอร์โทร หรือรหัสผ่านไม่ถูกต้อง');
      }
      if (!(await verifyPassword(user.password_hash, body.password))) {
        throw new ApiError(401, 'INVALID_CREDENTIALS', 'อีเมล เบอร์โทร หรือรหัสผ่านไม่ถูกต้อง');
      }
      const userEmail = decUser(ctx, user.id, 'email_enc', user.email_enc);
      if (!user.email_verified_at) {
        try {
          await issueEmailCode(ctx, user, 'verify_email', userEmail);
        } catch (e) {
          if (!(e instanceof Error && (e as { code?: string }).code === 'OTP_COOLDOWN')) throw e;
        }
        return reply.status(403).send({
          error: { code: 'EMAIL_NOT_VERIFIED', message: 'กรุณายืนยันอีเมลก่อน เราส่งรหัสไปที่อีเมลของคุณแล้ว', details: { email: userEmail } },
        });
      }
      const s = await createSession(ctx, ctx.db, user.id, body.device ?? null);
      return { token: s.token, expiresAt: s.expiresAt.toISOString(), user: toProfile(ctx, user) };
    },
  );

  app.post('/v1/auth/logout', async (req, reply) => {
    const token = bearer(req);
    if (token) await ctx.db.query('UPDATE sessions SET revoked_at = $2 WHERE token_hash = $1 AND revoked_at IS NULL', [tokenHash(token), ctx.now()]);
    return reply.status(204).send();
  });

  app.post('/v1/auth/forgot-password', { config: { rateLimit: { max: 5, timeWindow: '15 minutes' } } }, async (req, reply) => {
    const body = parse(z.object({ identifier: z.string().trim().min(3).max(254) }), req.body);
    let user: UserRow | null = null;
    if (looksLikeEmail(body.identifier)) {
      const e = email.safeParse(body.identifier);
      if (e.success) user = await userByEmail(ctx, ctx.db, e.data);
    } else {
      const p = normalizeThaiPhone(body.identifier);
      if (p) user = await userByPhone(ctx, ctx.db, p);
    }
    if (user) {
      const token = newToken();
      const now = ctx.now();
      await ctx.db.query('UPDATE password_resets SET used_at = $2 WHERE user_id = $1 AND used_at IS NULL', [user.id, now]);
      await ctx.db.query('INSERT INTO password_resets(id, user_id, token_hash, expires_at, created_at) VALUES ($1,$2,$3,$4,$5)', [
        randomUUID(),
        user.id,
        tokenHash(token),
        new Date(now.getTime() + ctx.config.RESET_TTL_MINUTES * 60_000),
        now,
      ]);
      // Token goes in the URL fragment: browsers never send it to the server,
      // so it cannot end up in access logs or proxies.
      const link = `${ctx.config.PUBLIC_BASE_URL}/reset-password#token=${token}`;
      await ctx.mailer.send(
        resetPasswordMail(decUser(ctx, user.id, 'email_enc', user.email_enc), decUser(ctx, user.id, 'name_enc', user.name_enc), link, ctx.config.RESET_TTL_MINUTES),
      );
    }
    return reply.status(202).send({ status: 'sent_if_exists', expiresInMinutes: ctx.config.RESET_TTL_MINUTES });
  });

  app.post('/v1/auth/reset-password', { config: strict }, async (req) => {
    const body = parse(z.object({ token: z.string().min(20).max(100), password }), req.body);
    const now = ctx.now();
    const userId = await ctx.db.tx(async (q) => {
      const r = await q.query<{ id: string; user_id: string; expires_at: Date; used_at: Date | null }>(
        'SELECT id, user_id, expires_at, used_at FROM password_resets WHERE token_hash = $1 FOR UPDATE',
        [tokenHash(body.token)],
      );
      const row = r.rows[0];
      if (!row || row.used_at) throw err.badRequest('INVALID_RESET_TOKEN', 'ลิงก์นี้ใช้ไปแล้วหรือไม่ถูกต้อง กรุณาขอลิงก์ใหม่');
      if (new Date(row.expires_at) <= now) throw err.badRequest('RESET_TOKEN_EXPIRED', 'ลิงก์หมดอายุแล้ว กรุณาขอลิงก์ใหม่');
      await q.query('UPDATE password_resets SET used_at = $2 WHERE user_id = $1 AND used_at IS NULL', [row.user_id, now]);
      // Opening the reset link proves control of the mailbox, so a still
      // unverified account becomes verified.
      await q.query(
        'UPDATE users SET password_hash = $2, password_changed_at = $3, updated_at = $3, email_verified_at = COALESCE(email_verified_at, $3) WHERE id = $1',
        [row.user_id, await hashPassword(body.password), now],
      );
      await revokeAllSessions(q, row.user_id, now);
      return row.user_id;
    });
    const user = (await userById(ctx.db, userId))!;
    await ctx.mailer
      .send(passwordChangedNotice(decUser(ctx, user.id, 'email_enc', user.email_enc), decUser(ctx, user.id, 'name_enc', user.name_enc)))
      .catch((e) => req.log.warn({ err: e }, 'password-changed notice failed'));
    return { status: 'password_reset' };
  });

  // Change password while signed in; keeps this session, revokes the others.
  app.post('/v1/me/password', { config: strict }, async (req) => {
    const auth = requireAuth(req);
    const body = parse(z.object({ currentPassword: z.string().min(1).max(128), newPassword: password }), req.body);
    const user = (await userById(ctx.db, auth.userId))!;
    if (!(await verifyPassword(user.password_hash, body.currentPassword))) {
      throw err.badRequest('WRONG_PASSWORD', 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
    }
    const now = ctx.now();
    await ctx.db.tx(async (q) => {
      await q.query('UPDATE users SET password_hash = $2, password_changed_at = $3, updated_at = $3 WHERE id = $1', [user.id, await hashPassword(body.newPassword), now]);
      await revokeAllSessions(q, user.id, now, auth.sessionId);
    });
    await ctx.mailer
      .send(passwordChangedNotice(decUser(ctx, user.id, 'email_enc', user.email_enc), decUser(ctx, user.id, 'name_enc', user.name_enc)))
      .catch((e) => req.log.warn({ err: e }, 'password-changed notice failed'));
    return { status: 'password_changed' };
  });
}
