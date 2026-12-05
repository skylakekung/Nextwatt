/**
 * DEVELOPMENT ONLY: a local SMTP sink that prints every email it receives
 * (OTP codes, reset and invite links) to the console. Point the API at it with
 *   SMTP_HOST=127.0.0.1 SMTP_PORT=2525 SMTP_SECURE=false SMTP_REQUIRE_TLS=false
 * Never use in production — it accepts any login and does no TLS.
 */
import { SMTPServer } from 'smtp-server';
import { simpleParser } from 'mailparser';

const port = Number(process.env.DEV_MAIL_PORT ?? 2525);
const server = new SMTPServer({
  authOptional: true,
  disabledCommands: ['STARTTLS'],
  onAuth: (_auth, _session, cb) => cb(null, { user: 'dev' }),
  onData(stream, _session, cb) {
    simpleParser(stream).then(
      (m) => {
        const to = Array.isArray(m.to) ? m.to.map((t) => t.text).join(', ') : m.to?.text;
        console.log(`\n──── mail to ${to} ────\nSubject: ${m.subject}\n\n${(m.text ?? '').trim()}\n────────────────────────────`);
        cb();
      },
      (e) => cb(e),
    );
  },
});
server.listen(port, '127.0.0.1', () => console.log(`dev mail sink on smtp://127.0.0.1:${port} (prints mail to this console)`));
