/**
 * Configuration comes only from environment variables (see .env.example).
 * Secrets are never read from the database and never sent to clients.
 */
import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0', 'yes', 'no'])
  .transform((v) => v === 'true' || v === '1' || v === 'yes');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  /** Public HTTPS origin of this API, used in email links. */
  PUBLIC_BASE_URL: z.url(),
  /** postgres://user:pass@host/db, or pglite:<dir> / pglite:memory for embedded Postgres. */
  DATABASE_URL: z.string().min(1),
  DATABASE_SSL: bool.default(false),
  /** Comma-separated "keyId:base64(32 bytes)" list. */
  DATA_KEYS: z.string().min(1),
  DATA_ACTIVE_KEY_ID: z.string().min(1),
  /** base64(32 bytes) HMAC key for searchable (blind) indexes of email/phone. */
  BLIND_INDEX_KEY: z.string().min(1),

  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int().default(587),
  /** true = implicit TLS (port 465); false = STARTTLS when offered. */
  SMTP_SECURE: bool.default(false),
  /** Refuse to send unless the connection is upgraded with STARTTLS. */
  SMTP_REQUIRE_TLS: bool.default(true),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_TLS_REJECT_UNAUTHORIZED: bool.default(true),
  /** Name to verify the SMTP server's TLS certificate against (and send as SNI)
   *  when SMTP_HOST is an address, e.g. 127.0.0.1 for a Stalwart on the same machine. */
  SMTP_TLS_SERVERNAME: z.string().min(1).optional(),
  MAIL_FROM: z.string().min(3),
  SUPPORT_EMAIL: z.email(),

  TLS_CERT_FILE: z.string().optional(),
  TLS_KEY_FILE: z.string().optional(),
  TRUST_PROXY: bool.default(false),
  /** Allowed browser origins (comma-separated). Capacitor origins are always allowed. */
  CORS_ORIGINS: z.string().default(''),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  OTP_TTL_MINUTES: z.coerce.number().int().min(1).max(60).default(10),
  OTP_RESEND_SECONDS: z.coerce.number().int().min(0).max(600).default(60),
  RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
  INVITE_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  RATE_LIMIT_ENABLED: bool.default(true),
});

export type Config = z.infer<typeof schema> & {
  dataKeys: Map<string, Buffer>;
  blindIndexKey: Buffer;
};

function decodeKey(name: string, b64: string): Buffer {
  const buf = Buffer.from(b64, 'base64');
  if (buf.length !== 32) throw new Error(`${name} must be 32 bytes encoded as base64 (got ${buf.length} bytes)`);
  return buf;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n  ');
    throw new Error(`Invalid configuration:\n  ${msg}`);
  }
  const c = parsed.data;
  const dataKeys = new Map<string, Buffer>();
  for (const part of c.DATA_KEYS.split(',').map((s) => s.trim()).filter(Boolean)) {
    const idx = part.indexOf(':');
    if (idx <= 0) throw new Error('DATA_KEYS entries must look like keyId:base64key');
    const id = part.slice(0, idx);
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(id)) throw new Error(`Invalid key id "${id}"`);
    dataKeys.set(id, decodeKey(`DATA_KEYS[${id}]`, part.slice(idx + 1)));
  }
  if (!dataKeys.has(c.DATA_ACTIVE_KEY_ID)) throw new Error('DATA_ACTIVE_KEY_ID is not present in DATA_KEYS');
  if (c.NODE_ENV === 'production') {
    if (!c.PUBLIC_BASE_URL.startsWith('https://')) throw new Error('PUBLIC_BASE_URL must use https in production');
    if (!c.SMTP_SECURE && !c.SMTP_REQUIRE_TLS) throw new Error('SMTP must use TLS in production');
  }
  return { ...c, dataKeys, blindIndexKey: decodeKey('BLIND_INDEX_KEY', c.BLIND_INDEX_KEY) };
}
