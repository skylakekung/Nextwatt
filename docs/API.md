# API reference (v1)

Base URL: the API's HTTPS origin (`PUBLIC_BASE_URL`). JSON in and out.
Authenticated endpoints need `Authorization: Bearer <session token>`.

Errors always look like:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "ข้อความภาษาไทย", "details": [{ "path": "email", "message": "…" }] } }
```

Common codes: `VALIDATION_ERROR`, `BAD_REQUEST`, `UNAUTHORIZED` (401),
`FORBIDDEN` (403), `NOT_FOUND`, `NOT_A_MEMBER`/`HOME_DELETED`, `CONFLICT`/`ID_CONFLICT`,
`RATE_LIMITED` (429), `DATA_INTEGRITY_ERROR` (a value failed authenticated
decryption), `EMAIL_DELIVERY_FAILED` (502: the SMTP server refused or was unreachable).

## Health
| | |
|---|---|
| `GET /health` | `{status:"ok", time}` — used by the app's connectivity probe |

## Auth
| Endpoint | Body | Result |
|---|---|---|
| `POST /v1/auth/register` | `{name, email, phone?, password, acceptTerms:true}` | 202 `{status:"verification_sent", email, resendAfterSeconds}`; sends a 6-digit code by email. Phone numbers are treated as verified (no SMS). |
| `POST /v1/auth/verify-email` | `{email, code}` | `{token, user}` |
| `POST /v1/auth/resend-code` | `{email}` | 202 `{status:"sent_if_pending", resendAfterSeconds}`; at most once per `OTP_RESEND_SECONDS` |
| `POST /v1/auth/login` | `{identifier (email or Thai phone), password}` | `{token, user}`; 401 with the same message for unknown user or wrong password; 403 `EMAIL_NOT_VERIFIED` with `details:{email}` (a new code was sent) |
| `POST /v1/auth/logout` | – | 204, revokes the session |
| `POST /v1/auth/forgot-password` | `{identifier}` | 202 `{status:"sent_if_exists"}` always (no account enumeration); emails a reset link valid `RESET_TTL_MINUTES` |
| `POST /v1/auth/reset-password` | `{token, password}` | resets, revokes all sessions |
| `GET /reset-password` | – | HTML page; reads the token from the URL **fragment** (never sent to servers or logs) |

## Profile (`/v1/me`)
| Endpoint | Body | Notes |
|---|---|---|
| `GET /v1/me` | – | `{user}` |
| `PATCH /v1/me` | `{name?, avatar? (data URL jpeg/png/webp ≤200 000 chars, or null), prefs?}` | |
| `PUT /v1/me/phone` | `{phone \| null, currentPassword}` | |
| `POST /v1/me/email` | `{newEmail}` | sends a code to the new address; old address stays valid |
| `POST /v1/me/email/confirm` | `{code}` | |
| `POST /v1/me/password` | `{currentPassword, newPassword}` | revokes other sessions |
| `POST /v1/me/export` | – | emails a JSON export of all the user's data; `{status:"sent", email}` |
| `DELETE /v1/me` | `{password, confirm:true}` | deletes the account, owned homes and their records |

## Homes, members, invitations
| Endpoint | Role | Notes |
|---|---|---|
| `GET /v1/homes` | member | `{homes:[{role, memberCount, record}]}` |
| `GET /v1/homes/:id/members` | viewer+ | `{role, members[], invites[]}`; only the owner sees other members' emails and open invitations |
| `PATCH /v1/homes/:id/members/:userId` | owner | `{role: editor\|viewer}` |
| `DELETE /v1/homes/:id/members/:userId` | owner | removes access; their records stay |
| `POST /v1/homes/:id/leave` | editor/viewer | owners cannot leave (`OWNER_CANNOT_LEAVE`) |
| `POST /v1/homes/:id/invites` | owner | `{kind:"contact", target: email or phone, role}` emails a link (email) or shows in the invitee's app (phone of an existing account — no SMS); `{kind:"link", role}` returns a shareable link. Valid `INVITE_TTL_DAYS`. |
| `DELETE /v1/homes/:id/invites/:inviteId` | owner | revoke |
| `GET /v1/invites` | – | invitations addressed to my email/phone |
| `POST /v1/invites/preview` | – | `{token}` → `{invite:{homeName, inviterName, role, expiresAt}}` |
| `POST /v1/invites/accept` | – | `{token}` or `{inviteId}` → `{homeId, role}`; email invites only for the addressed account |
| `POST /v1/invites/:id/decline` | – | |
| `GET /invite` | – | HTML landing page: opens `nextwatt://invite?token=…` |

Homes themselves are created, edited and deleted through sync (entity `home`).
Deleting the last home is refused (`LAST_HOME`).

## Sync
`POST /v1/sync/push` `{ops:[…≤200]}` where each op is
`{opId, entity, id, homeId, op:"upsert"|"delete", baseVersion, data?}`.
Answers `{results:[…]}` in order, each one of:
* `{opId, status:"applied", version}`
* `{opId, status:"conflict", server:{id, entity, version, deleted, data}}` — `baseVersion` was stale
* `{opId, status:"rejected", code, message}` — validation, permission, `ID_CONFLICT`, `LAST_HOME`

Replaying an `opId` returns the stored result without applying it again.

`GET /v1/sync/changes?homeId=&since=<cursor>&limit=≤1000` →
`{role, home (if changed), changes:[{id, entity, version, deleted, data}], cursor, hasMore}`.

## Guest migration
`POST /v1/migrations/guest` `{migrationId, homes:[{home:{id,data}, records:[{id,entity,data}]}]}` (≤20 homes,
≤20 000 records each, 8 MB). One transaction. Replays return the first result
with `replayed:true`; invalid records are listed in `skipped` instead of being
dropped silently; homes that already exist → 409 `ID_CONFLICT`.

## Reference data, alerts, support
| Endpoint | Notes |
|---|---|
| `GET /v1/reference/tariffs` | public; `ETag` / `If-None-Match` → 304 |
| `GET /v1/alerts` | refreshes and lists alerts for all my homes |
| `POST /v1/alerts/read` | `{ids?}`; no ids = all |
| `POST /v1/support` | `{kind:"contact"\|"report", message, replyEmail? (required for guests), appVersion?, platform?}` → 202, emailed to `SUPPORT_EMAIL` |
| `GET /legal/terms`, `/legal/privacy`, `/delete-account` | HTML pages (strict CSP) |

## Rate limits
Auth endpoints 10/min per IP (forgot-password 5/15 min), invitations 20/h,
support 5/h, migrations 10/10 min, tariffs 60/min. Disabled with
`RATE_LIMIT_ENABLED=false` (tests/dev only).
