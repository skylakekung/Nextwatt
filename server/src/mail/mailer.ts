/**
 * Outgoing email over SMTP (Stalwart Mail Server in production).
 * All settings come from SMTP_* environment variables; nothing is hard-coded.
 */
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import type { Config } from '../config.ts';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  attachments?: { filename: string; content: string | Buffer; contentType: string }[];
}

export interface Mailer {
  send(msg: MailMessage): Promise<void>;
  verify(): Promise<void>;
  close(): void;
}

export class EmailDeliveryError extends Error {
  constructor(cause: unknown) {
    super('Email could not be delivered');
    this.name = 'EmailDeliveryError';
    this.cause = cause;
  }
}

type SmtpConfig = Pick<
  Config,
  'SMTP_HOST' | 'SMTP_PORT' | 'SMTP_SECURE' | 'SMTP_REQUIRE_TLS' | 'SMTP_USER' | 'SMTP_PASS' | 'SMTP_TLS_REJECT_UNAUTHORIZED' | 'SMTP_TLS_SERVERNAME'
>;

/** nodemailer transport options built from SMTP_* settings. */
export function smtpTransportOptions(config: SmtpConfig) {
  return {
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_SECURE,
    requireTLS: !config.SMTP_SECURE && config.SMTP_REQUIRE_TLS,
    auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASS ?? '' } : undefined,
    tls: {
      rejectUnauthorized: config.SMTP_TLS_REJECT_UNAUTHORIZED,
      minVersion: 'TLSv1.2' as const,
      // Connect to SMTP_HOST (e.g. 127.0.0.1) but verify the certificate for,
      // and send SNI as, the server's real name (e.g. mx.example.com).
      ...(config.SMTP_TLS_SERVERNAME ? { servername: config.SMTP_TLS_SERVERNAME } : {}),
    },
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  };
}

export function createSmtpMailer(config: Config): Mailer {
  const transport: Transporter = nodemailer.createTransport(smtpTransportOptions(config));
  return {
    async send(msg) {
      try {
        await transport.sendMail({
          from: config.MAIL_FROM,
          to: msg.to,
          subject: msg.subject,
          text: msg.text,
          html: msg.html,
          attachments: msg.attachments,
        });
      } catch (e) {
        throw new EmailDeliveryError(e);
      }
    },
    async verify() {
      await transport.verify();
    },
    close() {
      transport.close();
    },
  };
}
