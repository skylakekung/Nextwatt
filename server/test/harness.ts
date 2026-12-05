/**
 * Test harness: a real Fastify app on an in-memory PostgreSQL (PGlite) with a
 * real SMTP server listening on localhost. Emails travel over SMTP exactly as
 * in production and are parsed back, so tests read OTP codes and links from
 * actual messages. No production SMTP credentials are involved.
 */
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { SMTPServer } from 'smtp-server';
import { simpleParser, type ParsedMail } from 'mailparser';
import type { FastifyInstance } from 'fastify';
import { loadConfig } from '../src/config.ts';
import { connect, type Db } from '../src/db/index.ts';
import { migrate } from '../src/db/migrate.ts';
import { FieldCrypto } from '../src/crypto/field-crypto.ts';
import { createSmtpMailer, type Mailer } from '../src/mail/mailer.ts';
import { buildApp } from '../src/app.ts';
import type { AppContext } from '../src/context.ts';

export interface Captured {
  to: string;
  subject: string;
  text: string;
  html: string;
  attachments: ParsedMail['attachments'];
  authUser: string | null;
}

export interface Harness {
  app: FastifyInstance;
  ctx: AppContext;
  db: Db;
  mail: Captured[];
  clock: { now: Date };
  smtp: SMTPServer;
  smtpFail: { on: boolean };
  close(): Promise<void>;
  /** Wait until `n` messages have been received. */
  waitForMail(n: number): Promise<void>;
  api(method: string, url: string, body?: unknown, token?: string): Promise<{ status: number; body: any; headers: Record<string, unknown> }>;
  signUp(email: string, opts?: { name?: string; phone?: string; password?: string }): Promise<{ token: string; user: any }>;
  lastMailTo(email: string): Captured;
}

export const PASSWORD = 'correct-horse-battery';

export async function createHarness(envOverrides: Record<string, string> = {}): Promise<Harness> {
  const mail: Captured[] = [];
  const smtpFail = { on: false };
  const smtp = new SMTPServer({
    secure: false,
    authOptional: true,
    disabledCommands: ['STARTTLS'],
    onAuth(auth, _session, cb) {
      if (auth.username === 'nextwatt' && auth.password === 'smtp-test-pass') cb(null, { user: auth.username });
      else cb(new Error('Invalid credentials'));
    },
    onData(stream, session, cb) {
      if (smtpFail.on) {
        stream.resume();
        stream.on('end', () => cb(new Error('451 Temporary failure')));
        return;
      }
      simpleParser(stream).then(
        (m) => {
          const to = Array.isArray(m.to) ? m.to[0].text : (m.to?.text ?? '');
          mail.push({ to, subject: m.subject ?? '', text: m.text ?? '', html: String(m.html ?? ''), attachments: m.attachments, authUser: (session.user as string) ?? null });
          cb();
        },
        (e) => cb(e),
      );
    },
  });
  await new Promise<void>((r) => smtp.listen(0, '127.0.0.1', () => r()));
  const port = (smtp.server.address() as AddressInfo).port;
  const key = randomBytes(32).toString('base64');
  const config = loadConfig({
    NODE_ENV: 'test',
    PUBLIC_BASE_URL: 'https://api.nextwatt.test',
    DATABASE_URL: 'pglite:memory',
    DATA_KEYS: `k1:${key}`,
    DATA_ACTIVE_KEY_ID: 'k1',
    BLIND_INDEX_KEY: randomBytes(32).toString('base64'),
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String(port),
    SMTP_SECURE: 'false',
    SMTP_REQUIRE_TLS: 'false',
    SMTP_USER: 'nextwatt',
    SMTP_PASS: 'smtp-test-pass',
    MAIL_FROM: 'NEXTWATT <no-reply@nextwatt.test>',
    SUPPORT_EMAIL: 'support@nextwatt.test',
    LOG_LEVEL: 'silent',
    RATE_LIMIT_ENABLED: 'false',
    OTP_RESEND_SECONDS: '60',
    ...envOverrides,
  } as NodeJS.ProcessEnv);
  const db = await connect(config.DATABASE_URL);
  await migrate(db);
  const clock = { now: new Date('2026-12-05T05:00:00Z') };
  const crypto = new FieldCrypto(config.dataKeys, config.DATA_ACTIVE_KEY_ID, config.blindIndexKey);
  const mailer: Mailer = createSmtpMailer(config);
  const ctx: AppContext = { config, db, crypto, mailer, now: () => new Date(clock.now) };
  const app = await buildApp(ctx);
  await app.ready();

  const h: Harness = {
    app,
    ctx,
    db,
    mail,
    clock,
    smtp,
    smtpFail,
    async close() {
      await app.close();
      mailer.close();
      await db.close();
      await new Promise<void>((r) => smtp.close(() => r()));
    },
    async waitForMail(n) {
      for (let i = 0; i < 200 && mail.length < n; i++) await new Promise((r) => setTimeout(r, 10));
      if (mail.length < n) throw new Error(`expected ${n} emails, got ${mail.length}`);
    },
    async api(method, url, body, token) {
      const res = await app.inject({
        method: method as 'GET',
        url,
        payload: body === undefined ? undefined : (body as object),
        headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      });
      let parsed: unknown = null;
      try {
        parsed = res.body ? JSON.parse(res.body) : null;
      } catch {
        parsed = res.body;
      }
      return { status: res.statusCode, body: parsed, headers: res.headers };
    },
    lastMailTo(email) {
      const m = [...mail].reverse().find((x) => x.to.includes(email));
      if (!m) throw new Error(`no mail to ${email}`);
      return m;
    },
    async signUp(email, opts = {}) {
      const before = mail.length;
      const r = await h.api('POST', '/v1/auth/register', {
        name: opts.name ?? 'ทดสอบ',
        email,
        phone: opts.phone,
        password: opts.password ?? PASSWORD,
        acceptTerms: true,
      });
      if (r.status !== 202) throw new Error(`register failed ${r.status} ${JSON.stringify(r.body)}`);
      await h.waitForMail(before + 1);
      const code = otpFrom(h.lastMailTo(email));
      const v = await h.api('POST', '/v1/auth/verify-email', { email, code });
      if (v.status !== 200) throw new Error(`verify failed ${v.status} ${JSON.stringify(v.body)}`);
      return { token: v.body.token, user: v.body.user };
    },
  };
  return h;
}

export function otpFrom(m: Captured): string {
  const match = /\b(\d{6})\b/.exec(m.text);
  if (!match) throw new Error('no OTP in email');
  return match[1];
}

export function tokenFrom(m: Captured): string {
  const match = /#token=([A-Za-z0-9_-]+)/.exec(m.text + m.html);
  if (!match) throw new Error('no token link in email');
  return match[1];
}

let n = 0;
export function uuid(): string {
  return `${randomBytes(4).toString('hex')}-${randomBytes(2).toString('hex')}-4${randomBytes(2).toString('hex').slice(1)}-a${randomBytes(2).toString('hex').slice(1)}-${(++n).toString(16).padStart(12, '0')}`;
}

export const HOME = {
  name: 'บ้านทดสอบ',
  type: 'house',
  province: 'BKK',
  provider: 'MEA',
  tariffPlan: 'normal',
  meterClass: 'standard',
  meterReadDay: 20,
  target: 1500,
  alertPercent: 80,
  alertPercentEnabled: true,
  alertForecastEnabled: true,
  readingReminderDays: null,
};
