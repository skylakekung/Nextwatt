# Email (SMTP / Stalwart)

All email — verification codes, password resets, email-change codes,
household invitations, data exports and support messages — is sent by the API
over SMTP with nodemailer (`server/src/mail`). There is no SMS anywhere.

## Configuration (environment only)

| Variable | Example | Notes |
|---|---|---|
| `SMTP_HOST` | `mail.example.com` | Stalwart host |
| `SMTP_PORT` | `587` or `465` | |
| `SMTP_SECURE` | `false` (587) / `true` (465) | `true` = implicit TLS |
| `SMTP_REQUIRE_TLS` | `true` | with `SMTP_SECURE=false`, refuse to send unless STARTTLS succeeds. **Must be true in production** (the server refuses to start otherwise). |
| `SMTP_USER` / `SMTP_PASS` | `no-reply@example.com` / *(secret)* | SMTP AUTH; leave empty only for a local sink |
| `SMTP_TLS_REJECT_UNAUTHORIZED` | `true` | verify the server certificate |
| `SMTP_TLS_SERVERNAME` | `mx.example.com` | optional: when `SMTP_HOST` is an address (e.g. `127.0.0.1`), the name the certificate is verified against and sent as SNI |
| `MAIL_FROM` | `"NEXTWATT <no-reply@example.com>"` | |
| `SUPPORT_EMAIL` | `support@example.com` | receives contact/problem reports |
| `PUBLIC_BASE_URL` | `https://api.example.com` | used to build reset/invite links |

Nothing is hard-coded and no credentials are in the repository.

## Stalwart setup
1. Create a mailbox/account for the sender (e.g. `no-reply@your-domain`) and
   use its credentials as `SMTP_USER` / `SMTP_PASS`.
2. Enable the submission listener (587 with STARTTLS, or 465 with implicit
   TLS) and a valid TLS certificate (Stalwart's ACME support works).
3. Publish SPF, DKIM (Stalwart generates the key) and DMARC records for the
   sending domain, otherwise codes may land in spam.
4. Check the connection: the API verifies SMTP at start-up and logs
   `SMTP ready (host:port)`; a failure is logged but does not stop the API.

## Stalwart on the same machine
Run the API next to Stalwart and connect over loopback, keeping full
certificate verification:

```
SMTP_HOST=127.0.0.1
SMTP_TLS_SERVERNAME=mx.example.com   # the name on Stalwart's certificate
SMTP_PORT=465
SMTP_SECURE=true
```

Traffic never leaves the machine, no public DNS record is needed for sending,
and Stalwart's ports can stay closed to the internet. The certificate must still
be valid for that name (e.g. issued by Stalwart's ACME via a DNS challenge).

## Failure behaviour
* If the SMTP server refuses or is unreachable, the request fails with
  `502 EMAIL_DELIVERY_FAILED` and a Thai message; the app shows it and the
  user can retry (resend is rate-limited by `OTP_RESEND_SECONDS`).
* Codes expire after `OTP_TTL_MINUTES` (10), reset links after
  `RESET_TTL_MINUTES` (30), invitations after `INVITE_TTL_DAYS` (7).
* Messages are plain text + HTML, Thai with a short English line for codes.

## Development and tests
* **Tests never use a real SMTP server.** `server/test/harness.ts` starts a
  local SMTP server (`smtp-server`) on 127.0.0.1 with AUTH, the API sends to it
  over real SMTP, and tests parse the messages (OTP codes, links) back. The app
  tests reuse the same harness.
* **Local development:** `npm run dev:mail -w @nextwatt/server` starts a sink
  on `127.0.0.1:2525` that prints every message (including OTP codes) to the
  console. Point the dev API at it:
  `SMTP_HOST=127.0.0.1 SMTP_PORT=2525 SMTP_SECURE=false SMTP_REQUIRE_TLS=false`.
  Alternatively use Mailpit. Never use the sink in production.
