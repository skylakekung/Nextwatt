# Encryption and secrets

## Passwords
Argon2id (`@node-rs/argon2`): m = 19 MiB, t = 2, p = 1 (OWASP baseline), a
random salt per hash. Login takes the same time for unknown accounts (a dummy
hash is verified), and the error message does not reveal which part was wrong.

## Tokens and codes
Session tokens, email OTP codes, password-reset tokens and invitation tokens
are random values that are stored only as SHA-256 hashes. Reset and invitation
links carry the token in the URL **fragment** (`#token=`), so it never reaches
server logs or `Referer` headers.

## Field encryption at rest — AES-256-GCM
Implemented in `server/src/crypto/field-crypto.ts`.

* Every personal or household value is encrypted before it reaches the
  database: user name, email, phone, avatar, preferences, session device
  info, invitation targets, **all home and record data**, alerts, support
  messages (columns ending in `_enc`).
* Envelope: `v1.<keyId>.<nonce>.<tag>.<ciphertext>` (base64url).
* A **fresh 96-bit random nonce for every encryption**; the 128-bit tag
  authenticates the ciphertext.
* Associated data binds each value to its location
  (`table.column:<row id>`), so a ciphertext copied to another row or column
  fails to decrypt.
* A value that fails authentication raises `DecryptionError`; the API answers
  `500 DATA_INTEGRITY_ERROR` rather than returning wrong data.

Lookups on encrypted columns (login by email/phone, invitations by email/phone)
use **blind indexes**: HMAC-SHA256 with a separate key (`BLIND_INDEX_KEY`),
domain-separated per field (`_idx` columns).

A test (`server/test/crypto.test.ts`) dumps the `users` and `homes` tables and
asserts that no name, email, phone, home name or password appears in them.

## Keys
Keys are **never** in the database, the repository or the app:

```
DATA_KEYS=k20261205:<base64 32 bytes>[,k20270601:<base64 32 bytes>]
DATA_ACTIVE_KEY_ID=k20261205
BLIND_INDEX_KEY=<base64 32 bytes>
```

Generate them with `npm run keys:generate -w @nextwatt/server` and store them
in a secret manager (or the host's environment). The server refuses to start
if a key is not exactly 256 bits or the active key is missing.

The app never receives a key: it only talks to the API over HTTPS.

## Key rotation
1. Generate a new key and **add** it to `DATA_KEYS` (keep the old one).
2. Set `DATA_ACTIVE_KEY_ID` to the new id and restart: new writes use it, old
   rows still decrypt (the key id is in each envelope).
3. Run `npm run keys:rotate -w @nextwatt/server`. It re-encrypts every value
   not yet under the active key (safe while the API runs: a row is only
   updated if it did not change meanwhile) and exits 0 when nothing is left
   under other keys.
4. Remove the old key from `DATA_KEYS` and restart.

The blind-index key cannot be rotated in place (it would require every email
and phone in clear); rotate it only with a planned re-index (see
LIMITATIONS.md).

## On the device
* Session token: secure storage (iOS Keychain; Android: encrypted with an
  Android-Keystore key) via `capacitor-secure-storage-plugin`.
* App data (homes, appliances, readings, the outbox) is in Capacitor
  Preferences, which is **not** encrypted by the app; it relies on the OS
  sandbox and full-disk encryption. Android backups are disabled
  (`allowBackup="false"`). See LIMITATIONS.md.

## Transport
HTTPS only in production — the server refuses to start in production without it: either `TLS_CERT_FILE`/`TLS_KEY_FILE` on the API or a
TLS-terminating reverse proxy with `TRUST_PROXY=true`. HSTS and strict security
headers come from `@fastify/helmet`. The Android app disallows cleartext
traffic; iOS App Transport Security is left at its default (HTTPS required).
SMTP uses STARTTLS or implicit TLS with certificate verification (TLS ≥1.2).
