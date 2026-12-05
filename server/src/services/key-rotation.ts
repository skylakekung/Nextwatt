/**
 * Re-encrypts every encrypted column that is not yet under the active key.
 * Safe to run repeatedly and while the API is running: each row is updated
 * only if its ciphertext has not changed since it was read.
 *
 * Rotation procedure (docs/ENCRYPTION.md):
 *   1. Add the new key to DATA_KEYS, set DATA_ACTIVE_KEY_ID to it, restart.
 *   2. Run `npm run keys:rotate -w @nextwatt/server`.
 *   3. When it reports 0 remaining, remove the old key from DATA_KEYS.
 */
import type { Db } from '../db/index.ts';
import { aad, FieldCrypto } from '../crypto/field-crypto.ts';

interface Target {
  table: string;
  columns: string[];
  /** Extra columns needed to rebuild the associated data. */
  extra?: string[];
  aadFor: (row: Record<string, unknown>, column: string) => string;
}

const TARGETS: Target[] = [
  { table: 'users', columns: ['email_enc', 'phone_enc', 'name_enc', 'avatar_enc', 'prefs_enc'], aadFor: (r, c) => aad('users', c, String(r.id)) },
  { table: 'sessions', columns: ['device_enc'], aadFor: (r, c) => aad('sessions', c, String(r.id)) },
  { table: 'email_codes', columns: ['target_enc'], aadFor: (r, c) => aad('email_codes', c, String(r.id)) },
  { table: 'invites', columns: ['target_enc'], aadFor: (r, c) => aad('invites', c, String(r.id)) },
  { table: 'homes', columns: ['data_enc'], aadFor: (r, c) => aad('homes', c, String(r.id)) },
  { table: 'records', columns: ['data_enc'], extra: ['entity'], aadFor: (r, c) => aad(`records/${String(r.entity)}`, c, String(r.id)) },
  { table: 'alerts', columns: ['data_enc'], aadFor: (r, c) => aad('alerts', c, String(r.id)) },
  { table: 'support_messages', columns: ['message_enc', 'reply_enc'], aadFor: (r, c) => aad('support_messages', c, String(r.id)) },
];

export async function rotateKeys(db: Db, crypto: FieldCrypto, log: (m: string) => void = () => undefined): Promise<{ rotated: number; remaining: number }> {
  let rotated = 0;
  for (const t of TARGETS) {
    for (const col of t.columns) {
      const rows = await db.query<Record<string, unknown>>(
        `SELECT id, ${[col, ...(t.extra ?? [])].join(', ')} FROM ${t.table} WHERE ${col} IS NOT NULL AND split_part(${col}, '.', 2) <> $1`,
        [crypto.activeKeyId],
      );
      for (const row of rows.rows) {
        const old = String(row[col]);
        const context = t.aadFor(row, col);
        const fresh = crypto.encrypt(crypto.decrypt(old, context), context);
        const r = await db.query(`UPDATE ${t.table} SET ${col} = $1 WHERE id = $2 AND ${col} = $3`, [fresh, row.id, old]);
        rotated += r.rowCount;
      }
      if (rows.rows.length) log(`${t.table}.${col}: re-encrypted ${rows.rows.length}`);
    }
  }
  let remaining = 0;
  for (const t of TARGETS) {
    for (const col of t.columns) {
      const r = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t.table} WHERE ${col} IS NOT NULL AND split_part(${col}, '.', 2) <> $1`, [crypto.activeKeyId]);
      remaining += Number(r.rows[0].n);
    }
  }
  return { rotated, remaining };
}
