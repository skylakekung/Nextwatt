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
npm run dev:server                        # API on :4415 (auto-reload), PGlite in server/data/
npm run dev:app                           # app in the browser on :5173
```

`server/.env` for development (generate keys with
`npm run keys:generate -w @nextwatt/server`):

```
NODE_ENV=development
HOST=127.0.0.1
PORT=4415
PUBLIC_BASE_URL=http://localhost:4415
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
`http://localhost:4415`). The database schema is created/migrated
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
  reverse_proxy 127.0.0.1:4415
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

### Unsigned .ipa for testing
```bash
npm run ios-build-unsigned                    # → app/build/NEXTWATT-unsigned.ipa
npm run ios-build-unsigned -- out/test.ipa    # custom path (relative to app/)
```
Builds the web app, syncs iOS, compiles Release for `iphoneos` with code
signing turned off and zips `Payload/App.app` into an `.ipa`
(`app/scripts/ios-build-unsigned.sh`). No Apple account is needed to build,
but iOS will only install it after it is signed — e.g. sideload with
AltStore/Sideloadly (they sign with your Apple ID), or re-sign with your own
certificate. Needs the full Xcode app selected (`xcode-select -p` must not
point at CommandLineTools). Set `IOS_CONFIGURATION=Debug` for a debug build.
The API address comes from `app/.env.production`.

Building iOS needs macOS (Apple's compiler and iOS SDK only run there). From
Linux or any other machine, use the **"iOS unsigned IPA"** GitHub Actions
workflow (`.github/workflows/ios-unsigned.yml`): Actions › iOS unsigned IPA ›
Run workflow (or the "Build both platforms" workflow below). It runs the same script on a GitHub-hosted
Mac and attaches the `.ipa` to the run under *Artifacts* (kept 30 days).
`app/.env.production` is not in git, so the workflow uses the repository
variable `VITE_API_URL`, defaulting to `https://nextwatt.iamddy.fyi`.
macOS runner minutes count 10× against a private repo's free allowance.

## CI builds (GitHub Actions)

All three workflows put their files under the run's *Artifacts* (kept 30
days) and take the API address from the repository variable `VITE_API_URL`
(default `https://nextwatt.iamddy.fyi`).

| Workflow | Runs on | Output |
|---|---|---|
| **Android build** (`android.yml`) | Linux | Debug: installable `…-debug.apk`. Release: `…-release-unsigned.apk` and `.aab` |
| **iOS unsigned IPA** (`ios-unsigned.yml`) | macOS | `…-unsigned.ipa` (Release or Debug) |
| **Build both platforms** (`build-all.yml`) | both, in parallel | both of the above, each as its own artifact |

Start any of them from Actions › *workflow* › Run workflow and pick the
configuration. Pushing a `v*` tag (e.g. `v0.2.1`) runs **Build both
platforms** with Release for both.

Release APK/AAB files are unsigned: Android won't install them and Google
Play won't accept them until they are signed with your upload key
(`apksigner` / `jarsigner`, or a `signingConfigs` block fed from secrets).
For testing on a phone, use the Debug APK.

## App icon

The source is `app/resources/icon.png` (square, at least 1024 px). After
changing it, regenerate every icon and commit the results:

```bash
python3 -m pip install pillow   # once
python3 scripts/make-icons.py
```

This writes the iOS app icon, the Android launcher icons (square, round and
adaptive foreground on a `#1E1C1A` background), the web icons in `app/public`
and, on macOS, `app/resources/icon.icns`. The next `npm run build` and
native build pick them up; no `cap sync` step is needed for icons.

## Versioning
The version shown in the app (Settings, Help, support reports, data export)
comes from `app/package.json`. Change it with:
```bash
npm run version:set -- 0.1.2
```
This updates the root and app `package.json`, `package-lock.json`, Android
`versionName` / iOS `MARKETING_VERSION`, and bumps the native build numbers
(`versionCode`, `CURRENT_PROJECT_VERSION`) that stores require to increase.
Patch for small fixes and adjustments, minor (0.2.0) for larger feature sets.

## App configuration
`app/capacitor.config.ts`: app id `app.nextwatt`, web assets from `dist`,
`androidScheme: https`, native keyboard resizing. The API allows the
Capacitor origins (`https://localhost`, `capacitor://localhost`) by default;
add others with `CORS_ORIGINS`.
