/**
 * Server entry point.
 *
 * HTTPS: set TLS_CERT_FILE and TLS_KEY_FILE to terminate TLS here, or run
 * behind a TLS-terminating reverse proxy (Caddy/nginx) with TRUST_PROXY=true.
 * Production refuses to start without one of the two.
 */
import { readFileSync } from 'node:fs';
import { loadConfig } from './config.ts';
import { connect } from './db/index.ts';
import { migrate } from './db/migrate.ts';
import { FieldCrypto } from './crypto/field-crypto.ts';
import { createSmtpMailer } from './mail/mailer.ts';
import { buildApp } from './app.ts';

const config = loadConfig();
if (config.NODE_ENV === 'production' && !(config.TLS_CERT_FILE && config.TLS_KEY_FILE) && !config.TRUST_PROXY) {
  throw new Error('Production requires HTTPS: set TLS_CERT_FILE/TLS_KEY_FILE, or TRUST_PROXY=true behind a TLS proxy.');
}
const db = await connect(config.DATABASE_URL, config.DATABASE_SSL);
await migrate(db, (m) => console.log(m));
const crypto = new FieldCrypto(config.dataKeys, config.DATA_ACTIVE_KEY_ID, config.blindIndexKey);
const mailer = createSmtpMailer(config);
mailer.verify().then(
  () => console.log(`SMTP ready (${config.SMTP_HOST}:${config.SMTP_PORT}${config.SMTP_TLS_SERVERNAME ? `, TLS name ${config.SMTP_TLS_SERVERNAME}` : ""})`),
  (e) => console.error(`SMTP check failed: ${(e as Error).message} — emails will fail until this is fixed`),
);

const https =
  config.TLS_CERT_FILE && config.TLS_KEY_FILE
    ? { cert: readFileSync(config.TLS_CERT_FILE), key: readFileSync(config.TLS_KEY_FILE), minVersion: 'TLSv1.2' as const }
    : undefined;

const app = await buildApp({ config, db, crypto, mailer, now: () => new Date() }, https ? { https } : {});

const shutdown = async () => {
  await app.close();
  mailer.close();
  await db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ host: config.HOST, port: config.PORT });
