# Architecture

NEXTWATT is a client–server app: a Capacitor (Android/iOS) front end and a
Node.js API. It is an npm-workspaces monorepo:

| Package | What it is |
|---|---|
| `packages/shared` | Pure TypeScript used by both sides: zod schemas for every record, tariff types and the seed tariff bundle, bill calculation, billing cycles, forecasts, tips, legal texts. |
| `server` | Fastify 5 API, PostgreSQL (PGlite in dev/tests), SMTP mailer, AES-256-GCM field encryption, Argon2id passwords. |
| `app` | React 19 + react-router 8 + Vite 8, wrapped by Capacitor 9 for Android and iOS. |

Node 24 runs the TypeScript directly (type stripping), so there is no build
step for the server; the app is built by Vite.

## Data model

```
users ─┬─ sessions            (token stored as SHA-256 hash)
       ├─ email_codes          (OTP codes stored as hash)
       ├─ password_resets      (token stored as hash)
       └─ home_members ── homes ── records (room | appliance | reading | bill | calc | tipstate)
                            ├─ invites
                            └─ alerts
sync_ops            (opId → stored result: makes pushes idempotent)
guest_migrations    (migrationId → stored result: makes migration idempotent)
tariff_bundles      (published reference data, by revision)
support_messages
```

Every record is `{id (uuid, generated on the device), home_id, entity, data_enc,
version, seq, deleted_at}`. `data` is validated by the shared zod schema on the
server, then encrypted. `version` increments on each change (optimistic
concurrency); `seq` is a global change counter used as the pull cursor.
Deletions are tombstones (`deleted_at`, `data_enc = NULL`) so other devices
learn about them.

Roles per home: **owner** (everything, incl. members and deleting the home),
**editor** (records), **viewer** (read only). The server checks the role on
every request and every pushed operation; the app only hides controls.

## App structure (`app/src`)

| Layer | Files |
|---|---|
| Storage | `lib/kv.ts` (Capacitor Preferences), `lib/secure.ts` (Keychain / Android Keystore for the session token) |
| Network | `lib/api.ts` (fetch wrapper, timeouts, typed errors), `lib/connectivity.ts` (single connectivity monitor) |
| Local database | `data/local-db.ts` — one namespace per owner: `guest` or `user:<id>` |
| Sync | `data/sync.ts` (push/pull engine), `data/merge.ts` (three-way merge) |
| Reference data | `data/reference.ts` (tariff cache with ETag + retrieval time) |
| Guest migration | `data/migration.ts` |
| App state | `data/app-model.ts` (modes `welcome` / `guest` / `user`, auth, profile, alerts), `state.tsx` (React bindings) |
| UI | `ui/kit.tsx`, `ui/common.tsx`, `screens/*.tsx`, `App.tsx` (routes, guards, connectivity layer, native bridge) |

### Guest vs account

* **Guest**: everything lives in the `guest` namespace on the device only; no
  outbox, nothing is sent to the server (except fetching tariff reference
  data and optional support messages). Works offline after the first tariff
  download. Alerts are derived on the device.
* **Account**: the `user:<id>` namespace is a cache of the server plus an
  **outbox** of pending operations. The UI always reads and writes the local
  copy, so the app works offline; the sync engine reconciles.

### Offline-first sync

Write path (`LocalDb`):
1. The operation is appended to the outbox and the outbox is persisted **first**.
2. Then the record is written. If the app dies in between, `load()` rebuilds
   the record from the outbox — an edit is never lost.
3. Unsent upserts of the same record are coalesced; deleting a record the
   server never saw cancels its creation.

Push (`SyncEngine.push`):
* Batches of ≤200 operations, at most one per record per batch.
* Before the first send an operation is marked `attempted` and its
  `baseVersion` frozen; it is never modified again, so a retry after a lost
  response is the identical request. The server stores the result per `opId`
  (`sync_ops`) and answers a replay with the original result — operations are
  idempotent.
* A record is marked synced (`version`, `serverData`) **only** from a server
  answer.
* `conflict` → three-way merge (`merge3`) of base (last server copy), local
  and server: non-overlapping field edits are merged and pushed; fields edited
  on both sides keep the server value and a `server-won` issue (with the local
  value) is shown on the Sync screen, where the user can re-apply it.
  Delete-vs-edit and edit-vs-delete produce `delete-blocked` /
  `deleted-remotely` issues.
* `rejected` (validation, permission) → logged as an issue and the record is
  reverted to the last server copy.

Pull (`SyncEngine.pull`): `GET /v1/homes` (discovers homes shared with you,
drops homes you were removed from), then `GET /v1/sync/changes` per home from
its cursor. Records with pending local operations are not overwritten.

Triggers: on start, 1.5 s after a local edit, on reconnect, on resume, and
with exponential back-off (5 s → 5 min) after network failures.

### Connectivity (one monitor)

`Connectivity` combines the OS network status (`@capacitor/network`) with what
the API client experiences (a failing request marks the server unreachable;
probes `GET /health` every 15–30 s until it answers). It emits exactly one
`offline` and one `reconnect` per transition.

The UI (`ConnectivityLayer` in `App.tsx`):
* shows the offline popup **once per app session**, with text for the current
  mode (account: edits are queued; guest: cached tariffs may be out of date,
  or calculations are unavailable if none were downloaded);
* shows a persistent offline pill with the number of queued edits;
* on reconnect syncs, refreshes tariffs and alerts, then reports what happened
  in a toast (including "N items to review" if conflicts appeared).

### Tariff reference data

The app ships **no** tariff table. It downloads `GET /v1/reference/tariffs`
(public, ETag), caches it with `retrievedAt`, and:
* always shows the schedule's effective date, source and when it was
  downloaded (`TariffNotice`);
* labels it "may be out of date" after 7 days without a successful check, or
  when it does not cover the billing date;
* disables baht calculations (kWh still work) if nothing was ever downloaded.

### Guest → account migration

After sign-in on a device with guest data the app offers `/migrate`:
1. A migration id and a frozen payload are persisted (`nw:guest:migration`).
2. `POST /v1/migrations/guest` stores everything in **one transaction**, keyed
   by the migration id (a replay returns the first result; ids are preserved
   so nothing can be inserted twice).
3. The app syncs and verifies that every home and the expected number of
   records are in the account.
4. Only then is the guest namespace deleted.
Any failure leaves the guest data intact; "try again" resumes from the stored
state. If the homes already belong to *another* account (an earlier upload from
this device), the app says so instead of copying them.

### Sessions

Opaque random session tokens (hashed on the server, 30-day TTL) are kept in
secure storage (`capacitor-secure-storage-plugin`: iOS Keychain, Android
Keystore-backed encryption). A 401 signs the user out **without** deleting
local data or the outbox; signing in as the same user resumes syncing. An
explicit logout warns if there are unsynced changes, revokes the session, and
removes the account's local copy.
