# NEXTWATT

Household electricity estimator for Thailand (MEA/PEA): a Capacitor mobile app
(Android, iOS) with a Node.js API. Built from the NEXTWATT design files
(`design-source/`).

```
packages/shared   schemas, tariffs, bill maths, forecasts, tips (used by both sides)
server            Fastify API · PostgreSQL · SMTP · AES-256-GCM · Argon2id
app               React + Vite + Capacitor (android/, ios/)
docs              architecture, API, encryption, SMTP, tariffs, build, limitations
```

## Quick start
```bash
npm install
cp server/.env.example server/.env        # then fill in keys: npm run keys:generate -w @nextwatt/server
npm run dev:mail -w @nextwatt/server      # local SMTP sink (prints OTP codes)
npm run dev:server                        # http://localhost:4415
npm run dev:app                           # http://localhost:5173
npm test                                  # 137 tests, no network, no real SMTP
```
See [docs/BUILD.md](docs/BUILD.md) for the dev `.env`, production deployment, and Android/iOS builds.

## Features
**Accounts**
* Register with name, email, optional phone and password; 6-digit email code
  (OTP) verification with resend cooldown.
* Log in by email or phone; password recovery by email link (fragment token);
  password change (signs out other devices).
* Session persists across restarts (token in Keychain/Keystore); expired
  sessions return to sign-in without losing unsynced data; secure logout with
  an unsynced-changes warning.
* Profile: name, avatar (resized on device), email change with a code to the
  new address, phone change with password confirmation, notification
  preferences, consents, data export by email, account deletion with password.
* No SMS and no social/OAuth sign-in.

**Guest mode**
* Full app without an account; data stays on the device, works offline,
  survives restarts. JSON backup file via the share sheet.
* Migration into an account after sign-in: one transaction on the server,
  safe to interrupt and retry, no duplicates, local copy deleted only after
  the server confirmed and the account copy was verified.

**Households**
* Several homes per user, each with its own province, provider (MEA/PEA from
  the province), tariff plan, meter class, billing day and target.
* Members with owner / editor / viewer roles enforced by the server;
  invitations by email, by phone (existing accounts only, shown in-app) or by
  link; accept/decline, change role, remove, leave, revoke invitations.
  Deep link `nextwatt://invite?token=…`.

**Electricity**
* Real 2026 MEA/PEA residential tariffs (normal small/standard, TOU) with
  Ft and VAT, each with source and effective date; downloaded from the
  server, cached with retrieval time, flagged when old; calculations disabled
  if never downloaded.
* Forecast for the current billing cycle (meter-based or appliance-based,
  calibrated by the last bill), bill breakdown (tiers / TOU, service charge,
  Ft, VAT), TOU explainer.
* Rooms and appliances: presets with sizes, custom appliances, quantity,
  weekday/weekend hours, standby, usage period, per-room and per-appliance
  cost.
* Meter readings (normal and TOU peak/off-peak) with validation, history and
  trend chart; recorded bills with estimate-vs-actual.
* Calculator for any single appliance; insights (daily trend, breakdown,
  year-on-year); personalised tips with what-if simulations; savings goal;
  alerts (near target, forecast over target, reading due) and local
  meter-reading reminders.

**Offline-first**
* All account data cached on the device; edits go to a persistent outbox and
  sync automatically (idempotent operations with unique ids, batched,
  exponential back-off); records are marked synced only on server
  confirmation.
* Three-way merge with field-level conflict reporting and a Sync screen to
  review, re-apply or dismiss.
* One connectivity monitor: offline popup once per session, persistent status
  pill, a report on reconnect.

**Security**
* Argon2id passwords; hashed tokens/codes; AES-256-GCM field encryption with a
  unique nonce per value and row-bound associated data; keys only in the
  environment, with rotation; HMAC blind indexes; HTTPS enforced in
  production; rate limits; strict CSP on web pages.

## Documentation
* [Architecture](docs/ARCHITECTURE.md) — data model, sync, connectivity, migration
* [API](docs/API.md)
* [Encryption](docs/ENCRYPTION.md)
* [SMTP / Stalwart](docs/SMTP.md)
* [Tariffs](docs/TARIFFS.md)
* [Bill barcodes (scanning)](docs/BILL-BARCODES.md)
* [Languages (Thai / English)](docs/I18N.md)
* [Build & deploy](docs/BUILD.md)
* [Known limitations](docs/LIMITATIONS.md)


## A little note
This project was assisted by AI.
