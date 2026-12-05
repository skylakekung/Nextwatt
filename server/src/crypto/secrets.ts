/**
 * Passwords and one-time secrets.
 *
 * Passwords: Argon2id (memory-hard), parameters per OWASP guidance
 * (19 MiB, t=2, p=1). Hashing is NOT encryption: the hash cannot be reversed.
 * Session tokens, reset tokens and invite tokens: 256-bit random values; only
 * their SHA-256 digest is stored, so a database leak does not leak tokens.
 * OTP codes: 6 digits, stored as HMAC-SHA256 with a per-code salt (the row id).
 */
import { hash, verify } from '@node-rs/argon2';
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

// algorithm 2 = Argon2id (const enum value; inlined because enums are not erasable syntax)
const ARGON2 = { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2);
}

export async function verifyPassword(stored: string, password: string): Promise<boolean> {
  try {
    return await verify(stored, password);
  } catch {
    return false;
  }
}

/** A dummy hash so logins for unknown accounts take as long as real ones. */
let dummyHash: Promise<string> | null = null;
export async function burnPasswordCheck(password: string): Promise<void> {
  dummyHash ??= hashPassword('nextwatt-timing-equaliser');
  await verifyPassword(await dummyHash, password);
}

export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export function tokenHash(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}

export function newOtp(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function otpHash(code: string, salt: string, pepper: Buffer): Buffer {
  return createHmac('sha256', pepper).update(`${salt}:${code}`).digest();
}

export function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}
