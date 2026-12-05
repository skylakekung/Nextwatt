import type { Config } from './config.ts';
import type { Db } from './db/index.ts';
import type { FieldCrypto } from './crypto/field-crypto.ts';
import type { Mailer } from './mail/mailer.ts';

/** Everything a route needs, passed explicitly (no globals) so tests can swap parts. */
export interface AppContext {
  config: Config;
  db: Db;
  crypto: FieldCrypto;
  mailer: Mailer;
  /** Injectable clock for tests. */
  now(): Date;
}
