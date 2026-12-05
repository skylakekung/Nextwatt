# Known limitations

Everything below is deliberate or known, and is documented rather than hidden.

## Data and calculations
* **Estimates, not bills.** Forecasts depend on the appliances, hours and
  readings the user enters. The app says so on every forecast.
* **Appliance preset wattages** (`packages/shared/src/appliances.ts`) are
  typical values for Thai households, not measured or certified figures; users
  can and should overwrite them with the rating plate value.
* **Small-meter tariff (MEA 1.1 / PEA 1.1.1)**: the user chooses the meter class
  on the tariff screen. The "≤150 kWh/month and ≤5 A" eligibility rule is
  shown as guidance; the app does not switch class automatically when a month
  goes above 150 kWh.
* **Tier boundaries differ from the design mock-ups**: the designs showed
  150/400 kWh steps; the 2026 tariffs in force use 200/400 kWh (and 15/25 for
  small meters). The app uses the real values from the published bundle.
* **TOU public holidays** are Off-Peak in reality, but appliance-based TOU
  estimates only distinguish weekdays from weekends. Meter-based TOU
  estimates (peak/off-peak readings) are not affected.
* **Insights**: comparisons are per cycle and year-on-year from recorded
  bills. There is no per-appliance "this cycle vs previous cycle" comparison,
  because appliance usage is entered, not metered.
* **Tariff updates are manual**: new Ft/VAT/rates must be published by an
  operator (`tariffs:import`, see TARIFFS.md). Until then apps flag bills
  after the last known period as possibly out of date.

## Bill scanning
* Scanning reads the bill's **barcodes**, not its printed text (no OCR). See
  BILL-BARCODES.md.
* PEA bills give the amount, kWh and billing month. Other utilities give only
  the amount. MEA bills have not been sampled yet, so for them expect only the
  amount (from the national payment barcode) until a sample is analysed.
* Billing dates come from the bill month plus the home's meter-read day,
  not from the bill itself. Meter readings, Ft and VAT are not in any barcode.

## English
* The app UI is in Thai and English (Settings › Language). See I18N.md.
* Not translated: the terms and privacy policy (Thai only, with a note in
  English), emails and the server's web pages, and names people typed
  themselves (homes, rooms, appliances), including default rooms and
  appliances created while the app was in Thai.

## Features not implemented
* **Push notifications**: alerts (near target, forecast over target, tips)
  are computed by the server and shown in the app's Alerts screen when it
  syncs; there is no FCM/APNs push. Meter-reading reminders are local
  notifications scheduled on the device.
* **Analytics/marketing consents** are stored, but the app collects no
  analytics and sends no marketing yet.
* **Phone numbers are not verified** (no SMS by requirement). Phone
  invitations therefore only reach an existing account that entered that
  number; email invitations and links work for everyone.

## Security and privacy
* **On-device data is not encrypted by the app.** Homes, readings and the sync
  queue are stored in Capacitor Preferences (SharedPreferences / UserDefaults),
  protected by the OS sandbox and device encryption. The session token is in
  secure storage (Keychain / Keystore). Android backups are disabled.
* **Web build**: when the app runs in a desktop browser (development), the
  secure-storage plugin falls back to `localStorage`; do not use the web build
  as a production client.
* **Blind-index key** (`BLIND_INDEX_KEY`) cannot be rotated in place; data keys
  can (see ENCRYPTION.md).
* **Deleted records leave tombstones** (id, home, entity, version, deletion
  time — no content) so other devices learn about the deletion. Deleting the
  account or a home removes its records entirely.
* **Legal texts are drafts** (`packages/shared/src/legal.ts`), marked as such in
  the app and on the web pages, and must be reviewed by a Thai lawyer (PDPA)
  before launch.

## Sync
* Conflicts are resolved per field; when the same field was changed on two
  devices the server's value is kept and the user is shown both on the Sync
  screen ("ใช้ค่าของเครื่องนี้" re-applies theirs). There is no full history.
* A rejected change (e.g. permission removed while offline) is reverted to the
  server copy and listed on the Sync screen.
* Guest data that was already uploaded into another account from the same
  device cannot be migrated into a second account (the app explains this and
  keeps the local copy, which can be deleted).

## Build and platforms
* **iOS was not compiled in this environment** (Xcode is not installed here).
  The iOS project is generated and configured (URL scheme, usage strings) and
  must be built in Xcode.
* **Android**: the debug APK in `app/android/app/build/outputs/apk/debug/` was
  built with the placeholder `VITE_API_URL=https://api.example.com`; rebuild
  with your API URL. Release signing must be set up by the publisher.
* The web bundle is a single ~0.6 MB chunk (Vite warns above 500 kB); fine for
  an app loaded from the device, not code-split.
* App icons and splash screens are Capacitor's defaults.
