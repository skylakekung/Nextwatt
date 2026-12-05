#!/usr/bin/env bash
# Builds an UNSIGNED iOS .ipa for testing (sideload with AltStore/Sideloadly,
# or re-sign later). No Apple account or certificate needed to build.
#
#   npm run ios-build-unsigned                 # → app/build/NEXTWATT-unsigned.ipa
#   npm run ios-build-unsigned -- out/my.ipa   # custom output path
#
# The API address comes from VITE_API_URL (app/.env.production for builds).
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$APP_DIR"

OUT="${1:-build/NEXTWATT-unsigned.ipa}"
case "$OUT" in /*) ;; *) OUT="$APP_DIR/$OUT" ;; esac
CONFIG="${IOS_CONFIGURATION:-Release}"
DERIVED="$APP_DIR/ios/DerivedData"

if ! xcodebuild -version >/dev/null 2>&1; then
  echo "error: xcodebuild needs the full Xcode app (Command Line Tools alone are not enough)." >&2
  echo "Install Xcode, then run:  sudo xcode-select -s /Applications/Xcode.app" >&2
  exit 1
fi

echo "▸ Building web app and syncing iOS project"
npx vite build
npx cap sync ios

echo "▸ Compiling ($CONFIG, iphoneos, no code signing)"
xcodebuild \
  -project ios/App/App.xcodeproj \
  -scheme App \
  -configuration "$CONFIG" \
  -destination 'generic/platform=iOS' \
  -derivedDataPath "$DERIVED" \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_IDENTITY="" \
  -quiet \
  build

APP_PATH="$DERIVED/Build/Products/$CONFIG-iphoneos/App.app"
[ -d "$APP_PATH" ] || { echo "error: build output not found at $APP_PATH" >&2; exit 1; }

echo "▸ Packaging .ipa"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE/Payload" "$(dirname "$OUT")"
ditto "$APP_PATH" "$STAGE/Payload/App.app"
rm -f "$OUT"
(cd "$STAGE" && zip -qry "$OUT" Payload)

echo "✓ $OUT ($(du -h "$OUT" | cut -f1 | xargs))"
