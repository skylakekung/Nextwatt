/**
 * Field-level encryption at rest: AES-256-GCM with a key ring.
 *
 * Envelope (ASCII, stored in *_enc text columns):
 *   v1.<keyId>.<nonce b64url>.<tag b64url>.<ciphertext b64url>
 *
 * - A fresh 96-bit random nonce per encryption (never reused with a key).
 * - The 128-bit GCM tag authenticates the ciphertext AND the associated data.
 * - Associated data binds a value to where it lives ("users.email_enc:<id>"),
 *   so ciphertext copied into another row or column fails to decrypt.
 * - The key id in the envelope lets several keys coexist: new writes use the
 *   active key, old rows still decrypt, and `npm run keys:rotate` re-encrypts.
 * Keys come from the environment only and never leave the server.
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

const VERSION = 'v1';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

export class DecryptionError extends Error {
  constructor(reason: string) {
    super(`Decryption failed: ${reason}`);
    this.name = 'DecryptionError';
  }
}

export class FieldCrypto {
  private readonly keys: Map<string, Buffer>;
  readonly activeKeyId: string;
  private readonly blindKey: Buffer;

  constructor(keys: Map<string, Buffer>, activeKeyId: string, blindIndexKey: Buffer) {
    for (const [id, k] of keys) if (k.length !== 32) throw new Error(`Key ${id} must be 32 bytes`);
    if (!keys.has(activeKeyId)) throw new Error('Active key missing from key ring');
    if (blindIndexKey.length !== 32) throw new Error('Blind index key must be 32 bytes');
    this.keys = keys;
    this.activeKeyId = activeKeyId;
    this.blindKey = blindIndexKey;
  }

  encrypt(plaintext: string, aad: string): string {
    const key = this.keys.get(this.activeKeyId)!;
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG_BYTES });
    cipher.setAAD(Buffer.from(aad, 'utf8'));
    const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [VERSION, this.activeKeyId, nonce.toString('base64url'), tag.toString('base64url'), ct.toString('base64url')].join('.');
  }

  decrypt(envelope: string, aad: string): string {
    const parts = envelope.split('.');
    if (parts.length !== 5 || parts[0] !== VERSION) throw new DecryptionError('unknown envelope format');
    const [, keyId, nonceB64, tagB64, ctB64] = parts;
    const key = this.keys.get(keyId);
    if (!key) throw new DecryptionError(`key "${keyId}" is not loaded`);
    const nonce = Buffer.from(nonceB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    if (nonce.length !== NONCE_BYTES || tag.length !== TAG_BYTES) throw new DecryptionError('malformed envelope');
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG_BYTES });
      decipher.setAAD(Buffer.from(aad, 'utf8'));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64url')), decipher.final()]).toString('utf8');
    } catch {
      throw new DecryptionError('authentication failed (wrong key, tampered data or wrong context)');
    }
  }

  encryptJson(value: unknown, aad: string): string {
    return this.encrypt(JSON.stringify(value), aad);
  }

  decryptJson<T>(envelope: string, aad: string): T {
    return JSON.parse(this.decrypt(envelope, aad)) as T;
  }

  /** Key id used by an envelope, for rotation. */
  static keyIdOf(envelope: string): string | null {
    const p = envelope.split('.');
    return p.length === 5 ? p[1] : null;
  }

  needsRotation(envelope: string): boolean {
    return FieldCrypto.keyIdOf(envelope) !== this.activeKeyId;
  }

  /**
   * Deterministic keyed hash for equality lookups (unique email/phone).
   * Domain-separated so an email index can never match a phone index.
   */
  blindIndex(domain: 'email' | 'phone' | 'invite', value: string): Buffer {
    return createHmac('sha256', this.blindKey).update(`${domain}\u0000${value}`, 'utf8').digest();
  }
}

/** AAD helper: table.column:rowId */
export function aad(table: string, column: string, id: string): string {
  return `${table}.${column}:${id}`;
}
