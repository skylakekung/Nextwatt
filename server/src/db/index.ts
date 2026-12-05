/**
 * Database access. Production uses PostgreSQL through `pg`. Tests and
 * zero-install local development use PGlite, the real PostgreSQL engine
 * compiled to WebAssembly, persisted to a directory (`pglite:./data/db`) or
 * kept in memory (`pglite:memory`). Both speak the same SQL, so the same
 * migrations and queries run on either.
 */
import { mkdirSync } from 'node:fs';
import pg from 'pg';

export interface QueryResult<T> {
  rows: T[];
  rowCount: number;
}

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
}

export interface Db extends Queryable {
  /** Run `fn` in a transaction; rolls back if it throws. */
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  /** Run a script with several statements (migrations). */
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
  readonly kind: 'postgres' | 'pglite';
}

function normalizeRow(row: Record<string, unknown>): Record<string, unknown> {
  for (const k of Object.keys(row)) {
    const v = row[k];
    if (typeof v === 'bigint') row[k] = Number(v);
  }
  return row;
}

// int8 (bigint) → JS number. Sequences stay far below 2^53 for this app.
pg.types.setTypeParser(20, (v) => Number(v));

class PgDb implements Db {
  readonly kind = 'postgres' as const;
  private pool: pg.Pool;
  constructor(url: string, ssl: boolean) {
    this.pool = new pg.Pool({ connectionString: url, ssl: ssl ? { rejectUnauthorized: true } : undefined, max: 10 });
  }
  async query<T>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
    const r = await this.pool.query(sql, params);
    return { rows: r.rows as T[], rowCount: r.rowCount ?? 0 };
  }
  async tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const q: Queryable = {
        query: async <R>(sql: string, params: unknown[] = []) => {
          const r = await client.query(sql, params);
          return { rows: r.rows as R[], rowCount: r.rowCount ?? 0 };
        },
      };
      const out = await fn(q);
      await client.query('COMMIT');
      return out;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }
  async exec(sql: string): Promise<void> {
    await this.pool.query(sql);
  }
  async close(): Promise<void> {
    await this.pool.end();
  }
}

type PGliteLike = {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[]; affectedRows?: number }>;
  exec(sql: string): Promise<unknown>;
  transaction<T>(fn: (tx: { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[]; affectedRows?: number }> }) => Promise<T>): Promise<T>;
  close(): Promise<void>;
};

/**
 * Match node-postgres semantics: rowCount is the number of rows returned for
 * SELECT (PGlite reports affectedRows = 0 there) and the number of rows
 * changed for INSERT/UPDATE/DELETE.
 */
function pgliteRowCount(r: { rows: unknown[]; affectedRows?: number }): number {
  return r.rows.length > 0 ? r.rows.length : (r.affectedRows ?? 0);
}

class PgliteDb implements Db {
  readonly kind = 'pglite' as const;
  private db: PGliteLike;
  constructor(db: PGliteLike) {
    this.db = db;
  }
  async query<T>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
    const r = await this.db.query<Record<string, unknown>>(sql, params);
    return { rows: r.rows.map(normalizeRow) as T[], rowCount: pgliteRowCount(r) };
  }
  async tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) =>
      fn({
        query: async <R>(sql: string, params: unknown[] = []) => {
          const r = await tx.query<Record<string, unknown>>(sql, params);
          return { rows: r.rows.map(normalizeRow) as R[], rowCount: pgliteRowCount(r) };
        },
      }),
    );
  }
  async exec(sql: string): Promise<void> {
    await this.db.exec(sql);
  }
  async close(): Promise<void> {
    await this.db.close();
  }
}

export async function connect(url: string, ssl = false): Promise<Db> {
  if (url.startsWith('pglite:')) {
    const { PGlite } = await import('@electric-sql/pglite');
    const target = url.slice('pglite:'.length);
    if (target && target !== 'memory') mkdirSync(target, { recursive: true });
    const db = target === 'memory' || target === '' ? new PGlite() : new PGlite(target);
    await db.waitReady;
    return new PgliteDb(db as unknown as PGliteLike);
  }
  return new PgDb(url, ssl);
}

/** Postgres unique-violation error code. */
export function isUniqueViolation(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: string }).code === '23505';
}
