/**
 * User records: encryption/decryption of profile fields and session handling.
 */
import { randomUUID } from 'node:crypto';
import type { AppContext } from '../context.ts';
import type { Queryable } from '../db/index.ts';
import { aad } from '../crypto/field-crypto.ts';
import { newToken, tokenHash } from '../crypto/secrets.ts';
import { DEFAULT_PREFS, type UserPrefs } from '@nextwatt/shared';

export interface UserRow {
  id: string;
  email_idx: Buffer;
  email_enc: string;
  phone_idx: Buffer | null;
  phone_enc: string | null;
  name_enc: string;
  avatar_enc: string | null;
  prefs_enc: string;
  password_hash: string;
  email_verified_at: Date | null;
  terms_version: string;
  password_changed_at: Date;
  created_at: Date;
}

export interface Profile {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  avatar: string | null;
  prefs: UserPrefs;
  emailVerified: boolean;
  termsVersion: string;
  createdAt: string;
}

export const USER_COLUMNS =
  'id, email_idx, email_enc, phone_idx, phone_enc, name_enc, avatar_enc, prefs_enc, password_hash, email_verified_at, terms_version, password_changed_at, created_at';

export function encUser(ctx: AppContext, id: string, column: string, value: string): string {
  return ctx.crypto.encrypt(value, aad('users', column, id));
}

export function decUser(ctx: AppContext, id: string, column: string, value: string): string {
  return ctx.crypto.decrypt(value, aad('users', column, id));
}

export function toProfile(ctx: AppContext, u: UserRow): Profile {
  return {
    id: u.id,
    email: decUser(ctx, u.id, 'email_enc', u.email_enc),
    name: decUser(ctx, u.id, 'name_enc', u.name_enc),
    phone: u.phone_enc ? decUser(ctx, u.id, 'phone_enc', u.phone_enc) : null,
    avatar: u.avatar_enc ? decUser(ctx, u.id, 'avatar_enc', u.avatar_enc) : null,
    prefs: { ...DEFAULT_PREFS, ...JSON.parse(decUser(ctx, u.id, 'prefs_enc', u.prefs_enc)) },
    emailVerified: u.email_verified_at !== null,
    termsVersion: u.terms_version,
    createdAt: u.created_at.toISOString(),
  };
}

export async function userById(q: Queryable, id: string): Promise<UserRow | null> {
  const r = await q.query<UserRow>(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [id]);
  return r.rows[0] ?? null;
}

export async function userByEmail(ctx: AppContext, q: Queryable, email: string): Promise<UserRow | null> {
  const r = await q.query<UserRow>(`SELECT ${USER_COLUMNS} FROM users WHERE email_idx = $1`, [ctx.crypto.blindIndex('email', email)]);
  return r.rows[0] ?? null;
}

export async function userByPhone(ctx: AppContext, q: Queryable, phone: string): Promise<UserRow | null> {
  const r = await q.query<UserRow>(`SELECT ${USER_COLUMNS} FROM users WHERE phone_idx = $1`, [ctx.crypto.blindIndex('phone', phone)]);
  return r.rows[0] ?? null;
}

export async function createSession(ctx: AppContext, q: Queryable, userId: string, device: string | null): Promise<{ token: string; expiresAt: Date }> {
  const token = newToken();
  const id = randomUUID();
  const expiresAt = new Date(ctx.now().getTime() + ctx.config.SESSION_TTL_DAYS * 86_400_000);
  await q.query(
    'INSERT INTO sessions(id, user_id, token_hash, created_at, last_used_at, expires_at, device_enc) VALUES ($1,$2,$3,$4,$4,$5,$6)',
    [id, userId, tokenHash(token), ctx.now(), expiresAt, device ? ctx.crypto.encrypt(device.slice(0, 200), aad('sessions', 'device_enc', id)) : null],
  );
  return { token, expiresAt };
}

export interface AuthInfo {
  userId: string;
  sessionId: string;
}

/**
 * Resolve a bearer token. Sessions slide: each use (at most hourly) pushes the
 * expiry out to SESSION_TTL_DAYS from now. Revoked/expired sessions fail.
 */
export async function authenticate(ctx: AppContext, token: string): Promise<AuthInfo | null> {
  if (!token || token.length > 100) return null;
  const now = ctx.now();
  const r = await ctx.db.query<{ id: string; user_id: string; last_used_at: Date; verified: Date | null }>(
    `SELECT s.id, s.user_id, s.last_used_at, u.email_verified_at AS verified
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > $2`,
    [tokenHash(token), now],
  );
  const s = r.rows[0];
  if (!s || !s.verified) return null;
  if (now.getTime() - new Date(s.last_used_at).getTime() > 3_600_000) {
    await ctx.db.query('UPDATE sessions SET last_used_at = $2, expires_at = $3 WHERE id = $1', [
      s.id,
      now,
      new Date(now.getTime() + ctx.config.SESSION_TTL_DAYS * 86_400_000),
    ]);
  }
  return { userId: s.user_id, sessionId: s.id };
}

export async function revokeAllSessions(q: Queryable, userId: string, now: Date, exceptSessionId?: string): Promise<void> {
  await q.query('UPDATE sessions SET revoked_at = $2 WHERE user_id = $1 AND revoked_at IS NULL AND ($3::uuid IS NULL OR id <> $3)', [
    userId,
    now,
    exceptSessionId ?? null,
  ]);
}
