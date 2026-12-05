/**
 * SMTP over TLS to a server reached by address (127.0.0.1) whose certificate
 * is issued for a hostname: SMTP_TLS_SERVERNAME makes verification succeed,
 * and verification still rejects a certificate for any other name.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import nodemailer from 'nodemailer';
import { SMTPServer } from 'smtp-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { smtpTransportOptions } from '../src/mail/mailer.ts';

const NAME = 'mx.nextwatt.test';
let cert: Buffer;
let key: Buffer;
let server: SMTPServer;
let port: number;
const received: string[] = [];

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nw-smtp-'));
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', `/CN=${NAME}`,
    '-addext', `subjectAltName=DNS:${NAME}`, '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem'),
  ], { stdio: 'ignore' });
  cert = readFileSync(join(dir, 'cert.pem'));
  key = readFileSync(join(dir, 'key.pem'));
  server = new SMTPServer({
    secure: true, // implicit TLS, like port 465
    key,
    cert,
    onAuth: (auth, _s, cb) => (auth.password === 'app-password' ? cb(null, { user: auth.username }) : cb(new Error('bad login'))),
    onData(stream, session, cb) {
      stream.resume();
      stream.on('end', () => {
        received.push(session.envelope.rcptTo.map((r) => r.address).join(','));
        cb();
      });
    },
  });
  server.on('error', () => undefined); // clients that reject the certificate hang up mid-handshake
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  port = (server.server.address() as AddressInfo).port;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

function transport(servername: string | undefined) {
  const opts = smtpTransportOptions({
    SMTP_HOST: '127.0.0.1', SMTP_PORT: port, SMTP_SECURE: true, SMTP_REQUIRE_TLS: true,
    SMTP_USER: 'no-reply@nextwatt.test', SMTP_PASS: 'app-password', SMTP_TLS_REJECT_UNAUTHORIZED: true, SMTP_TLS_SERVERNAME: servername,
  });
  // Trust the test certificate the way a real one is trusted via the system CAs.
  return nodemailer.createTransport({ ...opts, tls: { ...opts.tls, ca: cert } });
}

describe('SMTP_TLS_SERVERNAME', () => {
  it('connects to 127.0.0.1 and verifies the certificate for the configured name', async () => {
    const t = transport(NAME);
    await t.sendMail({ from: 'no-reply@nextwatt.test', to: 'user@example.com', subject: 'x', text: 'x' });
    expect(received).toContain('user@example.com');
    t.close();
  });

  it('without it, the certificate does not match 127.0.0.1 and nothing is sent', async () => {
    const t = transport(undefined);
    await expect(t.verify()).rejects.toThrow(/IP|altnames|certificate/i);
    t.close();
  });

  it('a different name is rejected too (verification stays on)', async () => {
    const t = transport('mail.someone-else.test');
    await expect(t.verify()).rejects.toThrow(/altnames|certificate|Hostname/i);
    t.close();
  });
});
