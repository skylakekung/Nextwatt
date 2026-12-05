import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DecryptionError, FieldCrypto, aad } from '../src/crypto/field-crypto.ts';
import { hashPassword, verifyPassword } from '../src/crypto/secrets.ts';
import { rotateKeys } from '../src/services/key-rotation.ts';
import { createHarness, HOME, PASSWORD, uuid, type Harness } from './harness.ts';

const k = () => randomBytes(32);

describe('FieldCrypto (AES-256-GCM)', () => {
  const c = new FieldCrypto(new Map([['k1', k()]]), 'k1', k());

  it('round-trips text and JSON with a v1 envelope', () => {
    const env = c.encrypt('สวัสดี hello', 'users.name_enc:1');
    expect(env).toMatch(/^v1\.k1\.[\w-]{16}\.[\w-]{22}\.[\w-]+$/);
    expect(c.decrypt(env, 'users.name_enc:1')).toBe('สวัสดี hello');
    expect(c.decryptJson(c.encryptJson({ a: [1, 2] }, 'x'), 'x')).toEqual({ a: [1, 2] });
  });

  it('uses a unique nonce for every encryption', () => {
    const nonces = new Set(Array.from({ length: 500 }, () => c.encrypt('same', 'ctx').split('.')[2]));
    expect(nonces.size).toBe(500);
  });

  it('detects tampering with ciphertext, tag or nonce', () => {
    const env = c.encrypt('secret value', 'ctx');
    const parts = env.split('.');
    const flip = (s: string) => {
      const b = Buffer.from(s, 'base64url');
      b[0] ^= 1;
      return b.toString('base64url');
    };
    for (const i of [2, 3, 4]) {
      const bad = [...parts];
      bad[i] = flip(bad[i]);
      expect(() => c.decrypt(bad.join('.'), 'ctx')).toThrow(DecryptionError);
    }
  });

  it('binds ciphertext to its row and column (associated data)', () => {
    const env = c.encrypt('a@b.c', aad('users', 'email_enc', 'user-1'));
    expect(() => c.decrypt(env, aad('users', 'email_enc', 'user-2'))).toThrow(DecryptionError);
    expect(() => c.decrypt(env, aad('users', 'name_enc', 'user-1'))).toThrow(DecryptionError);
  });

  it('fails clearly for an unknown key or a malformed envelope', () => {
    const other = new FieldCrypto(new Map([['k9', k()]]), 'k9', k());
    expect(() => other.decrypt(c.encrypt('x', 'ctx'), 'ctx')).toThrow(/not loaded/);
    expect(() => c.decrypt('not-an-envelope', 'ctx')).toThrow(/format/);
  });

  it('rejects keys that are not 256-bit', () => {
    expect(() => new FieldCrypto(new Map([['k1', randomBytes(16)]]), 'k1', k())).toThrow();
  });

  it('blind indexes are deterministic, keyed and domain-separated', () => {
    expect(c.blindIndex('email', 'a@b.c').equals(c.blindIndex('email', 'a@b.c'))).toBe(true);
    expect(c.blindIndex('email', 'x').equals(c.blindIndex('phone', 'x'))).toBe(false);
    const other = new FieldCrypto(new Map([['k1', k()]]), 'k1', k());
    expect(c.blindIndex('email', 'a@b.c').equals(other.blindIndex('email', 'a@b.c'))).toBe(false);
  });
});

describe('password hashing (Argon2id)', () => {
  it('hashes with Argon2id and verifies', async () => {
    const h = await hashPassword(PASSWORD);
    expect(h).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await verifyPassword(h, PASSWORD)).toBe(true);
    expect(await verifyPassword(h, 'wrong')).toBe(false);
    expect(await hashPassword(PASSWORD)).not.toBe(h);
  });
});

describe('encryption at rest in the database', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => h.close());

  it('stores no plaintext personal data or home data', async () => {
    const { token } = await h.signUp('private.person@example.com', { name: 'ชื่อลับมาก', phone: '0861112222' });
    const homeId = uuid();
    const push = await h.api('POST', '/v1/sync/push', {
      ops: [{ opId: uuid(), entity: 'home', id: homeId, homeId, op: 'upsert', baseVersion: null, data: { ...HOME, name: 'บ้านลับสุดยอด' } }],
    }, token);
    expect(push.body.results[0].status).toBe('applied');
    const users = await h.db.query<Record<string, unknown>>('SELECT * FROM users');
    const homes = await h.db.query<Record<string, unknown>>('SELECT * FROM homes');
    const dump = JSON.stringify([users.rows, homes.rows], (_k, v) => (v && v.type === 'Buffer' ? 'buf' : v));
    for (const secret of ['private.person', 'ชื่อลับมาก', '861112222', 'บ้านลับสุดยอด', PASSWORD]) expect(dump).not.toContain(secret);
    expect(String(users.rows[0].password_hash)).toMatch(/^\$argon2id\$/);
  });

  it('rotates every encrypted value to a new key and keeps the API working', async () => {
    const { token } = await h.signUp('rotate@example.com', { name: 'หมุนกุญแจ' });
    const oldKeys = h.ctx.config.dataKeys;
    const newKeys = new Map([...oldKeys, ['k2', k()]]);
    const rotated = new FieldCrypto(newKeys, 'k2', h.ctx.config.blindIndexKey);
    h.ctx.crypto = rotated;
    const r = await rotateKeys(h.db, rotated);
    expect(r.rotated).toBeGreaterThan(5);
    expect(r.remaining).toBe(0);
    const envs = await h.db.query<{ name_enc: string }>('SELECT name_enc FROM users');
    expect(envs.rows.every((u) => u.name_enc.startsWith('v1.k2.'))).toBe(true);
    // The old key can now be removed: the API still reads everything.
    h.ctx.crypto = new FieldCrypto(new Map([['k2', newKeys.get('k2')!]]), 'k2', h.ctx.config.blindIndexKey);
    const me = await h.api('GET', '/v1/me', undefined, token);
    expect(me.body.user.name).toBe('หมุนกุญแจ');
    expect((await h.api('POST', '/v1/auth/login', { identifier: 'rotate@example.com', password: PASSWORD })).status).toBe(200);
  });

  it('a corrupted row yields a clear integrity error, not a crash or wrong data', async () => {
    const { token, user } = await h.signUp('corrupt@example.com');
    await h.db.query("UPDATE users SET name_enc = regexp_replace(name_enc, '.$', 'A') || 'A' WHERE id = $1", [user.id]);
    const me = await h.api('GET', '/v1/me', undefined, token);
    expect(me.status).toBe(500);
    expect(me.body.error.code).toBe('DATA_INTEGRITY_ERROR');
  });
});
