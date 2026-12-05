# Build, run and deploy

Requirements: Node.js ≥ 24, npm 11. Android: JDK 21 and the Android SDK
(platform 36/37, build-tools ≥ 35). iOS: macOS with a current Xcode (required by Capacitor 9).

```bash
npm install
```

## Local development
Three processes (or use `.claude/launch.json`):

```bash
npm run dev:mail -w @nextwatt/server     # SMTP sink on :2525, prints emails/OTP codes
npm run dev:server                        # API on :8080 (auto-reload), PGlite in server/data/
npm run dev:app                           # app in the browser on :5173
```

`server/.env` for development (generate keys with
`npm run keys:generate -w @nextwatt/server`):

```
NODE_ENV=development
HOST=127.0.0.1
PORT=8080
PUBLIC_BASE_URL=http://localhost:8080
DATABASE_URL=pglite:./data/dev-db
DATA_KEYS=…            DATA_ACTIVE_KEY_ID=…            BLIND_INDEX_KEY=…
SMTP_HOST=127.0.0.1
SMTP_PORT=2525
SMTP_SECURE=false
SMTP_REQUIRE_TLS=false
MAIL_FROM="NEXTWATT Dev <no-reply@nextwatt.test>"
SUPPORT_EMAIL=support@nextwatt.test
RATE_LIMIT_ENABLED=false
```

The app reads the API origin from `VITE_API_URL` (`app/.env`, default
`http://localhost:8080`). The database schema is created/migrated
automatically at start (`server/migrations/*.sql`) and seeded with the
tariff bundle.

## Tests
```bash
npm test          # shared (35) + server (59) + app (43) — no network, no real SMTP
npm run typecheck
```
Server and app integration tests run the real API on an in-memory PostgreSQL
with a local SMTP server (see SMTP.md).

## Production API
1. PostgreSQL (development and tests use PGlite, an embedded PostgreSQL): `DATABASE_URL=postgres://…`, `DATABASE_SSL=true` if remote.
2. Secrets from a secret manager: `DATA_KEYS`, `DATA_ACTIVE_KEY_ID`,
   `BLIND_INDEX_KEY`, `SMTP_PASS`.
3. HTTPS: `TLS_CERT_FILE`/`TLS_KEY_FILE`, **or** a TLS reverse proxy (Caddy,
   nginx) with `TRUST_PROXY=true`. The server refuses to start in production
   without one of them, without an https `PUBLIC_BASE_URL`, or without SMTP TLS.
4. `NODE_ENV=production npm start -w @nextwatt/server` (or `node src/main.ts`)
   under a process manager (systemd, container). Health check: `GET /health`.
5. Migrations can also be run on their own: `npm run migrate -w @nextwatt/server`.

Example Caddyfile:
```
api.example.com {
  reverse_proxy 127.0.0.1:8080
}
```

## Android
```bash
cd app
VITE_API_URL=https://api.example.com npm run cap:sync     # vite build + cap sync
cd android && ./gradlew assembleDebug                      # → app/build/outputs/apk/debug/app-debug.apk
```
Or `npm run android:apk -w @nextwatt/app`. Open in Android Studio with
`npx cap open android`.

Release: create a keystore, configure `signingConfigs` in
`android/app/build.gradle` (keep the keystore and passwords out of git), then
`./gradlew bundleRelease` for Play Store (`.aab`).

Configured in `android/app/src/main/AndroidManifest.xml`: deep link
`nextwatt://invite`, `POST_NOTIFICATIONS`, cleartext traffic **off**, backups
**off**. The API must therefore be HTTPS — for testing on a phone against a dev
machine, expose the API through an HTTPS tunnel or proxy and set
`VITE_API_URL` to it.

## iOS
```bash
cd app
VITE_API_URL=https://api.example.com npx vite build && npx cap sync ios
npx cap open ios      # Xcode: choose a team, then Run or Product › Archive
```
The project uses Swift Package Manager (no CocoaPods). `Info.plist` declares
the `nextwatt` URL scheme and photo/camera usage strings (profile picture).
Local notifications ask for permission the first time a reminder is enabled.

## App configuration
`app/capacitor.config.ts`: app id `app.nextwatt`, web assets from `dist`,
`androidScheme: https`, native keyboard resizing. The API allows the
Capacitor origins (`https://localhost`, `capacitor://localhost`) by default;
add others with `CORS_ORIGINS`.
