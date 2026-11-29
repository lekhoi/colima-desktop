#!/usr/bin/env bash
# Build a signed, notarised universal release of Colima Desktop.
#
# One-time setup (see README → "Signing a release"):
#   1. A "Developer ID Application" certificate in your login keychain.
#   2. Notary credentials saved in the keychain under a profile name:
#        xcrun notarytool store-credentials colima-desktop \
#          --apple-id <you@example.com> --team-id <TEAMID>
#      (it prompts for an app-specific password; nothing is stored in this repo)
#
# Usage:
#   scripts/release.sh
#   NOTARY_PROFILE=other-profile scripts/release.sh
set -euo pipefail

cd "$(dirname "$0")/.."
PROFILE="${NOTARY_PROFILE:-colima-desktop}"
BUNDLE="src-tauri/target/universal-apple-darwin/release/bundle"

# Find the Developer ID Application identity (e.g. "Developer ID Application: Name (TEAMID)").
IDENTITY="${APPLE_SIGNING_IDENTITY:-$(security find-identity -v -p codesigning \
  | sed -n 's/.*"\(Developer ID Application: [^"]*\)".*/\1/p' | head -1)}"
if [[ -z "$IDENTITY" ]]; then
  echo "No 'Developer ID Application' certificate found in your keychain." >&2
  echo "Create one in Xcode → Settings → Accounts → Manage Certificates." >&2
  exit 1
fi
echo "Signing as: $IDENTITY"

# Tauri signs the app (with the hardened runtime) when this is set.
export APPLE_SIGNING_IDENTITY="$IDENTITY"
npm run build:universal

APP="$BUNDLE/macos/Colima Desktop.app"
DMG="$(ls "$BUNDLE"/dmg/*.dmg | head -1)"

# The DMG itself also needs a signature before notarising.
codesign --force --sign "$IDENTITY" --timestamp "$DMG"

echo "Submitting to Apple's notary service (usually a few minutes)..."
xcrun notarytool submit "$DMG" --keychain-profile "$PROFILE" --wait

# Attach the notarisation ticket so it opens without an internet check.
xcrun stapler staple "$DMG"

echo "Checking..."
codesign --verify --deep --strict "$APP"
spctl --assess --type open --context context:primary-signature -v "$DMG"
echo "Done: $DMG"
