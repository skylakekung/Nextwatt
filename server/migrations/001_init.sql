-- NEXTWATT initial schema.
-- Columns ending in _enc hold AES-256-GCM ciphertext envelopes
-- ("v1.<keyId>.<nonce>.<tag>.<ciphertext>", see src/crypto/field-crypto.ts).
-- Columns ending in _idx hold HMAC-SHA256 blind indexes used for lookups
-- (email, phone) without storing the value in plaintext.

CREATE TABLE users (
  id                 uuid PRIMARY KEY,
  email_idx          bytea NOT NULL UNIQUE,
  email_enc          text NOT NULL,
  phone_idx          bytea UNIQUE,
  phone_enc          text,
  name_enc           text NOT NULL,
  avatar_enc         text,
  prefs_enc          text NOT NULL,
  password_hash      text NOT NULL,
  email_verified_at  timestamptz,
  terms_version      text NOT NULL,
  terms_accepted_at  timestamptz NOT NULL,
  password_changed_at timestamptz NOT NULL DEFAULT now(),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id            uuid PRIMARY KEY,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash    bytea NOT NULL UNIQUE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_used_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  revoked_at    timestamptz,
  device_enc    text
);
CREATE INDEX sessions_user ON sessions(user_id);

-- One-time email codes: sign-up verification and email-change confirmation.
CREATE TABLE email_codes (
  id           uuid PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose      text NOT NULL CHECK (purpose IN ('verify_email', 'change_email')),
  code_hash    bytea NOT NULL,
  target_idx   bytea,
  target_enc   text,
  attempts     int NOT NULL DEFAULT 0,
  expires_at   timestamptz NOT NULL,
  consumed_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_codes_user ON email_codes(user_id, purpose);

CREATE TABLE password_resets (
  id          uuid PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  bytea NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Global change sequence used as the sync cursor. Writes to one home are
-- serialised (SELECT ... FOR UPDATE on homes), so within a home the sequence
-- values become visible in order and a cursor never skips a change.
CREATE SEQUENCE change_seq;

CREATE TABLE homes (
  id          uuid PRIMARY KEY,
  owner_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  data_enc    text,
  version     int NOT NULL DEFAULT 1,
  seq         bigint NOT NULL DEFAULT nextval('change_seq'),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid,
  deleted_at  timestamptz
);
CREATE INDEX homes_owner ON homes(owner_id);

CREATE TABLE home_members (
  home_id     uuid NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        text NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (home_id, user_id)
);
CREATE INDEX home_members_user ON home_members(user_id);

CREATE TABLE invites (
  id           uuid PRIMARY KEY,
  home_id      uuid NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('email', 'phone', 'link')),
  role         text NOT NULL CHECK (role IN ('editor', 'viewer')),
  token_hash   bytea UNIQUE,
  target_idx   bytea,
  target_enc   text,
  invited_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  expires_at   timestamptz NOT NULL,
  accepted_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  accepted_at  timestamptz,
  declined_at  timestamptz,
  revoked_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invites_home ON invites(home_id);
CREATE INDEX invites_target ON invites(target_idx);

-- Every per-home record (rooms, appliances, meter readings, bills, saved
-- calculations, tip states). Ids are generated on the device (UUIDv4) so a
-- record keeps its identity across offline edits, retries and migration.
CREATE TABLE records (
  id          uuid PRIMARY KEY,
  home_id     uuid NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  entity      text NOT NULL CHECK (entity IN ('room', 'appliance', 'reading', 'bill', 'calc', 'tipstate')),
  version     int NOT NULL DEFAULT 1,
  seq         bigint NOT NULL DEFAULT nextval('change_seq'),
  data_enc    text,
  created_by  uuid,
  updated_by  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);
CREATE INDEX records_home_seq ON records(home_id, seq);

-- Idempotency: the result of every applied sync operation, keyed by the
-- client-generated operation id, so a retried request is answered from here.
CREATE TABLE sync_ops (
  op_id       uuid PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  result      jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE guest_migrations (
  id            uuid PRIMARY KEY,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  result        jsonb NOT NULL,
  completed_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE alerts (
  id          uuid PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  home_id     uuid REFERENCES homes(id) ON DELETE CASCADE,
  key         text NOT NULL,
  kind        text NOT NULL,
  data_enc    text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  read_at     timestamptz,
  UNIQUE (user_id, key)
);

CREATE TABLE support_messages (
  id           uuid PRIMARY KEY,
  user_id      uuid REFERENCES users(id) ON DELETE SET NULL,
  kind         text NOT NULL CHECK (kind IN ('contact', 'report')),
  message_enc  text NOT NULL,
  reply_enc    text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Published tariff reference bundles; the highest revision is served.
CREATE TABLE tariff_bundles (
  revision      int PRIMARY KEY,
  bundle        jsonb NOT NULL,
  published_at  timestamptz NOT NULL DEFAULT now()
);
