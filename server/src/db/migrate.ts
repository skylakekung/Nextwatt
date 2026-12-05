/**
 * Minimal forward-only migration runner. Each file in server/migrations runs
 * once, in name order, inside a transaction, and is recorded in
 * schema_migrations. Never edit an applied migration; add a new file.
 */
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { Db } from './index.ts';
import { SEED_TARIFF_BUNDLE } from '@nextwatt/shared';

const MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../migrations');

export async function migrate(db: Db, log: (m: string) => void = () => undefined): Promise<string[]> {
  await db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const done = new Set((await db.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
  const applied: string[] = [];
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = await readFile(path.join(MIGRATIONS_DIR, f), 'utf8');
    if (db.kind === 'pglite') {
      // PGlite's exec runs a multi-statement script; wrap it in a transaction.
      await db.exec(`BEGIN;\n${sql}\nINSERT INTO schema_migrations(name) VALUES ('${f.replace(/'/g, "''")}');\nCOMMIT;`);
    } else {
      await db.tx(async (q) => {
        await q.query(sql);
        await q.query('INSERT INTO schema_migrations(name) VALUES ($1)', [f]);
      });
    }
    applied.push(f);
    log(`applied migration ${f}`);
  }
  await seedTariffs(db, log);
  return applied;
}

/** Insert the bundled tariff data if this revision is not published yet. */
export async function seedTariffs(db: Db, log: (m: string) => void = () => undefined): Promise<void> {
  const r = await db.query(
    'INSERT INTO tariff_bundles(revision, bundle) VALUES ($1, $2) ON CONFLICT (revision) DO NOTHING',
    [SEED_TARIFF_BUNDLE.revision, JSON.stringify(SEED_TARIFF_BUNDLE)],
  );
  if (r.rowCount) log(`seeded tariff bundle revision ${SEED_TARIFF_BUNDLE.revision}`);
}
