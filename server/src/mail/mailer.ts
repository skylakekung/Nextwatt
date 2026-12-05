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

export function createSmtpMailer(config: Config): Mailer {
  const transport: Transporter = nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_SECURE,
    requireTLS: !config.SMTP_SECURE && config.SMTP_REQUIRE_TLS,
    auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASS ?? '' } : undefined,
    tls: { rejectUnauthorized: config.SMTP_TLS_REJECT_UNAUTHORIZED, minVersion: 'TLSv1.2' },
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  });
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
